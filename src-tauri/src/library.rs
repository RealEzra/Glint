//! Opens local audio files: pickers, folder scanning, tags and cover art.

use base64::Engine;
use lofty::file::{AudioFile, TaggedFileExt};
use lofty::picture::PictureType;
use lofty::tag::Accessor;
use serde::Serialize;
use std::path::{Path, PathBuf};
use tauri::{AppHandle, Manager, WebviewWindow};
use tauri_plugin_dialog::DialogExt;

const EXTENSIONS: &[&str] = &["mp3", "m4a", "flac", "ogg", "opus", "wav"];
const MAX_FILES: usize = 5000;
const MAX_DEPTH: usize = 12;

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct LocalTrack {
    path: String,
    title: String,
    artist: String,
    album: String,
    duration_ms: u64,
    #[serde(skip)]
    sort_key: (PathBuf, u32, u32, String),
}

fn is_audio(path: &Path) -> bool {
    path.extension()
        .and_then(|e| e.to_str())
        .is_some_and(|e| EXTENSIONS.contains(&e.to_ascii_lowercase().as_str()))
}

fn collect(path: &Path, depth: usize, out: &mut Vec<PathBuf>) {
    if out.len() >= MAX_FILES {
        return;
    }
    if path.is_file() {
        if is_audio(path) {
            out.push(path.to_path_buf());
        }
        return;
    }
    if depth >= MAX_DEPTH {
        return;
    }
    let Ok(entries) = std::fs::read_dir(path) else {
        return;
    };
    for entry in entries.flatten() {
        // Skip links so a folder that links to itself cannot loop
        if entry.file_type().is_ok_and(|t| !t.is_symlink()) {
            collect(&entry.path(), depth + 1, out);
        }
    }
}

fn read_track(path: &Path) -> LocalTrack {
    let file_name = path
        .file_stem()
        .map(|s| s.to_string_lossy().into_owned())
        .unwrap_or_default();
    let tagged = lofty::read_from_path(path).ok();
    let tag = tagged
        .as_ref()
        .and_then(|t| t.primary_tag().or_else(|| t.first_tag()));
    let text = |value: Option<std::borrow::Cow<'_, str>>| {
        value.map(|v| v.trim().to_string()).filter(|v| !v.is_empty())
    };

    LocalTrack {
        path: path.to_string_lossy().into_owned(),
        title: text(tag.and_then(|t| t.title())).unwrap_or_else(|| file_name.clone()),
        artist: text(tag.and_then(|t| t.artist())).unwrap_or_else(|| "Unknown Artist".into()),
        album: text(tag.and_then(|t| t.album())).unwrap_or_default(),
        duration_ms: tagged
            .as_ref()
            .map(|t| t.properties().duration().as_millis() as u64)
            .unwrap_or(0),
        sort_key: (
            path.parent().map(Path::to_path_buf).unwrap_or_default(),
            tag.and_then(|t| t.disk()).unwrap_or(0),
            tag.and_then(|t| t.track()).unwrap_or(0),
            file_name.to_lowercase(),
        ),
    }
}

/// Finds audio files in the given files and folders, in album order.
fn scan(paths: &[String]) -> Vec<LocalTrack> {
    let mut files = Vec::new();
    for path in paths {
        collect(Path::new(path), 0, &mut files);
    }
    files.sort();
    files.dedup();
    let mut tracks: Vec<LocalTrack> = files.iter().map(|f| read_track(f)).collect();
    tracks.sort_by(|a, b| a.sort_key.cmp(&b.sort_key));
    tracks
}

/// Shows the system picker. Returns an empty list if the user cancels.
#[tauri::command]
pub async fn pick_local_media(window: WebviewWindow, folder: bool) -> Vec<String> {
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

/// Reads track details and lets the webview stream exactly those files.
#[tauri::command]
pub async fn load_local_media(app: AppHandle, paths: Vec<String>) -> Result<Vec<LocalTrack>, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let tracks = scan(&paths);
        let scope = app.asset_protocol_scope();
        for track in &tracks {
            scope.allow_file(&track.path).map_err(|e| e.to_string())?;
        }
        Ok(tracks)
    })
    .await
    .map_err(|e| e.to_string())?
}

/// Embedded cover art as a data URL. Only works for files opened with `load_local_media`.
#[tauri::command]
pub async fn get_local_cover(app: AppHandle, path: String) -> Option<String> {
    if !app.asset_protocol_scope().is_allowed(&path) {
        return None;
    }
    tauri::async_runtime::spawn_blocking(move || {
        let tagged = lofty::read_from_path(&path).ok()?;
        let tag = tagged.primary_tag().or_else(|| tagged.first_tag())?;
        let picture = tag
            .get_picture_type(PictureType::CoverFront)
            .or_else(|| tag.pictures().first())?;
        let mime = picture.mime_type().map(|m| m.as_str()).unwrap_or("image/jpeg");
        let data = base64::engine::general_purpose::STANDARD.encode(picture.data());
        Some(format!("data:{mime};base64,{data}"))
    })
    .await
    .ok()?
}

#[cfg(test)]
mod tests {
    use super::*;

    /// A silent 16-bit mono WAV of the given length.
    fn write_wav(path: &Path, seconds: u32) {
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

    #[test]
    fn scans_folders_and_falls_back_to_file_names() {
        let dir = std::env::temp_dir().join(format!("glint-library-test-{}", std::process::id()));
        std::fs::create_dir_all(dir.join("album")).unwrap();
        write_wav(&dir.join("album").join("B side.WAV"), 2);
        write_wav(&dir.join("album").join("a side.wav"), 1);
        std::fs::write(dir.join("broken.mp3"), b"not audio").unwrap();
        std::fs::write(dir.join("notes.txt"), b"ignore me").unwrap();

        let folder = dir.to_string_lossy().into_owned();
        let tracks = scan(&[folder.clone(), folder]);
        std::fs::remove_dir_all(&dir).unwrap();

        let titles: Vec<_> = tracks.iter().map(|t| t.title.as_str()).collect();
        assert_eq!(titles, ["broken", "a side", "B side"]);
        assert_eq!(tracks[0].duration_ms, 0);
        assert_eq!(tracks[2].duration_ms, 2000);
        assert_eq!(tracks[1].artist, "Unknown Artist");
    }
}
