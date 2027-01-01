//! The current song as `now-playing.txt` and `cover.png` in a folder the streamer picked, for programs that read files.
//! The main window makes the text and the picture. It can't choose where they go: only the dialog here sets the folder,
//! and the names never change.

use crate::storage;
use serde::{Deserialize, Serialize};
use std::fs::{self, OpenOptions};
use std::io::Write;
use std::path::{Path, PathBuf};
use std::sync::{Mutex, MutexGuard, PoisonError};
use std::time::Duration;
use tauri::{AppHandle, Manager, State, WebviewWindow};

const TEXT: &str = "now-playing.txt";
const COVER: &str = "cover.png";
/// See-through and as large as every other cover, so a picture source keeps its size.
const NO_COVER: &[u8] = include_bytes!("no_cover.png");
const MAX_TEXT_BYTES: usize = 8 * 1024;
const MAX_COVER_BYTES: usize = 4 * 1024 * 1024;
const MAX_TEMPLATE_CHARS: usize = 300;

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct Settings {
    on: bool,
    /// Empty until one is picked.
    folder: PathBuf,
    template: String,
    /// Leaves the last song there while nothing plays, instead of emptying the files.
    keep_last: bool,
}

impl Default for Settings {
    fn default() -> Self {
        Self { on: false, folder: PathBuf::new(), template: "{artist} - {title}".into(), keep_last: false }
    }
}

#[derive(Debug, PartialEq, Serialize)]
pub struct Picked {
    settings: Settings,
    /// Files in there that would be replaced. The folder isn't used until the person agrees.
    replaces: Vec<&'static str>,
}

#[derive(Default)]
struct Inner {
    settings: Settings,
    loaded: bool,
    waiting: Option<PathBuf>,
}

pub struct NowPlayingFiles {
    path: PathBuf,
    inner: Mutex<Inner>,
}

/// Readers see the old file or the new one, never half of one. The name in between is removed first and has to be new,
/// so a link with that name can't send the song elsewhere.
fn replace(folder: &Path, name: &str, bytes: &[u8]) -> std::io::Result<()> {
    let temp = folder.join(format!("{name}.tmp"));
    let _ = fs::remove_file(&temp);
    let done = OpenOptions::new().write(true).create_new(true).open(&temp).and_then(|mut f| f.write_all(bytes)).and_then(|()| {
        // On Windows this fails for as long as another program reads the old file
        let mut tries = 0;
        loop {
            match fs::rename(&temp, folder.join(name)) {
                Err(_) if tries < 5 => {
                    tries += 1;
                    std::thread::sleep(Duration::from_millis(40));
                }
                result => return result,
            }
        }
    });
    if done.is_err() {
        let _ = fs::remove_file(&temp);
    }
    done
}

fn write(folder: &Path, text: &str, cover: Option<&[u8]>) -> Result<(), String> {
    // Never made here, since the drive it was on can be gone
    if folder.as_os_str().is_empty() || !folder.is_dir() {
        return Err("Glint can't find the folder anymore. Pick another one.".into());
    }
    replace(folder, TEXT, text.as_bytes())
        .and_then(|()| replace(folder, COVER, cover.unwrap_or(NO_COVER)))
        .map_err(|e| format!("Couldn't save the song in that folder: {e}"))
}

/// Pictures arrive as base64, and must really be PNG files.
fn read_cover(cover: &str) -> Result<Vec<u8>, String> {
    use base64::{engine::general_purpose::STANDARD, Engine};
    let bytes = if cover.len() <= MAX_COVER_BYTES * 4 / 3 + 4 { STANDARD.decode(cover).ok() } else { None };
    bytes.filter(|b| b.starts_with(b"\x89PNG\r\n\x1a\n")).ok_or_else(|| "The cover is damaged.".into())
}

impl NowPlayingFiles {
    pub fn new(path: PathBuf) -> Self {
        Self { path, inner: Mutex::default() }
    }

    fn lock(&self) -> MutexGuard<'_, Inner> {
        let mut inner = self.inner.lock().unwrap_or_else(PoisonError::into_inner);
        if !inner.loaded {
            if let Ok(settings) = storage::read_json(&self.path) {
                inner.settings = settings;
                inner.loaded = true;
            }
        }
        inner
    }

    fn change(&self, inner: &mut Inner, settings: Settings) -> Result<Settings, String> {
        if !inner.loaded {
            return Err(format!("Couldn't read {}", self.path.display()));
        }
        storage::write_json(&self.path, &settings)?;
        let old = std::mem::replace(&mut inner.settings, settings.clone());
        // Nothing updates the old files anymore, so they'd show this song forever
        if old.on && !old.keep_last && (!settings.on || settings.folder != old.folder) {
            let _ = write(&old.folder, "", None);
        }
        Ok(settings)
    }

    fn set(&self, on: bool, template: String, keep_last: bool) -> Result<Settings, String> {
        let mut inner = self.lock();
        let folder = inner.settings.folder.clone();
        let template = template.chars().take(MAX_TEMPLATE_CHARS).collect();
        self.change(&mut inner, Settings { on: on && !folder.as_os_str().is_empty(), folder, template, keep_last })
    }

    fn pick(&self, folder: PathBuf) -> Result<Picked, String> {
        let folder = folder.canonicalize().map_err(|e| format!("Couldn't open that folder: {e}"))?;
        let mut inner = self.lock();
        let same = folder == inner.settings.folder;
        let replaces: Vec<_> = [TEXT, COVER].into_iter().filter(|name| !same && folder.join(name).symlink_metadata().is_ok()).collect();
        inner.waiting = Some(folder);
        if replaces.is_empty() {
            return Ok(Picked { settings: self.accept(&mut inner)?, replaces });
        }
        Ok(Picked { settings: inner.settings.clone(), replaces })
    }

    /// Picking a folder also turns it on, since that's what it's for.
    fn accept(&self, inner: &mut Inner) -> Result<Settings, String> {
        let folder = inner.waiting.take().ok_or("Pick the folder again.")?;
        let settings = Settings { on: true, folder, ..inner.settings.clone() };
        self.change(inner, settings)
    }

    /// Without a text nothing plays.
    fn show(&self, text: Option<String>, cover: Option<Vec<u8>>) -> Result<(), String> {
        let inner = self.lock();
        let Settings { on, folder, keep_last, .. } = &inner.settings;
        match text {
            _ if !on => Ok(()),
            None if *keep_last => Ok(()),
            None => write(folder, "", None),
            Some(text) if text.len() > MAX_TEXT_BYTES => Err("That text is too long.".into()),
            Some(text) => write(folder, &text, cover.as_deref()),
        }
    }
}

/// Glint can't update the files while it's closed.
pub fn quit(app: &AppHandle) {
    if let Some(files) = app.try_state::<NowPlayingFiles>() {
        let _ = files.show(None, None);
    }
}

fn only_main(window: &WebviewWindow) -> Result<(), String> {
    if window.label() == "main" { Ok(()) } else { Err("Only Glint's main window can do that.".into()) }
}

#[tauri::command(async)]
pub fn get_now_playing_files(files: State<'_, NowPlayingFiles>) -> Settings {
    files.lock().settings.clone()
}

#[tauri::command(async)]
pub fn set_now_playing_files(
    window: WebviewWindow,
    files: State<'_, NowPlayingFiles>,
    on: bool,
    template: String,
    keep_last: bool,
) -> Result<Settings, String> {
    only_main(&window)?;
    files.set(on, template, keep_last)
}

/// Asks for a folder. Nothing when the person closed the window.
#[tauri::command(async)]
pub fn pick_now_playing_folder(window: WebviewWindow, files: State<'_, NowPlayingFiles>) -> Result<Option<Picked>, String> {
    use tauri_plugin_dialog::DialogExt;
    only_main(&window)?;
    let Some(folder) = window.dialog().file().set_parent(&window).blocking_pick_folder() else {
        return Ok(None);
    };
    files.pick(folder.into_path().map_err(|e| e.to_string())?).map(Some)
}

/// Uses the picked folder although it has files with these names.
#[tauri::command(async)]
pub fn use_now_playing_folder(window: WebviewWindow, files: State<'_, NowPlayingFiles>) -> Result<Settings, String> {
    only_main(&window)?;
    let mut inner = files.lock();
    files.accept(&mut inner)
}

#[tauri::command(async)]
pub fn write_now_playing(
    window: WebviewWindow,
    files: State<'_, NowPlayingFiles>,
    text: Option<String>,
    cover: Option<String>,
) -> Result<(), String> {
    only_main(&window)?;
    files.show(text, cover.as_deref().map(read_cover).transpose()?)
}

#[cfg(test)]
mod tests {
    use super::*;

    struct Folder(PathBuf);
    impl Folder {
        fn new(name: &str) -> Self {
            let dir = std::env::temp_dir().join(format!("glint-now-playing-{name}-{}", std::process::id()));
            let _ = fs::remove_dir_all(&dir);
            fs::create_dir_all(dir.join("a")).unwrap();
            fs::create_dir_all(dir.join("b")).unwrap();
            Self(dir)
        }
        fn files(&self) -> NowPlayingFiles {
            NowPlayingFiles::new(self.0.join("now-playing.json"))
        }
        fn read(&self, file: &str) -> Vec<u8> {
            fs::read(self.0.join(file)).unwrap()
        }
        fn names(&self, dir: &str) -> Vec<String> {
            let mut names: Vec<_> = fs::read_dir(self.0.join(dir)).unwrap().map(|e| e.unwrap().file_name().into_string().unwrap()).collect();
            names.sort();
            names
        }
    }
    impl Drop for Folder {
        fn drop(&mut self) {
            let _ = fs::remove_dir_all(&self.0);
        }
    }

    const PNG: &[u8] = b"\x89PNG\r\n\x1a\n123";
    fn song(files: &NowPlayingFiles, text: &str) -> Result<(), String> {
        files.show(Some(text.into()), Some(PNG.into()))
    }

    #[test]
    fn writes_only_its_two_files_and_only_while_on() {
        let dir = Folder::new("two");
        let files = dir.files();
        song(&files, "Song").unwrap();
        // Without a folder it can't be turned on
        assert!(!files.set(true, "{title}".into(), false).unwrap().on);
        let picked = files.pick(dir.0.join("a")).unwrap();
        assert!(picked.settings.on && picked.replaces.is_empty());
        assert_eq!(dir.names("a"), Vec::<String>::new());
        song(&files, "Björk - Jóga").unwrap();
        song(&files, "Next").unwrap();
        assert_eq!(dir.names("a"), [COVER, TEXT]);
        assert_eq!((dir.read("a/now-playing.txt"), dir.read("a/cover.png")), (b"Next".to_vec(), PNG.to_vec()));
        files.show(Some("No cover".into()), None).unwrap();
        assert_eq!(dir.read("a/cover.png"), NO_COVER);
        // Another start of Glint goes on with it
        assert_eq!(dir.files().lock().settings, files.lock().settings);
    }

    #[test]
    fn empties_the_files_when_nothing_plays_unless_asked_not_to() {
        let dir = Folder::new("quiet");
        let files = dir.files();
        files.pick(dir.0.join("a")).unwrap();
        song(&files, "Song").unwrap();
        files.show(None, None).unwrap();
        assert_eq!((dir.read("a/now-playing.txt"), dir.read("a/cover.png")), (Vec::new(), NO_COVER.to_vec()));
        song(&files, "Song").unwrap();
        files.set(true, "{title}".into(), true).unwrap();
        files.show(None, None).unwrap();
        files.set(false, "{title}".into(), true).unwrap();
        assert_eq!(dir.read("a/now-playing.txt"), b"Song");
        // Turned off, or in another folder, the old one shouldn't show this song forever
        files.set(true, "{title}".into(), false).unwrap();
        files.pick(dir.0.join("b")).unwrap();
        assert_eq!(dir.read("a/now-playing.txt"), b"");
        song(&files, "Song").unwrap();
        files.set(false, "{title}".into(), false).unwrap();
        assert_eq!(dir.read("b/now-playing.txt"), b"");
    }

    #[test]
    fn asks_before_it_replaces_someones_files() {
        let dir = Folder::new("ask");
        let files = dir.files();
        fs::write(dir.0.join("a/cover.png"), b"mine").unwrap();
        assert!(files.accept(&mut files.lock()).is_err());
        let picked = files.pick(dir.0.join("a")).unwrap();
        assert_eq!((picked.settings.on, picked.replaces), (false, vec![COVER]));
        song(&files, "Song").unwrap();
        assert_eq!(dir.read("a/cover.png"), b"mine");
        assert!(files.accept(&mut files.lock()).unwrap().on);
        song(&files, "Song").unwrap();
        assert_eq!(dir.read("a/cover.png"), PNG);
        // Its own files are fine
        assert!(files.pick(dir.0.join("a")).unwrap().replaces.is_empty());
    }

    #[test]
    fn a_folder_that_is_gone_is_not_made_again() {
        let dir = Folder::new("gone");
        let files = dir.files();
        files.pick(dir.0.join("a")).unwrap();
        fs::remove_dir_all(dir.0.join("a")).unwrap();
        assert!(song(&files, "Song").unwrap_err().contains("folder"));
        assert!(!dir.0.join("a").exists());
        assert!(files.pick(dir.0.join("a")).is_err());
    }

    #[cfg(unix)]
    #[test]
    fn follows_no_links_out_of_the_folder() {
        let dir = Folder::new("links");
        let files = dir.files();
        files.pick(dir.0.join("a")).unwrap();
        fs::write(dir.0.join("b/mine"), b"mine").unwrap();
        for name in ["now-playing.txt", "now-playing.txt.tmp", "cover.png.tmp"] {
            std::os::unix::fs::symlink(dir.0.join("b/mine"), dir.0.join("a").join(name)).unwrap();
        }
        song(&files, "Song").unwrap();
        assert_eq!((dir.read("b/mine"), dir.read("a/now-playing.txt")), (b"mine".to_vec(), b"Song".to_vec()));
    }

    #[test]
    fn takes_only_real_pictures() {
        assert_eq!(read_cover("iVBORw0KGgoA/w==").unwrap(), b"\x89PNG\r\n\x1a\n\x00\xff");
        for bad in ["not base64!", "aGVsbG8=", &"A".repeat(MAX_COVER_BYTES * 2)] {
            assert!(read_cover(bad).is_err());
        }
        assert!(read_cover(&base64::Engine::encode(&base64::engine::general_purpose::STANDARD, NO_COVER)).is_ok());
    }
}
