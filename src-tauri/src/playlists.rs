//! Favorites and playlists. Kept apart from the scanned library so a rescan can't touch them.

use crate::storage;
use serde::{Deserialize, Serialize};
use std::path::PathBuf;
use std::sync::Mutex;
use tauri::{AppHandle, State};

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

/// A song with 1 to 5 stars.
#[derive(Serialize, Deserialize, Default, Clone)]
#[serde(default)]
pub struct Rating {
    #[serde(flatten)]
    song: TrackRef,
    stars: u8,
}

#[derive(Serialize, Deserialize, Default, Clone)]
#[serde(rename_all = "camelCase", default)]
pub struct PlaylistFile {
    favorites: Vec<TrackRef>,
    playlists: Vec<Playlist>,
    #[serde(skip_serializing_if = "Vec::is_empty")]
    ratings: Vec<Rating>,
    /// Copies of songs that the library leaves out.
    #[serde(skip_serializing_if = "Vec::is_empty")]
    hidden: Vec<TrackRef>,
}

/// Held while reading or writing, so quick edits can't overlap.
#[derive(Default)]
pub struct PlaylistLock(Mutex<()>);

fn file(app: &AppHandle) -> Result<PathBuf, String> {
    let dir = crate::devtools::data_dir(app).map_err(|e| e.to_string())?;
    Ok(dir.join("playlists.json"))
}

// Every heart and star is a save that waits for the disk, so these stay off the main thread

#[tauri::command(async)]
pub fn load_playlists(app: AppHandle, lock: State<'_, PlaylistLock>) -> Result<PlaylistFile, String> {
    let _guard = lock.0.lock().map_err(|e| e.to_string())?;
    storage::read_json(&file(&app)?)
}

#[tauri::command(async)]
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

    #[test]
    fn keeps_stars_and_hidden_copies() {
        let saved = r#"{"favorites":[],"playlists":[],
            "ratings":[{"path":"/a.mp3","title":"A","artist":"B","album":"C","durationMs":1000,"stars":4}],
            "hidden":[{"path":"/b.mp3","title":"A","artist":"B","album":"C","durationMs":1000}]}"#;
        let file: PlaylistFile = serde_json::from_str(saved).unwrap();
        let written = serde_json::to_value(&file).unwrap();
        assert_eq!(written, serde_json::from_str::<serde_json::Value>(saved).unwrap());
    }
}
