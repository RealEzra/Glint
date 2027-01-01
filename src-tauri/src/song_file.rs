//! Reads one song for the Android app. Kotlin finds and opens the files, because apps can't open every path there.

use crate::library::{self, LocalLyrics};
use lofty::file::{FileType, TaggedFile};
use lofty::probe::Probe;
use std::fs::File;
use std::io::{BufReader, Read};

/// Android only passes about a megabyte between processes, and real lyrics are far shorter than this.
const MAX_LYRICS_CHARS: usize = 100_000;
const MAX_JSON_BYTES: usize = 400_000;

fn open(song: File, name: &str) -> Option<TaggedFile> {
    let song = BufReader::new(song);
    let probe = match FileType::from_path(name) {
        Some(kind) => Probe::with_file_type(song, kind),
        None => Probe::new(song).guess_file_type().ok()?,
    };
    probe.read().ok()
}

fn read_lrc(file: File) -> Option<String> {
    let mut bytes = Vec::new();
    file.take(library::MAX_LYRICS_BYTES + 1).read_to_end(&mut bytes).ok()?;
    (bytes.len() as u64 <= library::MAX_LYRICS_BYTES).then(|| library::decode_text(&bytes))
}

/// The same JSON that `get_local_lyrics` answers with on desktop.
fn lyrics(song: File, name: &str, lrc: Option<File>) -> Option<String> {
    let usable = |text: &String| !text.trim().is_empty() && text.chars().count() <= MAX_LYRICS_CHARS;
    let file = lrc.and_then(read_lrc).filter(usable);
    let tags = open(song, name).and_then(library::tag_lyrics).filter(usable);
    serde_json::to_string(&LocalLyrics { file, tags }).ok()
}

/// The same JSON that `get_track_details` answers with on desktop.
fn details(song: File, name: &str) -> Option<String> {
    let size = song.metadata().map(|m| m.len()).unwrap_or(0);
    let json = serde_json::to_string(&library::describe(&open(song, name)?, size)).ok()?;
    (json.len() <= MAX_JSON_BYTES).then_some(json)
}

#[cfg(target_os = "android")]
mod bridge {
    use crate::library;
    use jni::JNIEnv;
    use jni::objects::{JObject, JString};
    use jni::sys::{jint, jstring};
    use std::fs::File;
    use std::os::fd::FromRawFd;

    /// Takes over a file that Kotlin detached. -1 means there is none.
    fn take(fd: jint) -> Option<File> {
        // SAFETY: Kotlin gives up the descriptor before the call, so nothing else closes it
        (fd >= 0).then(|| unsafe { File::from_raw_fd(fd) })
    }

    fn answer(env: &mut JNIEnv, name: &JString, read: impl FnOnce(&str) -> Option<String>) -> jstring {
        let Ok(name) = env.get_string(name).map(String::from) else { return std::ptr::null_mut() };
        library::unless_it_panics(|| read(&name)).and_then(|json| env.new_string(json).ok()).map_or(std::ptr::null_mut(), |s| s.into_raw())
    }

    #[unsafe(no_mangle)]
    pub extern "system" fn Java_com_ezra_glint_SongFileProvider_readDetails<'a>(
        mut env: JNIEnv<'a>,
        _this: JObject<'a>,
        song: jint,
        name: JString<'a>,
    ) -> jstring {
        let song = take(song);
        answer(&mut env, &name, |name| super::details(song?, name))
    }

    #[unsafe(no_mangle)]
    pub extern "system" fn Java_com_ezra_glint_SongFileProvider_readLyrics<'a>(
        mut env: JNIEnv<'a>,
        _this: JObject<'a>,
        song: jint,
        name: JString<'a>,
        lrc: jint,
    ) -> jstring {
        let (song, lrc) = (take(song), take(lrc));
        answer(&mut env, &name, |name| super::lyrics(song?, name, lrc))
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::library::tests::{temp, write_wav};
    use lofty::config::WriteOptions;
    use lofty::tag::{ItemKey, Tag, TagExt, TagType};

    #[test]
    fn reads_open_files_like_paths() {
        let dir = temp("open");
        let song = dir.join("song.wav");
        write_wav(&song, 1);
        let mut tag = Tag::new(TagType::Id3v2);
        tag.insert_text(ItemKey::IntegerBpm, "128".into());
        tag.insert_text(ItemKey::Lyrics, "Inside".into());
        tag.save_to_path(&song, WriteOptions::default()).unwrap();
        let size = std::fs::metadata(&song).unwrap().len();
        let lrc = dir.join("song.lrc");
        std::fs::write(&lrc, "[00:01.00]Next to it").unwrap();
        let open = |path| File::open(path).unwrap();
        let json = |text: Option<String>| serde_json::from_str::<serde_json::Value>(&text.unwrap()).unwrap();

        // The name can have an extension lofty doesn't know
        for name in ["song.wav", "song.sound", ""] {
            let details = json(details(open(&song), name));
            assert_eq!(details["format"], "WAV");
            assert_eq!(details["sampleRate"], 8000);
            assert_eq!(details["bpm"], "128");
            assert_eq!(details["size"], size);
        }
        let both = json(lyrics(open(&song), "song.wav", Some(open(&lrc))));
        assert_eq!(both, serde_json::json!({ "file": "[00:01.00]Next to it", "tags": "Inside" }));
        assert_eq!(json(lyrics(open(&song), "song.wav", None))["file"], serde_json::Value::Null);

        std::fs::write(&lrc, "a".repeat(MAX_LYRICS_CHARS + 1)).unwrap();
        assert_eq!(json(lyrics(open(&song), "song.wav", Some(open(&lrc))))["file"], serde_json::Value::Null);

        // A song that can't be read can still have lyrics next to it
        std::fs::write(&song, b"not audio").unwrap();
        std::fs::write(&lrc, "Words").unwrap();
        assert!(details(open(&song), "song.mp3").is_none());
        assert_eq!(json(lyrics(open(&song), "song.mp3", Some(open(&lrc)))), serde_json::json!({ "file": "Words", "tags": null }));
        std::fs::remove_dir_all(&dir).unwrap();
    }
}
