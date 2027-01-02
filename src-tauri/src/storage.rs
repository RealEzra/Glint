//! Small JSON files in the app data folder, written so a crash can't leave them half finished.

use serde::{de::DeserializeOwned, Serialize};
use std::path::Path;
use std::sync::{Mutex, PoisonError};

/// A saved file that was damaged, and the name its copy has now.
#[derive(Clone, Debug, PartialEq, Serialize)]
pub struct Damaged {
    name: String,
    copy: String,
}

/// Damaged files the page doesn't know about yet.
static DAMAGED: Mutex<Vec<Damaged>> = Mutex::new(Vec::new());

/// Each damaged file is only told once.
#[tauri::command]
pub fn take_damaged_files() -> Vec<Damaged> {
    std::mem::take(&mut *DAMAGED.lock().unwrap_or_else(PoisonError::into_inner))
}

/// Keeps a damaged file under another name, without replacing one from before.
fn set_aside(path: &Path) -> std::io::Result<()> {
    let copy = (1..)
        .map(|n| path.with_extension(if n == 1 { "json.damaged".into() } else { format!("json.damaged-{n}") }))
        .find(|copy| !copy.exists())
        .expect("there is always a next number");
    std::fs::rename(path, &copy)?;
    let name = |p: &Path| p.file_name().unwrap_or_default().to_string_lossy().into_owned();
    let damaged = Damaged { name: name(path), copy: name(&copy) };
    DAMAGED.lock().unwrap_or_else(PoisonError::into_inner).push(damaged);
    Ok(())
}

/// Returns the default when the file is missing. A damaged file is kept next to it as `*.damaged`.
pub fn read_json<T: DeserializeOwned + Default>(path: &Path) -> Result<T, String> {
    let bytes = match std::fs::read(path) {
        Ok(bytes) => bytes,
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => return Ok(T::default()),
        // Don't treat a locked or unreadable file as empty, or the next save would wipe it
        Err(e) => return Err(format!("Couldn't read {}: {e}", path.display())),
    };
    serde_json::from_slice(&bytes).or_else(|_| {
        set_aside(path)
            .map_err(|e| format!("Couldn't set aside damaged {}: {e}", path.display()))?;
        Ok(T::default())
    })
}

pub fn write_json<T: Serialize>(path: &Path, value: &T) -> Result<(), String> {
    let bytes = serde_json::to_vec(value).map_err(|e| e.to_string())?;
    write_file(path, &bytes)
}

/// For passwords and the like: other people who use this computer can't read the file.
#[cfg(any(desktop, test))]
pub fn write_private_json<T: Serialize>(path: &Path, value: &T) -> Result<(), String> {
    let bytes = serde_json::to_vec(value).map_err(|e| e.to_string())?;
    write(path, &bytes, true)
}

fn write_file(path: &Path, bytes: &[u8]) -> Result<(), String> {
    write(path, bytes, false)
}

fn write(path: &Path, bytes: &[u8], private: bool) -> Result<(), String> {
    use std::io::Write;
    let save = || -> std::io::Result<()> {
        if let Some(dir) = path.parent() {
            std::fs::create_dir_all(dir)?;
        }
        let temp = path.with_extension("json.tmp");
        let mut options = std::fs::OpenOptions::new();
        options.write(true).create(true).truncate(true);
        if private {
            // One left behind by a crash would keep its old permissions
            let _ = std::fs::remove_file(&temp);
            #[cfg(unix)]
            std::os::unix::fs::OpenOptionsExt::mode(&mut options, 0o600);
        }
        let mut file = options.open(&temp)?;
        file.write_all(bytes)?;
        file.sync_all()?;
        drop(file);
        std::fs::rename(&temp, path)
    };
    save().map_err(|e| format!("Couldn't save {}: {e}", path.display()))
}

/// Text is saved as it is. Pictures, videos, sounds and MIDI files arrive as base64, and must really be what they say.
#[cfg(any(desktop, test))]
fn file_bytes(extension: &str, contents: String) -> Result<Vec<u8>, String> {
    use base64::{engine::general_purpose::STANDARD, Engine};
    let fits: fn(&[u8]) -> bool = match extension {
        "png" => |bytes| bytes.starts_with(b"\x89PNG\r\n\x1a\n"),
        "mp4" => |bytes| bytes.get(4..8) == Some(b"ftyp"),
        "wav" => |bytes| bytes.starts_with(b"RIFF") && bytes.get(8..12) == Some(b"WAVE"),
        "mid" => |bytes| bytes.starts_with(b"MThd"),
        _ => return Ok(contents.into_bytes()),
    };
    STANDARD
        .decode(contents)
        .ok()
        .filter(|bytes| fits(bytes))
        .ok_or_else(|| {
            let what = match extension {
                "png" => "picture",
                "mp4" => "video",
                "wav" => "sound",
                _ => "MIDI file",
            };
            format!("The {what} is damaged.")
        })
}

/// Asks where to save a backup, playlist, picture, video, sound, lyrics or list of songs. Returns false when the person closed the window.
#[cfg(desktop)]
#[tauri::command]
pub async fn save_file(
    window: tauri::WebviewWindow,
    name: String,
    contents: String,
) -> Result<bool, String> {
    use tauri_plugin_dialog::DialogExt;
    let (kind, extension) = match Path::new(&name).extension().and_then(|e| e.to_str()) {
        Some("json") => ("Glint backup", "json"),
        Some("m3u8") => ("Playlist", "m3u8"),
        Some("png") => ("PNG image", "png"),
        Some("mp4") => ("Video", "mp4"),
        Some("wav") => ("Sound (WAV)", "wav"),
        Some("mid") => ("MIDI file", "mid"),
        Some("txt") => ("Text file", "txt"),
        Some("lrc") => ("Lyrics", "lrc"),
        Some("csv") => ("Spreadsheet (CSV)", "csv"),
        _ => return Err("Glint can't save that kind of file.".into()),
    };
    let bytes = file_bytes(extension, contents)?;
    let picked = window
        .dialog()
        .file()
        .set_parent(&window)
        .set_file_name(name)
        .add_filter(kind, &[extension])
        .blocking_save_file();
    let Some(path) = picked else {
        return Ok(false);
    };
    let path = path.into_path().map_err(|e| e.to_string())?;
    write_file(&path, &bytes)?;
    Ok(true)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn saves_replaces_and_recovers() {
        let dir = std::env::temp_dir().join(format!("glint-storage-test-{}", std::process::id()));
        let path = dir.join("list.json");
        assert_eq!(read_json::<Vec<u32>>(&path).unwrap(), Vec::<u32>::new());
        write_json(&path, &vec![1, 2]).unwrap();
        write_json(&path, &vec![3]).unwrap();
        assert_eq!(read_json::<Vec<u32>>(&path).unwrap(), [3]);

        std::fs::write(&path, b"[3, 4").unwrap();
        assert_eq!(read_json::<Vec<u32>>(&path).unwrap(), Vec::<u32>::new());
        assert_eq!(std::fs::read(dir.join("list.json.damaged")).unwrap(), b"[3, 4");

        // A second one doesn't replace the first
        std::fs::write(&path, b"[5").unwrap();
        assert_eq!(read_json::<Vec<u32>>(&path).unwrap(), Vec::<u32>::new());
        assert_eq!(std::fs::read(dir.join("list.json.damaged")).unwrap(), b"[3, 4");
        assert_eq!(std::fs::read(dir.join("list.json.damaged-2")).unwrap(), b"[5");
        // Other tests can add their own files
        let told = take_damaged_files().into_iter().filter(|d| d.name == "list.json").map(|d| d.copy);
        assert_eq!(told.collect::<Vec<_>>(), ["list.json.damaged", "list.json.damaged-2"]);
        std::fs::remove_dir_all(&dir).unwrap();
    }

    #[test]
    fn saves_text_as_it_is_and_only_real_pictures() {
        assert_eq!(file_bytes("json", "é".into()).unwrap(), "é".as_bytes());
        let png = b"\x89PNG\r\n\x1a\n\x00\xff";
        assert_eq!(file_bytes("png", "iVBORw0KGgoA/w==".into()).unwrap(), png);
        assert!(file_bytes("png", "not base64!".into()).is_err());
        assert!(file_bytes("png", "aGVsbG8=".into()).is_err());
        assert_eq!(file_bytes("mp4", "AAAAGGZ0eXA=".into()).unwrap(), b"\0\0\0\x18ftyp");
        assert!(file_bytes("mp4", "iVBORw0KGgoA/w==".into()).is_err());
        assert_eq!(file_bytes("wav", "UklGRiQAAABXQVZF".into()).unwrap(), b"RIFF$\0\0\0WAVE");
        assert_eq!(file_bytes("wav", "iVBORw0KGgoA/w==".into()).unwrap_err(), "The sound is damaged.");
        assert!(file_bytes("wav", "UklGRg==".into()).is_err());
        assert_eq!(file_bytes("mid", "TVRoZAAAAAY=".into()).unwrap(), b"MThd\0\0\0\x06");
        assert!(file_bytes("mid", "UklGRiQAAABXQVZF".into()).is_err());
    }
}
