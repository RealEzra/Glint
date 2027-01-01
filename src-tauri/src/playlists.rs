//! Favorites and playlists. Kept apart from the scanned library so a rescan can't touch them.

use crate::storage;
use serde::{Deserialize, Serialize};
use std::path::PathBuf;
use std::sync::Mutex;
use tauri::{AppHandle, Manager, State};

/// Enough detail to find a song again after its file moves.
#[derive(Serialize, Deserialize, Default, Clone)]
#[serde(rename_all = "camelCase", default)]
pub struct TrackRef {
    path: String,
    title: String,
    artist: String,
    album: String,
    duration_ms: u64,
}

#[derive(Serialize, Deserialize, Default, Clone)]
#[serde(rename_all = "camelCase", default)]
pub struct Playlist {
    id: String,
    name: String,
    created_at: u64,
    tracks: Vec<TrackRef>,
    /// For smart playlists, which find their own songs. Only the app reads what's inside.
    #[serde(skip_serializing_if = "Option::is_none")]
    rules: Option<serde_json::Value>,
}

#[derive(Serialize, Deserialize, Default, Clone)]
#[serde(rename_all = "camelCase", default)]
pub struct PlaylistFile {
    favorites: Vec<TrackRef>,
    playlists: Vec<Playlist>,
}

/// Held while reading or writing, so quick edits can't overlap.
#[derive(Default)]
pub struct PlaylistLock(Mutex<()>);

fn file(app: &AppHandle) -> Result<PathBuf, String> {
    let dir = app.path().app_data_dir().map_err(|e| e.to_string())?;
    Ok(dir.join("playlists.json"))
}

#[tauri::command]
pub fn load_playlists(app: AppHandle, lock: State<'_, PlaylistLock>) -> Result<PlaylistFile, String> {
    let _guard = lock.0.lock().map_err(|e| e.to_string())?;
    storage::read_json(&file(&app)?)
}

#[tauri::command]
pub fn save_playlists(
    app: AppHandle,
    lock: State<'_, PlaylistLock>,
    data: PlaylistFile,
) -> Result<(), String> {
    let _guard = lock.0.lock().map_err(|e| e.to_string())?;
    storage::write_json(&file(&app)?, &data)
}

#[cfg(test)]
mod tests {
    use super::PlaylistFile;

    #[test]
    fn keeps_rules_and_reads_older_files() {
        let saved = r#"{"favorites":[],"playlists":[
            {"id":"a","name":"Old","createdAt":1,"tracks":[]},
            {"id":"b","name":"Smart","createdAt":2,"tracks":[],"rules":{"order":"plays","limit":25}}]}"#;
        let file: PlaylistFile = serde_json::from_str(saved).unwrap();
        let written = serde_json::to_value(&file).unwrap();
        assert_eq!(written, serde_json::from_str::<serde_json::Value>(saved).unwrap());
    }
}
