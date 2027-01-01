//! Local music: the saved library, one-off files, tags and cover art.

use crate::{storage, sylt};
use base64::Engine;
use lofty::config::ParseOptions;
use lofty::file::{AudioFile, FileType, TaggedFile, TaggedFileExt};
use lofty::id3::v2::{Frame, Id3v2Tag};
use lofty::mp4::{AtomData, AtomIdent, Ilst};
use lofty::picture::{MimeType, Picture, PictureType};
use lofty::probe::Probe;
use lofty::tag::{Accessor, ItemKey, Tag, TagType};
use serde::{Deserialize, Serialize};
use std::cmp::Reverse;
use std::collections::{HashMap, HashSet};
use std::ffi::OsStr;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicUsize, Ordering};
use std::sync::{Arc, Mutex};
use std::time::UNIX_EPOCH;
use tauri::{AppHandle, Emitter, Manager, State, WebviewWindow};

const EXTENSIONS: &[&str] = &["mp3", "m4a", "flac", "ogg", "opus", "wav"];
const MAX_FILES: usize = 100_000;
const MAX_DEPTH: usize = 24;
const SCAN_THREADS: usize = 4;
/// Raised when more is read from tags, so songs that were read before are read once more.
const TAGS_VERSION: u32 = 1;

#[derive(Serialize, Deserialize, Clone, Default)]
#[serde(rename_all = "camelCase", default)]
pub struct LocalTrack {
    path: String,
    title: String,
    artist: String,
    album: String,
    album_artist: String,
    genre: String,
    year: u32,
    disc_number: u32,
    track_number: u32,
    duration_ms: u64,
    #[serde(skip_serializing_if = "Option::is_none")]
    bpm: Option<u16>,
    #[serde(skip_serializing_if = "Option::is_none")]
    key: Option<String>,
    /// The `TAGS_VERSION` this was read with. 0 from before there was one, and when the file couldn't be read.
    tags_version: u32,
    /// Seconds since 1970, and bytes. A file is read again only when one of these changes.
    modified: u64,
    size: u64,
    added_at: u64,
    /// The file's folder can't be reached right now, e.g. an unplugged drive.
    missing: bool,
}

#[derive(Serialize, Deserialize, Clone, Default)]
#[serde(rename_all = "camelCase", default)]
pub struct LibraryData {
    folders: Vec<String>,
    tracks: Vec<LocalTrack>,
}

#[derive(Default)]
pub struct Library {
    /// `None` until the saved file has been read.
    data: Mutex<Option<LibraryData>>,
    /// Files opened outside the library during this session.
    opened: Mutex<HashSet<String>>,
    /// Held for a whole scan, so scans run one at a time.
    scanning: Mutex<()>,
}

pub struct SharedLibrary(pub Arc<Library>);

impl Library {
    fn file(app: &AppHandle) -> Result<PathBuf, String> {
        let dir = app.path().app_data_dir().map_err(|e| e.to_string())?;
        Ok(dir.join("library.json"))
    }

    fn get(&self, app: &AppHandle) -> Result<LibraryData, String> {
        let mut data = self.data.lock().map_err(|e| e.to_string())?;
        if data.is_none() {
            *data = Some(storage::read_json(&Self::file(app)?)?);
        }
        Ok(data.clone().unwrap_or_default())
    }

    fn set(&self, app: &AppHandle, next: LibraryData) -> Result<LibraryData, String> {
        let mut data = self.data.lock().map_err(|e| e.to_string())?;
        storage::write_json(&Self::file(app)?, &next)?;
        *data = Some(next.clone());
        Ok(next)
    }

    /// Whether the page may read this file: it's in the library, or the user opened it.
    fn allows(&self, app: &AppHandle, path: &str) -> bool {
        if self.opened.lock().is_ok_and(|o| o.contains(path)) {
            return true;
        }
        if self.data.lock().is_ok_and(|d| d.is_none()) && self.get(app).is_err() {
            return false;
        }
        self.data.lock().is_ok_and(|d| {
            d.as_ref()
                .is_some_and(|d| d.tracks.iter().any(|t| t.path == path))
        })
    }

    /// Applies a change to the folder list, then scans every folder.
    fn update(
        &self,
        app: &AppHandle,
        change: impl FnOnce(&mut Vec<String>),
    ) -> Result<LibraryData, String> {
        let _scan = self.scanning.lock().map_err(|e| e.to_string())?;
        let mut data = self.get(app)?;
        change(&mut data.folders);
        let last = AtomicUsize::new(0);
        let tracks = rescan(&data.folders, data.tracks, &|done, total| {
            // About 100 updates per scan is plenty for a progress bar
            let step = (total / 100).max(1);
            if done == total || done / step != last.swap(done / step, Ordering::Relaxed) {
                let _ = app.emit("glint-library-progress", (done, total));
            }
        });
        self.set(app, LibraryData { tracks, ..data })
    }
}

fn is_audio(path: &Path) -> bool {
    path.extension()
        .and_then(|e| e.to_str())
        .is_some_and(|e| EXTENSIONS.contains(&e.to_ascii_lowercase().as_str()))
}

#[derive(Default)]
struct Found {
    files: Vec<PathBuf>,
    /// Folders that exist in the library but couldn't be listed.
    unreadable: Vec<PathBuf>,
}

fn collect(path: &Path, depth: usize, out: &mut Found) {
    if out.files.len() >= MAX_FILES {
        return;
    }
    if path.is_file() {
        if is_audio(path) {
            out.files.push(path.to_path_buf());
        }
        return;
    }
    if depth >= MAX_DEPTH {
        return;
    }
    let Ok(entries) = std::fs::read_dir(path) else {
        out.unreadable.push(path.to_path_buf());
        return;
    };
    for entry in entries.flatten() {
        // Skip links so a folder that links to itself cannot loop
        if entry.file_type().is_ok_and(|t| !t.is_symlink()) {
            collect(&entry.path(), depth + 1, out);
        }
    }
}

fn find(paths: &[String]) -> Found {
    let mut found = Found::default();
    for path in paths {
        collect(Path::new(path), 0, &mut found);
    }
    found.files.sort();
    found.files.dedup();
    found
}

fn stamp(path: &Path) -> (u64, u64) {
    let Ok(meta) = std::fs::metadata(path) else {
        return (0, 0);
    };
    let modified = meta
        .modified()
        .ok()
        .and_then(|t| t.duration_since(UNIX_EPOCH).ok())
        .map(|d| d.as_secs())
        .unwrap_or(0);
    (modified, meta.len())
}

fn now() -> u64 {
    UNIX_EPOCH.elapsed().map(|d| d.as_secs()).unwrap_or(0)
}

/// Runs something that reads a music file. lofty can panic on damaged ones, and those count as unreadable.
pub(crate) fn unless_it_panics<T>(read: impl FnOnce() -> Option<T>) -> Option<T> {
    std::panic::catch_unwind(std::panic::AssertUnwindSafe(read)).ok().flatten()
}

fn open_song(path: &Path) -> Option<TaggedFile> {
    unless_it_panics(|| lofty::read_from_path(path).ok())
}

fn read_track(path: &Path) -> LocalTrack {
    let file_name = path
        .file_stem()
        .map(|s| s.to_string_lossy().into_owned())
        .unwrap_or_default();
    let (modified, size) = stamp(path);
    let tagged = open_song(path);
    let tag = tagged
        .as_ref()
        .and_then(|t| t.primary_tag().or_else(|| t.first_tag()));
    let text = |value: Option<std::borrow::Cow<'_, str>>| {
        value.map(|v| v.trim().to_string()).filter(|v| !v.is_empty())
    };

    let (bpm, key) = tagged.as_ref().map(|t| bpm_and_key(t.tags())).unwrap_or_default();

    LocalTrack {
        path: path.to_string_lossy().into_owned(),
        title: text(tag.and_then(|t| t.title())).unwrap_or(file_name),
        artist: text(tag.and_then(|t| t.artist())).unwrap_or_else(|| "Unknown Artist".into()),
        album: text(tag.and_then(|t| t.album())).unwrap_or_default(),
        album_artist: text(tag.and_then(|t| t.get_string(&ItemKey::AlbumArtist)).map(Into::into))
            .unwrap_or_default(),
        genre: text(tag.and_then(|t| t.genre())).unwrap_or_default(),
        year: tag.and_then(|t| t.year()).unwrap_or(0),
        disc_number: tag.and_then(|t| t.disk()).unwrap_or(0),
        track_number: tag.and_then(|t| t.track()).unwrap_or(0),
        duration_ms: tagged
            .as_ref()
            .map(|t| t.properties().duration().as_millis() as u64)
            .unwrap_or(0),
        bpm: bpm.and_then(|b| beats(&b)).map(|b| b.round() as u16),
        key,
        tags_version: if tagged.is_some() { TAGS_VERSION } else { 0 },
        modified,
        size,
        added_at: now(),
        missing: false,
    }
}

/// The number in tags such as "128", "127.50" and "128 BPM". Programs write 0 when they don't know it.
fn beats(text: &str) -> Option<f32> {
    let number = text.trim().to_lowercase().trim_end_matches("bpm").trim().replace(',', ".");
    number.parse().ok().filter(|b| (1.0..=999.0).contains(b))
}

/// Looks in every tag, because DJ programs often use another one than the title and artist are in.
fn bpm_and_key(tags: &[Tag]) -> (Option<String>, Option<String>) {
    let find = |keys: &[ItemKey], names: &[&str], fits: &dyn Fn(&str) -> bool| {
        let known = keys.iter().flat_map(|key| tags.iter().flat_map(move |tag| tag.get_strings(key)));
        let other = tags.iter().flat_map(|tag| tag.items()).filter_map(|item| match item.key() {
            ItemKey::Unknown(name) if names.iter().any(|n| name.eq_ignore_ascii_case(n)) => item.value().text(),
            _ => None,
        });
        known.chain(other).map(str::trim).find(|text| fits(text)).map(String::from)
    };
    let bpm = find(&[ItemKey::Bpm, ItemKey::IntegerBpm], &["BPM", "FBPM", "TEMPO"], &|text| beats(text).is_some());
    let key = find(&[ItemKey::InitialKey], &["INITIALKEY", "INITIAL_KEY", "KEY"], &|text| (1..=20).contains(&text.len()));
    (bpm.or_else(|| tags.iter().find_map(mp4_bpm)), key)
}

/// iTunes keeps the BPM of M4A files as a number, which lofty doesn't pass on with the texts.
fn mp4_bpm(tag: &Tag) -> Option<String> {
    if tag.tag_type() != TagType::Mp4Ilst {
        return None;
    }
    let bpm = Ilst::from(tag.clone()).get(&AtomIdent::Fourcc(*b"tmpo"))?.data().find_map(|data| match data {
        AtomData::SignedInteger(n) => Some(i64::from(*n)),
        AtomData::UnsignedInteger(n) => Some(i64::from(*n)),
        AtomData::Unknown { data, .. } => Some(data.iter().take(4).fold(0, |n, byte| n << 8 | i64::from(*byte))),
        _ => None,
    })?;
    Some(bpm.to_string()).filter(|text| beats(text).is_some())
}

/// Album order: folder, disc, track number, then file name.
fn sort_tracks(tracks: &mut [LocalTrack]) {
    tracks.sort_by_cached_key(|t| {
        let path = Path::new(&t.path);
        (
            path.parent().map(Path::to_path_buf).unwrap_or_default(),
            t.disc_number,
            t.track_number,
            path.file_name()
                .map(|n| n.to_string_lossy().to_lowercase())
                .unwrap_or_default(),
        )
    });
}

/// Reads tags on a few threads, reusing `known` entries whose file hasn't changed.
fn read_all(
    files: &[PathBuf],
    known: &HashMap<String, LocalTrack>,
    progress: &(dyn Fn(usize, usize) + Sync),
) -> Vec<LocalTrack> {
    let done = AtomicUsize::new(0);
    let next = AtomicUsize::new(0);
    let mut tracks: Vec<LocalTrack> = std::thread::scope(|scope| {
        let workers: Vec<_> = (0..SCAN_THREADS.min(files.len()))
            .map(|_| {
                scope.spawn(|| {
                    let mut out = Vec::new();
                    while let Some(file) = files.get(next.fetch_add(1, Ordering::Relaxed)) {
                        let old = known.get(file.to_string_lossy().as_ref());
                        let same = old.is_some_and(|t| (t.modified, t.size) == stamp(file));
                        let track = match old {
                            // Without a length it may be one that couldn't be read when an older Glint tried
                            Some(t) if same && t.tags_version == TAGS_VERSION && t.duration_ms > 0 => t.clone(),
                            Some(t) => match read_track(file) {
                                // A song that can't be read right now keeps what was known, and the next scan tries again
                                new if new.tags_version == 0 => t.clone(),
                                new => LocalTrack { added_at: t.added_at, ..new },
                            },
                            None => read_track(file),
                        };
                        out.push(LocalTrack { missing: false, ..track });
                        progress(done.fetch_add(1, Ordering::Relaxed) + 1, files.len());
                    }
                    out
                })
            })
            .collect();
        workers
            .into_iter()
            .flat_map(|w| w.join().unwrap_or_default())
            .collect()
    });
    sort_tracks(&mut tracks);
    tracks
}

/// Songs whose file was moved, or is in a folder with a new name, keep what was known, such as when they were added.
/// It's the same file when its name, size and date are.
fn follow_moved(files: &[PathBuf], known: &mut HashMap<String, LocalTrack>) {
    let here: HashSet<_> = files.iter().map(|f| f.to_string_lossy()).collect();
    let mut gone: HashMap<_, Vec<LocalTrack>> = HashMap::new();
    for t in known.values().filter(|t| t.modified > 0 && !here.contains(t.path.as_str())) {
        let name = Path::new(&t.path).file_name().map(OsStr::to_os_string);
        gone.entry((name, t.modified, t.size)).or_default().push(t.clone());
    }
    if gone.is_empty() {
        return;
    }
    for file in files {
        let path = file.to_string_lossy().into_owned();
        if known.contains_key(&path) {
            continue;
        }
        let (modified, size) = stamp(file);
        let Some(same) = gone.get(&(file.file_name().map(OsStr::to_os_string), modified, size)) else {
            continue;
        };
        let details = |t: &LocalTrack| (t.title.clone(), t.artist.clone(), t.album.clone(), t.duration_ms);
        // Copies of one song are fine, but between different songs it would be a guess
        if same.iter().any(|t| details(t) != details(&same[0])) {
            continue;
        }
        let shared = |t: &LocalTrack| {
            let old = Path::new(&t.path).components().rev();
            old.zip(file.components().rev()).take_while(|(a, b)| a == b).count()
        };
        if let Some(old) = same.iter().max_by_key(|t| (shared(t), Reverse(t.added_at))) {
            known.insert(path.clone(), LocalTrack { path, ..old.clone() });
        }
    }
}

fn rescan(
    folders: &[String],
    old: Vec<LocalTrack>,
    progress: &(dyn Fn(usize, usize) + Sync),
) -> Vec<LocalTrack> {
    let found = find(folders);
    let mut known: HashMap<String, LocalTrack> = old.into_iter().map(|t| (t.path.clone(), t)).collect();
    follow_moved(&found.files, &mut known);
    let mut tracks = read_all(&found.files, &known, progress);
    let present: HashSet<String> = tracks.iter().map(|t| t.path.clone()).collect();
    // Keep songs in folders that can't be reached, so unplugging a drive doesn't empty the library
    tracks.extend(
        known
            .into_values()
            .filter(|t| !present.contains(&t.path))
            .filter(|t| found.unreadable.iter().any(|dir| Path::new(&t.path).starts_with(dir)))
            .map(|t| LocalTrack { missing: true, ..t }),
    );
    sort_tracks(&mut tracks);
    tracks
}

/// Shows the system picker. Returns an empty list if the user cancels.
#[cfg(desktop)]
#[tauri::command]
pub async fn pick_local_media(window: WebviewWindow, folder: bool) -> Vec<String> {
    use tauri_plugin_dialog::DialogExt;
    let dialog = window.dialog().file().set_parent(&window);
    let picked = if folder {
        dialog.blocking_pick_folders()
    } else {
        dialog.add_filter("Audio", EXTENSIONS).blocking_pick_files()
    };
    picked
        .unwrap_or_default()
        .into_iter()
        .filter_map(|p| p.into_path().ok())
        .map(|p| p.to_string_lossy().into_owned())
        .collect()
}

async fn blocking<T: Send + 'static>(
    work: impl FnOnce() -> Result<T, String> + Send + 'static,
) -> Result<T, String> {
    tauri::async_runtime::spawn_blocking(work)
        .await
        .map_err(|e| e.to_string())?
}

/// Reads details of files and folders opened just for now, without saving them.
#[tauri::command]
pub async fn load_local_media(
    library: State<'_, SharedLibrary>,
    paths: Vec<String>,
) -> Result<Vec<LocalTrack>, String> {
    let library = Arc::clone(&library.0);
    blocking(move || {
        let tracks = read_all(&find(&paths).files, &HashMap::new(), &|_, _| {});
        let mut opened = library.opened.lock().map_err(|e| e.to_string())?;
        opened.extend(tracks.iter().map(|t| t.path.clone()));
        Ok(tracks)
    })
    .await
}

/// Lets the webview stream one file, just before it plays.
#[tauri::command]
pub async fn prepare_local_track(
    app: AppHandle,
    library: State<'_, SharedLibrary>,
    path: String,
) -> Result<ReplayGain, String> {
    if !library.0.allows(&app, &path) {
        return Err("That file isn't in your library.".into());
    }
    let scope = app.asset_protocol_scope();
    if !scope.is_allowed(&path) {
        scope.allow_file(&path).map_err(|e| e.to_string())?;
    }
    // A file with odd tags can still play
    Ok(blocking(move || Ok(read_gain(Path::new(&path)))).await.unwrap_or_default())
}

/// How much to turn a song up or down so all songs sound about as loud, in decibels.
#[derive(Serialize, Clone, Copy, Debug, Default, PartialEq)]
pub struct ReplayGain {
    song: Option<f32>,
    album: Option<f32>,
}

fn read_gain(path: &Path) -> ReplayGain {
    let options = ParseOptions::new().read_properties(false).read_cover_art(false);
    let tagged = Probe::open(path)
        .and_then(|probe| probe.options(options).guess_file_type().map_err(Into::into))
        .and_then(|probe| probe.read());
    tagged.map(|t| replay_gain(t.tags())).unwrap_or_default()
}

/// Looks in every tag, because MP3s often keep these apart from the title and artist.
fn replay_gain(tags: &[Tag]) -> ReplayGain {
    let usable = |db: &f32| db.abs() <= 60.0;
    // Such as "-7.30 dB"
    let gain = |key: ItemKey| {
        tags.iter().filter_map(|tag| tag.get_string(&key)).find_map(|text| {
            text.trim().to_lowercase().trim_end_matches("db").trim().parse().ok().filter(usable)
        })
    };
    // Opus counts in 256ths of a decibel, from a level 5 dB lower
    let opus_gain = |name: &str| {
        tags.iter()
            .flat_map(|tag| tag.items())
            .filter(|item| matches!(item.key(), ItemKey::Unknown(key) if key.eq_ignore_ascii_case(name)))
            .find_map(|item| item.value().text()?.trim().parse::<i32>().ok())
            .map(|value| value as f32 / 256.0 + 5.0)
            .filter(usable)
    };
    ReplayGain {
        song: gain(ItemKey::ReplayGainTrackGain).or_else(|| opus_gain("R128_TRACK_GAIN")),
        album: gain(ItemKey::ReplayGainAlbumGain).or_else(|| opus_gain("R128_ALBUM_GAIN")),
    }
}

#[tauri::command]
pub async fn library_load(
    app: AppHandle,
    library: State<'_, SharedLibrary>,
) -> Result<LibraryData, String> {
    let library = Arc::clone(&library.0);
    blocking(move || library.get(&app)).await
}

#[tauri::command]
pub async fn library_add_folders(
    app: AppHandle,
    library: State<'_, SharedLibrary>,
    paths: Vec<String>,
) -> Result<LibraryData, String> {
    let library = Arc::clone(&library.0);
    blocking(move || {
        library.update(&app, |folders| {
            for path in paths {
                if Path::new(&path).is_dir() && !folders.contains(&path) {
                    folders.push(path);
                }
            }
        })
    })
    .await
}

/// Forgets a folder and its songs. The files themselves aren't touched.
#[tauri::command]
pub async fn library_remove_folder(
    app: AppHandle,
    library: State<'_, SharedLibrary>,
    path: String,
) -> Result<LibraryData, String> {
    let library = Arc::clone(&library.0);
    blocking(move || library.update(&app, |folders| folders.retain(|f| f != &path))).await
}

#[tauri::command]
pub async fn library_rescan(
    app: AppHandle,
    library: State<'_, SharedLibrary>,
) -> Result<LibraryData, String> {
    let library = Arc::clone(&library.0);
    blocking(move || library.update(&app, |_| {})).await
}

/// Embedded cover art as a data URL. Only works for library songs and opened files.
#[tauri::command]
pub async fn get_local_cover(
    app: AppHandle,
    library: State<'_, SharedLibrary>,
    path: String,
) -> Result<Option<String>, String> {
    let library = Arc::clone(&library.0);
    blocking(move || {
        if !library.allows(&app, &path) {
            return Ok(None);
        }
        Ok(read_cover(&path))
    })
    .await
}

fn read_cover(path: &str) -> Option<String> {
    let tagged = open_song(Path::new(path))?;
    let tag = tagged.primary_tag().or_else(|| tagged.first_tag())?;
    let picture = tag
        .get_picture_type(PictureType::CoverFront)
        .or_else(|| tag.pictures().first())?;
    Some(cover_url(picture))
}

fn cover_url(picture: &Picture) -> String {
    // A file can say anything here, and this ends up in pages
    let mime = match picture.mime_type() {
        None | Some(MimeType::Unknown(_)) => crate::media::image_type(picture.data()).unwrap_or("image/jpeg"),
        Some(known) => known.as_str(),
    };
    let data = base64::engine::general_purpose::STANDARD.encode(picture.data());
    format!("data:{mime};base64,{data}")
}

/// Lyrics files are a few kilobytes, so anything this large is something else.
pub(crate) const MAX_LYRICS_BYTES: u64 = 1_000_000;

#[derive(Serialize, Default, Debug, PartialEq)]
pub struct LocalLyrics {
    /// From a .lrc file with the song's name, in the same folder.
    pub(crate) file: Option<String>,
    /// From inside the music file.
    pub(crate) tags: Option<String>,
}

#[tauri::command]
pub async fn get_local_lyrics(
    app: AppHandle,
    library: State<'_, SharedLibrary>,
    path: String,
) -> Result<LocalLyrics, String> {
    let library = Arc::clone(&library.0);
    blocking(move || {
        if !library.allows(&app, &path) {
            return Err("That file isn't in your library.".into());
        }
        Ok(read_lyrics(Path::new(&path)))
    })
    .await
}

fn read_lyrics(path: &Path) -> LocalLyrics {
    let file = ["lrc", "LRC", "Lrc"]
        .iter()
        .map(|ext| path.with_extension(ext))
        .find(|p| std::fs::metadata(p).is_ok_and(|m| m.is_file() && m.len() <= MAX_LYRICS_BYTES))
        .and_then(|p| std::fs::read(p).ok())
        .map(|bytes| decode_text(&bytes));
    let tags = unless_it_panics(|| tag_lyrics(open_song(path)?));
    LocalLyrics { file: file.filter(|text| !text.trim().is_empty()), tags }
}

pub(crate) fn tag_lyrics(mut tagged: TaggedFile) -> Option<String> {
    // A file can have lyrics in several languages or tags, so take timed ones first
    let known = tagged.tags().iter().flat_map(|tag| tag.get_strings(&ItemKey::Lyrics));
    let other = tagged.tags().iter().flat_map(|tag| tag.items()).filter_map(|item| match item.key() {
        ItemKey::Unknown(name) if names_lyrics(name) => item.value().text(),
        _ => None,
    });
    let mut all: Vec<String> = known.chain(other).filter(|text| !text.trim().is_empty()).map(Into::into).collect();
    all.extend(synced_frames(&mut tagged));
    let timed = all.iter().position(|text| text.lines().any(has_time));
    (!all.is_empty()).then(|| all.swap_remove(timed.unwrap_or(0)))
}

/// Only "LYRICS" is standard in FLAC, Ogg and Opus files, but Mp3tag, MusicBee and others have their own names for it.
fn names_lyrics(tag: &str) -> bool {
    // M4A files put the program's name in front: "----:com.apple.iTunes:SYNCEDLYRICS"
    let name = tag.rsplit(':').next().unwrap_or(tag);
    let letters: String = name.chars().filter(|c| !matches!(c, ' ' | '_' | '-')).collect::<String>().to_uppercase();
    ["LYRICS", "SYNCEDLYRICS", "UNSYNCEDLYRICS", "LYRICSSYNCED", "LYRICSUNSYNCED"].contains(&letters.as_str())
}

/// Whether a line starts with a time, such as "[00:12.50]", "[1:05]" or "[10:00.00]".
fn has_time(line: &str) -> bool {
    let time = line.trim_start().strip_prefix('[').and_then(|rest| rest.split_once(']')).and_then(|(time, _)| time.split_once(':'));
    let digits = |text: &str| text.bytes().take_while(u8::is_ascii_digit).count();
    time.is_some_and(|(minutes, seconds)| (1..=3).contains(&minutes.len()) && digits(minutes) == minutes.len() && digits(seconds) == 2)
}

/// Lyrics with their own timing in an ID3 tag, as LRC text.
fn synced_frames(tagged: &mut TaggedFile) -> Vec<String> {
    // MPEG-1 has 1152 samples in a frame. The lower sample rates of MPEG-2 have half that.
    let frame_ms = (tagged.file_type() == FileType::Mpeg)
        .then(|| tagged.properties().sample_rate())
        .flatten()
        .filter(|rate| *rate > 0)
        .map(|rate| if rate >= 32_000 { 1152.0 } else { 576.0 } * 1000.0 / f64::from(rate));
    let Some(tag) = tagged.remove(TagType::Id3v2) else { return Vec::new() };
    Id3v2Tag::from(tag)
        .into_iter()
        .filter_map(|frame| match frame {
            Frame::Binary(frame) if frame.id().as_str() == "SYLT" => sylt::to_lrc(&frame.data, frame_ms),
            _ => None,
        })
        .collect()
}

/// Text in the encodings that lyrics files come in. Old ones often use Windows' Western European one.
pub(crate) fn decode_text(bytes: &[u8]) -> String {
    let utf16 = |rest: &[u8], unit: fn([u8; 2]) -> u16| {
        let units: Vec<u16> = rest.chunks_exact(2).map(|c| unit([c[0], c[1]])).collect();
        String::from_utf16_lossy(&units)
    };
    match bytes {
        [0xEF, 0xBB, 0xBF, rest @ ..] => String::from_utf8_lossy(rest).into_owned(),
        [0xFF, 0xFE, rest @ ..] => utf16(rest, u16::from_le_bytes),
        [0xFE, 0xFF, rest @ ..] => utf16(rest, u16::from_be_bytes),
        _ => match std::str::from_utf8(bytes) {
            Ok(text) => text.into(),
            Err(_) => bytes
                .iter()
                .map(|b| match b {
                    0x85 => '…',
                    0x91 => '‘',
                    0x92 => '’',
                    0x93 => '“',
                    0x94 => '”',
                    0x96 => '–',
                    0x97 => '—',
                    _ => *b as char,
                })
                .collect(),
        },
    }
}

/// What a file says about itself, for Stats for nerds. Read when it's asked for, not kept in the library.
#[derive(Serialize, Default, Debug)]
#[serde(rename_all = "camelCase")]
pub struct TrackDetails {
    format: String,
    /// In kbit/s.
    bitrate: Option<u32>,
    sample_rate: Option<u32>,
    bit_depth: Option<u8>,
    channels: Option<u8>,
    size: u64,
    bpm: Option<String>,
    key: Option<String>,
    genre: Option<String>,
    year: Option<u32>,
    label: Option<String>,
    isrc: Option<String>,
    /// The recording's ID on MusicBrainz, which Picard writes.
    music_brainz_id: Option<String>,
    copyright: Option<String>,
    encoder: Option<String>,
    replay_gain: Option<String>,
    credits: Vec<Credit>,
}

#[derive(Serialize, Debug, PartialEq)]
pub struct Credit {
    role: String,
    names: Vec<String>,
}

fn add_credit(credits: &mut Vec<Credit>, role: &str, name: &str) {
    let name = name.trim();
    if role.is_empty() || name.is_empty() {
        return;
    }
    match credits.iter_mut().find(|c| c.role == role) {
        Some(credit) if credit.names.iter().any(|n| n == name) => {}
        Some(credit) => credit.names.push(name.into()),
        None => credits.push(Credit { role: role.into(), names: vec![name.into()] }),
    }
}

/// Jobs and instruments in the ID3 lists that lofty only partly passes on: "mastering" and "guitar".
fn listed_people(tag: &Tag) -> Vec<(String, String)> {
    if tag.tag_type() != TagType::Id3v2 {
        return Vec::new();
    }
    let role = |job: &str| match job.trim().to_lowercase().as_str() {
        "producer" => "Producer".into(),
        "arranger" => "Arranger".into(),
        "engineer" => "Engineer".into(),
        "mix" | "mixer" | "mixing" => "Mix engineer".into(),
        "dj-mix" | "djmix" => "DJ mix".into(),
        "mastering" => "Mastering engineer".into(),
        "recording" => "Recording engineer".into(),
        other if other.chars().count() <= 40 => {
            let mut letters = other.chars();
            letters.next().map(|first| first.to_uppercase().chain(letters).collect()).unwrap_or_default()
        }
        _ => String::new(),
    };
    let mut lists: Vec<_> = Id3v2Tag::from(tag.clone())
        .into_iter()
        .filter_map(|frame| match frame {
            Frame::KeyValue(list) => Some((list.id().as_str().to_string(), list.key_value_pairs)),
            _ => None,
        })
        .collect();
    // TIPL has producers and engineers, TMCL the musicians
    lists.sort_by(|a, b| a.0.cmp(&b.0));
    lists
        .into_iter()
        .flat_map(|(_, people)| people)
        .map(|(job, name)| (role(&job), name))
        .collect()
}

const CREDITS: &[(&str, ItemKey)] = &[
    ("Composer", ItemKey::Composer),
    ("Writer", ItemKey::Writer),
    ("Lyricist", ItemKey::Lyricist),
    ("Producer", ItemKey::Producer),
    ("Performer", ItemKey::Performer),
    ("Conductor", ItemKey::Conductor),
    ("Arranger", ItemKey::Arranger),
    ("Remixer", ItemKey::Remixer),
    ("Engineer", ItemKey::Engineer),
    ("Mix engineer", ItemKey::MixEngineer),
    ("DJ mix", ItemKey::MixDj),
];

#[tauri::command]
pub async fn get_track_details(
    app: AppHandle,
    library: State<'_, SharedLibrary>,
    path: String,
) -> Result<TrackDetails, String> {
    let library = Arc::clone(&library.0);
    blocking(move || {
        if !library.allows(&app, &path) {
            return Err("That file isn't in your library.".into());
        }
        read_details(Path::new(&path))
    })
    .await
}

fn read_details(path: &Path) -> Result<TrackDetails, String> {
    let tagged = open_song(path).ok_or("Glint can't read this file.")?;
    Ok(describe(&tagged, stamp(path).1))
}

pub(crate) fn describe(tagged: &TaggedFile, size: u64) -> TrackDetails {
    let audio = tagged.properties();
    let mut details = TrackDetails {
        format: match tagged.file_type() {
            FileType::Mpeg => "MP3".into(),
            // M4A files hold either of these, and only lossless ones have a bit depth
            FileType::Mp4 if audio.bit_depth().is_some() => "ALAC".into(),
            FileType::Mp4 => "AAC".into(),
            FileType::Vorbis => "Ogg Vorbis".into(),
            FileType::Flac => "FLAC".into(),
            FileType::Wav => "WAV".into(),
            other => format!("{other:?}"),
        },
        bitrate: audio.audio_bitrate().or(audio.overall_bitrate()).filter(|b| *b > 0),
        sample_rate: audio.sample_rate().filter(|r| *r > 0),
        bit_depth: audio.bit_depth(),
        channels: audio.channels(),
        size,
        ..Default::default()
    };
    if let Some(tag) = tagged.primary_tag().or_else(|| tagged.first_tag()) {
        // The other tags only fill in what the main one leaves out, because older ones cut names short
        let others = || tagged.tags().iter().filter(|t| t.tag_type() != tag.tag_type());
        let texts = |tag: &Tag, key: &ItemKey| -> Vec<String> {
            let mut found: Vec<String> = Vec::new();
            for text in tag.get_strings(key).map(str::trim).filter(|t| !t.is_empty()) {
                if !found.iter().any(|f| f == text) {
                    found.push(text.into());
                }
            }
            found
        };
        let all = |key: &ItemKey| -> Vec<String> {
            std::iter::once(tag).chain(others()).map(|t| texts(t, key)).find(|t| !t.is_empty()).unwrap_or_default()
        };
        let text = |key: ItemKey| Some(all(&key).join(", ")).filter(|t| !t.is_empty());
        (details.bpm, details.key) = bpm_and_key(tagged.tags());
        details.genre = text(ItemKey::Genre);
        details.year = tag.year().filter(|y| *y > 0);
        details.label = text(ItemKey::Label).or_else(|| text(ItemKey::Publisher));
        details.isrc = text(ItemKey::Isrc);
        details.music_brainz_id = all(&ItemKey::MusicBrainzRecordingId).into_iter().next();
        details.copyright = text(ItemKey::CopyrightMessage);
        details.encoder = text(ItemKey::EncoderSoftware);
        details.replay_gain = replay_gain(tagged.tags()).song.map(|db| format!("{db:+.2} dB"));
        for (role, key) in CREDITS {
            all(key).iter().for_each(|name| add_credit(&mut details.credits, role, name));
        }
        for (role, name) in listed_people(tag) {
            add_credit(&mut details.credits, &role, &name);
        }
    }
    details
}

#[cfg(test)]
pub(crate) mod tests {
    use super::*;

    /// A silent 16-bit mono WAV of the given length.
    pub(crate) fn write_wav(path: &Path, seconds: u32) {
        let rate = 8000u32;
        let size = rate * seconds * 2;
        let mut b = Vec::new();
        b.extend(b"RIFF");
        b.extend((36 + size).to_le_bytes());
        b.extend(b"WAVEfmt ");
        b.extend(16u32.to_le_bytes());
        b.extend(1u16.to_le_bytes());
        b.extend(1u16.to_le_bytes());
        b.extend(rate.to_le_bytes());
        b.extend((rate * 2).to_le_bytes());
        b.extend(2u16.to_le_bytes());
        b.extend(16u16.to_le_bytes());
        b.extend(b"data");
        b.extend(size.to_le_bytes());
        b.resize(b.len() + size as usize, 0);
        std::fs::write(path, b).unwrap();
    }

    pub(crate) fn temp(name: &str) -> PathBuf {
        let dir = std::env::temp_dir().join(format!("glint-{name}-test-{}", std::process::id()));
        std::fs::create_dir_all(&dir).unwrap();
        dir
    }

    fn quiet(_: usize, _: usize) {}

    #[test]
    fn covers_never_repeat_what_a_file_calls_them() {
        let kind = |mime: Option<&str>, data: &[u8]| {
            let picture = Picture::new_unchecked(PictureType::CoverFront, mime.map(MimeType::from_str), None, data.to_vec());
            cover_url(&picture).split_once(";base64,").unwrap().0.to_string()
        };
        assert_eq!(kind(Some("image/png"), b"x"), "data:image/png");
        assert_eq!(kind(Some("image/webp"), b"RIFF\0\0\0\0WEBPVP8 "), "data:image/webp");
        assert_eq!(kind(Some("PNG"), b"\x89PNG\r\n\x1a\n"), "data:image/png");
        for mime in [Some("image/jpeg\" onerror=\"alert(1)"), Some("text/html"), Some(""), None] {
            assert_eq!(kind(mime, b"x"), "data:image/jpeg", "{mime:?}");
        }
    }

    #[test]
    fn a_file_that_panics_counts_as_unreadable() {
        assert_eq!(unless_it_panics(|| Some(1)), Some(1));
        assert_eq!(unless_it_panics(|| -> Option<i32> { panic!("damaged file") }), None);
    }

    fn titles(tracks: &[LocalTrack]) -> Vec<&str> {
        tracks.iter().map(|t| t.title.as_str()).collect()
    }

    #[test]
    fn scans_folders_and_falls_back_to_file_names() {
        let dir = temp("scan");
        std::fs::create_dir_all(dir.join("album")).unwrap();
        write_wav(&dir.join("album").join("B side.WAV"), 2);
        write_wav(&dir.join("album").join("a side.wav"), 1);
        std::fs::write(dir.join("broken.mp3"), b"not audio").unwrap();
        std::fs::write(dir.join("notes.txt"), b"ignore me").unwrap();

        let folder = dir.to_string_lossy().into_owned();
        let tracks = rescan(&[folder.clone(), folder], Vec::new(), &quiet);
        std::fs::remove_dir_all(&dir).unwrap();

        assert_eq!(titles(&tracks), ["broken", "a side", "B side"]);
        assert_eq!(tracks[0].duration_ms, 0);
        assert_eq!(tracks[2].duration_ms, 2000);
        assert_eq!(tracks[1].artist, "Unknown Artist");
    }

    #[test]
    fn reads_file_details_and_credits() {
        use lofty::config::WriteOptions;
        use lofty::tag::{Tag, TagExt, TagType};
        let dir = temp("details");
        let path = dir.join("song.wav");
        write_wav(&path, 1);
        let plain = read_details(&path).unwrap();
        assert_eq!((plain.format.as_str(), plain.sample_rate, plain.bit_depth, plain.channels), ("WAV", Some(8000), Some(16), Some(1)));
        assert!(plain.bpm.is_none() && plain.credits.is_empty());

        let mut tag = Tag::new(TagType::Id3v2);
        tag.insert_text(ItemKey::IntegerBpm, "128".into());
        tag.insert_text(ItemKey::InitialKey, "Am".into());
        tag.insert_text(ItemKey::Isrc, "USABC2600001".into());
        tag.insert_text(ItemKey::Composer, "Ada".into());
        tag.save_to_path(&path, WriteOptions::default()).unwrap();
        let tagged = read_details(&path).unwrap();
        std::fs::write(dir.join("broken.mp3"), b"not audio").unwrap();
        let broken = read_details(&dir.join("broken.mp3"));
        std::fs::remove_dir_all(&dir).unwrap();
        assert_eq!(tagged.bpm.as_deref(), Some("128"));
        assert_eq!(tagged.key.as_deref(), Some("Am"));
        assert_eq!(tagged.isrc.as_deref(), Some("USABC2600001"));
        assert_eq!(tagged.credits, [Credit { role: "Composer".into(), names: vec!["Ada".into()] }]);
        assert!(broken.is_err());
    }

    #[test]
    fn reads_everyone_picard_lists() {
        use lofty::TextEncoding;
        use lofty::config::WriteOptions;
        use lofty::id3::v2::{FrameId, KeyValueFrame, UniqueFileIdentifierFrame};
        use lofty::tag::TagExt;
        let dir = temp("people");
        let path = dir.join("song.wav");
        write_wav(&path, 1);
        let mut song = Tag::new(TagType::Id3v2);
        song.insert_text(ItemKey::Composer, "Ada".into());
        let mut tag = Id3v2Tag::from(song);
        let id = b"833f00e1-781f-4edd-90e4-e52712618862".to_vec();
        tag.insert(Frame::UniqueFileIdentifier(UniqueFileIdentifierFrame::new("http://musicbrainz.org".into(), id)));
        let mut list = |id: &'static str, people: &[(&str, &str)]| {
            let people = people.iter().map(|(job, name)| (job.to_string(), name.to_string())).collect();
            tag.insert(Frame::KeyValue(KeyValueFrame::new(FrameId::Valid(id.into()), TextEncoding::UTF8, people)));
        };
        list("TIPL", &[("producer", "Bo"), ("Producer", "Cy"), ("mastering", "Di"), ("mix", "Ed"), ("producer", "")]);
        list("TMCL", &[("guitar", "Flo"), ("guitar", "Gus"), ("lead vocals", "Ada")]);
        tag.save_to_path(&path, WriteOptions::default()).unwrap();
        let details = read_details(&path).unwrap();
        std::fs::remove_dir_all(&dir).unwrap();

        let shown: Vec<String> = details.credits.iter().map(|c| format!("{}: {}", c.role, c.names.join(", "))).collect();
        assert_eq!(shown, ["Composer: Ada", "Producer: Bo, Cy", "Mix engineer: Ed", "Mastering engineer: Di", "Guitar: Flo, Gus", "Lead vocals: Ada"]);
        assert_eq!(details.music_brainz_id.as_deref(), Some("833f00e1-781f-4edd-90e4-e52712618862"));
    }

    #[test]
    fn reads_bpm_and_key_however_programs_write_them() {
        use lofty::mp4::Atom;
        use lofty::ogg::VorbisComments;
        let comments = |list: &[(&str, &str)]| {
            let mut comments = VorbisComments::default();
            for (key, value) in list {
                comments.push((*key).into(), (*value).into());
            }
            Tag::from(comments)
        };
        let found = |tags: &[Tag]| {
            let (bpm, key) = bpm_and_key(tags);
            (bpm.unwrap_or_default(), key.unwrap_or_default())
        };
        let pair = |bpm: &str, key: &str| (bpm.to_string(), key.to_string());

        let mut itunes = Ilst::default();
        itunes.insert(Atom::new(AtomIdent::Fourcc(*b"tmpo"), AtomData::SignedInteger(128)));
        assert_eq!(found(&[Tag::from(itunes)]), pair("128", ""));
        let mut unknown = Ilst::default();
        unknown.insert(Atom::new(AtomIdent::Fourcc(*b"tmpo"), AtomData::SignedInteger(0)));
        assert_eq!(found(&[Tag::from(unknown)]), pair("", ""));

        assert_eq!(found(&[comments(&[("BPM", "127.50"), ("initialkey", "8A")])]), pair("127.50", "8A"));
        assert_eq!(found(&[comments(&[("fbpm", "128"), ("Initial_Key", "Am")])]), pair("128", "Am"));
        // The second tag counts too, and zero or nonsense doesn't
        assert_eq!(found(&[comments(&[("BPM", "0"), ("KEY", " ")]), comments(&[("TEMPO", "90 BPM")])]), pair("90 BPM", ""));
        assert_eq!(found(&[comments(&[("BPM", "fast")])]), pair("", ""));
        assert_eq!([beats("127,5"), beats("NaN"), beats("-3"), beats("12000")], [Some(127.5), None, None, None]);
    }

    #[test]
    fn reads_the_bpm_itunes_writes_into_a_song() {
        let atom = |name: &[u8], body: &[u8]| [&(body.len() as u32 + 8).to_be_bytes(), name, body].concat();
        let number = atom(b"data", &[0, 0, 0, 21, 0, 0, 0, 0, 0, 128]);
        let title = atom(b"data", &[&[0, 0, 0, 1, 0, 0, 0, 0], &b"Song"[..]].concat());
        let list = atom(b"ilst", &[atom(b"\xa9nam", &title), atom(b"tmpo", &number)].concat());
        let meta = atom(b"meta", &[&[0; 4], &list[..]].concat());
        let file = [atom(b"ftyp", b"M4A \0\0\0\0"), atom(b"moov", &atom(b"udta", &meta))].concat();
        let options = ParseOptions::new().read_properties(false);
        let tagged = Probe::new(std::io::Cursor::new(file)).set_file_type(FileType::Mp4).options(options).read().unwrap();
        assert_eq!(tagged.primary_tag().unwrap().title().as_deref(), Some("Song"));
        assert_eq!(bpm_and_key(tagged.tags()).0.as_deref(), Some("128"));
    }

    #[test]
    fn songs_from_an_older_glint_are_read_once_more() {
        use lofty::config::WriteOptions;
        use lofty::tag::TagExt;
        let dir = temp("older");
        let path = dir.join("song.wav");
        write_wav(&path, 1);
        let mut tag = Tag::new(TagType::Id3v2);
        tag.insert_text(ItemKey::IntegerBpm, "128".into());
        tag.insert_text(ItemKey::InitialKey, "Am".into());
        tag.save_to_path(&path, WriteOptions::default()).unwrap();
        std::fs::write(dir.join("locked.mp3"), b"can't be read").unwrap();
        let folders = [dir.to_string_lossy().into_owned()];

        // What 0.6.0 saved
        let mut old: Vec<LocalTrack> = rescan(&folders, Vec::new(), &quiet)
            .into_iter()
            .map(|t| {
                let mut saved = serde_json::to_value(&t).unwrap();
                for new in ["bpm", "key", "tagsVersion"] {
                    saved.as_object_mut().unwrap().remove(new);
                }
                LocalTrack { added_at: 5, ..serde_json::from_value(saved).unwrap() }
            })
            .collect();
        assert_eq!((old[1].bpm, old[1].tags_version), (None, 0));
        old[0].duration_ms = 9000;
        old[0].title = "Known before".into();

        let mut next = rescan(&folders, old, &quiet);
        assert_eq!(titles(&next), ["Known before", "song"]);
        assert_eq!((next[1].bpm, next[1].key.as_deref(), next[1].added_at), (Some(128), Some("Am"), 5));
        // After that, only when the file changes
        next[1].bpm = Some(1);
        let again = rescan(&folders, next, &quiet);
        std::fs::remove_dir_all(&dir).unwrap();
        assert_eq!(again[1].bpm, Some(1));
    }

    #[test]
    fn reads_replay_gain() {
        use lofty::config::WriteOptions;
        use lofty::ogg::VorbisComments;
        use lofty::tag::TagExt;
        let dir = temp("gain");
        let path = dir.join("song.wav");
        write_wav(&path, 1);
        let plain = read_gain(&path);
        let mut tag = Tag::new(TagType::Id3v2);
        tag.insert_text(ItemKey::ReplayGainTrackGain, "-7.30 dB".into());
        tag.insert_text(ItemKey::ReplayGainAlbumGain, "+1.5".into());
        tag.save_to_path(&path, WriteOptions::default()).unwrap();
        let tagged = read_gain(&path);
        let shown = read_details(&path).unwrap().replay_gain;
        std::fs::write(dir.join("broken.mp3"), b"not audio").unwrap();
        let broken = read_gain(&dir.join("broken.mp3"));
        std::fs::remove_dir_all(&dir).unwrap();
        assert_eq!(plain, ReplayGain::default());
        assert_eq!(tagged, ReplayGain { song: Some(-7.3), album: Some(1.5) });
        assert_eq!(shown.as_deref(), Some("-7.30 dB"));
        assert_eq!(broken, ReplayGain::default());

        let comments = |list: &[(&str, &str)]| {
            let mut comments = VorbisComments::default();
            for (key, value) in list {
                comments.push((*key).into(), (*value).into());
            }
            replay_gain(&[Tag::new(TagType::Id3v2), comments.into()])
        };
        let opus = comments(&[("r128_track_gain", "-2816"), ("R128_ALBUM_GAIN", "0")]);
        assert_eq!(opus, ReplayGain { song: Some(-6.0), album: Some(5.0) });
        let odd = comments(&[("replaygain_track_gain", "NaN"), ("REPLAYGAIN_ALBUM_GAIN", "-900 dB")]);
        assert_eq!(odd, ReplayGain::default());
    }

    #[test]
    fn reads_lyrics_next_to_and_inside_a_song() {
        use lofty::config::WriteOptions;
        use lofty::tag::{Tag, TagExt, TagType};
        let dir = temp("lyrics");
        // Dots in the name aren't an extension
        let song = dir.join("01. Mr. Blue.wav");
        write_wav(&song, 1);
        let nothing = read_lyrics(&song);
        let mut tag = Tag::new(TagType::Id3v2);
        tag.insert_text(ItemKey::Lyrics, "Inside".into());
        tag.save_to_path(&song, WriteOptions::default()).unwrap();
        std::fs::write(dir.join("01. Mr. Blue.lrc"), "[00:01.00]Next to it").unwrap();
        std::fs::write(dir.join("other.lrc"), "wrong song").unwrap();
        let both = read_lyrics(&song);
        std::fs::write(dir.join("01. Mr. Blue.lrc"), vec![b'a'; MAX_LYRICS_BYTES as usize + 1]).unwrap();
        let too_big = read_lyrics(&song);
        std::fs::remove_dir_all(&dir).unwrap();
        assert_eq!(nothing, LocalLyrics::default());
        assert_eq!(both, LocalLyrics { file: Some("[00:01.00]Next to it".into()), tags: Some("Inside".into()) });
        assert_eq!(too_big.file, None);
    }

    #[test]
    fn reads_lyrics_however_programs_name_them() {
        use lofty::ogg::VorbisComments;
        let found = |list: &[(&str, &str)]| {
            let mut comments = VorbisComments::default();
            for (key, value) in list {
                comments.push((*key).into(), (*value).into());
            }
            tag_lyrics(TaggedFile::new(FileType::Flac, Default::default(), vec![comments.into()]))
        };
        for name in ["LYRICS", "UNSYNCEDLYRICS", "SyncedLyrics", "unsynced lyrics", "LYRICS_SYNCED"] {
            assert_eq!(found(&[("TITLE", "Song"), (name, "Words")]).as_deref(), Some("Words"), "{name}");
        }
        assert_eq!(found(&[("LYRICS", " "), ("LYRICIST", "Ada"), ("LYRICS_URL", "https://example.com")]), None);
        // Timed ones win, also when nothing is sung in the first ten minutes
        for timed in ["[00:01.00]Words", "[ti:Song]\n[10:01.00]Words", "[1:05]Words"] {
            assert_eq!(found(&[("LYRICS", "[Verse 1]\nWords"), ("SYNCEDLYRICS", timed)]).as_deref(), Some(timed));
        }
        assert!(names_lyrics("----:com.apple.iTunes:SYNCEDLYRICS"));
        assert!(["[Chorus]", "[0]", "[ar:12]", "[offset:500]", "1:05"].iter().all(|line| !has_time(line)));
    }

    #[test]
    fn reads_synced_lyrics_inside_an_mp3() {
        let dir = temp("sylt");
        let path = dir.join("song.mp3");
        let id3_frame = |id: &[u8], body: &[u8]| [id, &(body.len() as u32).to_be_bytes(), &[0, 0], body].concat();
        let sylt = |language: &[u8], content: u8, unit: u8, text: &[u8], time: u32| {
            id3_frame(b"SYLT", &[&[0], language, &[unit, content, 0], text, &[0], &time.to_be_bytes()].concat())
        };
        let lyrics = |frames: &[Vec<u8>]| {
            let frames = frames.concat();
            let size = frames.len() as u32;
            let size = [21, 14, 7, 0].map(|shift| (size >> shift & 0x7F) as u8);
            let mut song = [b"ID3\x03\0\0", &size[..], &frames].concat();
            for _ in 0..10 {
                // One silent MPEG-1 Layer III frame, 128 kbit/s at 44.1 kHz
                song.extend([0xFF, 0xFB, 0x90, 0x64]);
                song.resize(song.len() + 413, 0);
            }
            std::fs::write(&path, song).unwrap();
            read_lyrics(&path).tags
        };
        let plain = id3_frame(b"USLT", b"\0eng\0Plain words");
        let chords = sylt(b"eng", 5, 2, b"Am", 1000);
        let words = sylt(b"eng", 1, 2, b"Timed words", 12_340);

        let both = lyrics(&[plain.clone(), chords.clone(), words]);
        let only_chords = lyrics(&[plain, chords]);
        let in_frames = lyrics(&[sylt(b"\0\0\0", 1, 1, b"Counted", 100)]);
        std::fs::remove_dir_all(&dir).unwrap();
        assert_eq!(both.as_deref(), Some("[00:12.340]Timed words"));
        assert_eq!(only_chords.as_deref(), Some("Plain words"));
        assert_eq!(in_frames.as_deref(), Some("[00:02.612]Counted"));
    }

    #[test]
    fn reads_lyrics_in_older_encodings() {
        let utf16: Vec<u8> = [0xFF, 0xFE].into_iter().chain("né 日".encode_utf16().flat_map(u16::to_le_bytes)).collect();
        assert_eq!(decode_text(&utf16), "né 日");
        assert_eq!(decode_text("\u{feff}né".as_bytes()), "né");
        assert_eq!(decode_text("né".as_bytes()), "né");
        assert_eq!(decode_text(b"n\xe9 it\x92s"), "né it’s");
    }

    #[test]
    fn rescan_reuses_unchanged_files_and_drops_deleted_ones() {
        let dir = temp("rescan");
        for name in ["same", "changed", "deleted"] {
            write_wav(&dir.join(format!("{name}.wav")), 1);
        }
        let folders = [dir.to_string_lossy().into_owned()];
        let mut first = rescan(&folders, Vec::new(), &quiet);
        for t in &mut first {
            t.title = format!("saved {}", t.title);
            t.added_at = 5;
        }
        write_wav(&dir.join("changed.wav"), 3);
        std::fs::remove_file(dir.join("deleted.wav")).unwrap();

        let second = rescan(&folders, first, &quiet);
        std::fs::remove_dir_all(&dir).unwrap();
        assert_eq!(titles(&second), ["changed", "saved same"]);
        assert_eq!(second[0].duration_ms, 3000);
        assert_eq!(second[0].added_at, 5);
    }

    #[test]
    fn a_song_that_could_not_be_read_is_tried_again() {
        let dir = temp("retry");
        let [new, old] = [dir.join("a new.wav"), dir.join("known.wav")];
        std::fs::write(&new, b"not here yet").unwrap();
        write_wav(&old, 2);
        let folders = [dir.to_string_lossy().into_owned()];
        let mut saved = rescan(&folders, Vec::new(), &quiet);
        assert_eq!((saved[0].duration_ms, saved[1].duration_ms), (0, 2000));
        // An older Glint saved that one as if it had been read
        saved[0].tags_version = TAGS_VERSION;
        saved[1].title = "Known".into();
        saved[1].added_at = 5;

        // Reading works again, and the file's date and size say nothing about that
        let real = stamp(&new);
        write_wav(&new, 1);
        (saved[0].modified, saved[0].size) = stamp(&new);
        assert_ne!(real, stamp(&new));
        std::fs::write(&old, b"changed, but locked").unwrap();
        let next = rescan(&folders, saved, &quiet);
        assert_eq!(next[0].duration_ms, 1000);
        assert_eq!((next[1].title.as_str(), next[1].duration_ms, next[1].added_at), ("Known", 2000, 5));

        write_wav(&old, 3);
        let again = rescan(&folders, next, &quiet);
        std::fs::remove_dir_all(&dir).unwrap();
        assert_eq!((again[1].title.as_str(), again[1].duration_ms, again[1].added_at), ("known", 3000, 5));
    }

    #[test]
    fn moved_songs_keep_what_was_known() {
        let dir = temp("moved");
        let at = |path: &str| dir.join(path);
        let write = |path: &str, seconds: u32| {
            std::fs::create_dir_all(at(path).parent().unwrap()).unwrap();
            write_wav(&at(path), seconds);
            // All with the same date, as when an album is copied
            let file = std::fs::File::options().write(true).open(at(path)).unwrap();
            file.set_modified(UNIX_EPOCH + std::time::Duration::from_secs(1_000_000)).unwrap();
        };
        for (path, seconds) in [("old/A/1.wav", 1), ("old/A/2.wav", 2), ("old/B/2.wav", 2), ("old/C/3.wav", 3), ("old/D/3.wav", 3), ("stays/4.wav", 4)] {
            write(path, seconds);
        }
        let folders = [dir.to_string_lossy().into_owned()];
        let saved: Vec<LocalTrack> = rescan(&folders, Vec::new(), &quiet)
            .into_iter()
            .enumerate()
            .map(|(i, t)| {
                // Two different songs that happen to look the same from outside
                let title = if Path::new(&t.path).ends_with("C/3.wav") { "Another".into() } else { format!("Known {}", t.title) };
                LocalTrack { title, added_at: i as u64 + 1, ..t }
            })
            .collect();
        let before: HashMap<String, u64> = saved.iter().map(|t| (t.path.clone(), t.added_at)).collect();

        std::fs::rename(at("old"), at("new")).unwrap();
        write("copy/4.wav", 4);
        write("new/A/5.wav", 1);
        let next = rescan(&folders, saved, &quiet);
        std::fs::remove_dir_all(&dir).unwrap();
        let of = |path: &str| {
            let full = path.split('/').fold(dir.clone(), |dir, part| dir.join(part));
            next.iter().find(|t| Path::new(&t.path) == full).unwrap()
        };
        let old = |path: &str| before[&path.split('/').fold(dir.clone(), |dir, part| dir.join(part)).to_string_lossy().into_owned()];
        assert_eq!(next.len(), 8);
        assert!(next.iter().all(|t| !t.missing));
        assert_eq!((of("new/A/1.wav").title.as_str(), of("new/A/1.wav").added_at), ("Known 1", old("old/A/1.wav")));
        // Copies of one song each follow their own folder
        assert_eq!(of("new/A/2.wav").added_at, old("old/A/2.wav"));
        assert_eq!(of("new/B/2.wav").added_at, old("old/B/2.wav"));
        assert_eq!(of("stays/4.wav").added_at, old("stays/4.wav"));
        // Which of two songs it was would be a guess, a copy next to the original is new, and so is another name
        for (path, title) in [("new/C/3.wav", "3"), ("new/D/3.wav", "3"), ("copy/4.wav", "4"), ("new/A/5.wav", "5")] {
            assert_eq!(of(path).title, title);
            assert!(of(path).added_at > 1000);
        }
    }

    #[test]
    fn songs_follow_when_the_library_folder_gets_a_new_name() {
        let dir = temp("renamed");
        let [old, new] = [dir.join("Music"), dir.join("Songs")];
        std::fs::create_dir_all(&old).unwrap();
        write_wav(&old.join("a.wav"), 1);
        let [first, second] = [&old, &new].map(|p| p.to_string_lossy().into_owned());
        let mut saved = rescan(&[first.clone()], Vec::new(), &quiet);
        saved[0].added_at = 5;
        std::fs::rename(&old, &new).unwrap();

        let saved = rescan(&[first.clone()], saved, &quiet);
        let both = rescan(&[first, second.clone()], saved, &quiet);
        assert_eq!(both.iter().map(|t| (t.missing, t.added_at)).collect::<Vec<_>>(), [(true, 5), (false, 5)]);
        let after = rescan(&[second], both, &quiet);
        std::fs::remove_dir_all(&dir).unwrap();
        assert_eq!(after.iter().map(|t| (t.missing, t.added_at)).collect::<Vec<_>>(), [(false, 5)]);
    }

    #[test]
    fn keeps_songs_from_missing_folders_until_they_are_removed() {
        let dir = temp("missing");
        write_wav(&dir.join("song.wav"), 1);
        let folders = [dir.to_string_lossy().into_owned()];
        let tracks = rescan(&folders, Vec::new(), &quiet);
        std::fs::remove_dir_all(&dir).unwrap();

        let gone = rescan(&folders, tracks, &quiet);
        assert_eq!(gone.len(), 1);
        assert!(gone[0].missing);

        std::fs::create_dir_all(&dir).unwrap();
        write_wav(&dir.join("song.wav"), 1);
        let back = rescan(&folders, gone, &quiet);
        std::fs::remove_dir_all(&dir).unwrap();
        assert!(!back[0].missing);
        assert!(rescan(&[], back, &quiet).is_empty());
    }
}
