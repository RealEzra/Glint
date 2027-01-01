//! The last queue of local songs, so it can carry on after a restart. Only the app reads what's inside.

use crate::storage;
use serde_json::Value;
use std::path::PathBuf;
use std::sync::Mutex;
use tauri::{AppHandle, Manager};

/// Two saves at once would write into the same temporary file.
static SAVING: Mutex<()> = Mutex::new(());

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
    let _saving = SAVING.lock().unwrap_or_else(|e| e.into_inner());
    storage::write_json(&file(&app)?, &queue)
}
