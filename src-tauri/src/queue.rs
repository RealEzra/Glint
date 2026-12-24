//! The last queue of local songs, so it can carry on after a restart. Only the app reads what's inside.

use crate::storage;
use serde_json::Value;
use std::path::PathBuf;
use tauri::{AppHandle, Manager};

fn file(app: &AppHandle) -> Result<PathBuf, String> {
    let dir = app.path().app_data_dir().map_err(|e| e.to_string())?;
    Ok(dir.join("queue.json"))
}

// A queue can hold a whole library, so these stay off the main thread

#[tauri::command(async)]
pub fn load_queue(app: AppHandle) -> Result<Option<Value>, String> {
    storage::read_json(&file(&app)?)
}

#[tauri::command(async)]
pub fn save_queue(app: AppHandle, queue: Option<Value>) -> Result<(), String> {
    storage::write_json(&file(&app)?, &queue)
}
