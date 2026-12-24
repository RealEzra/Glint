//! Small JSON files in the app data folder, written so a crash can't leave them half finished.

use serde::{de::DeserializeOwned, Serialize};
use std::path::Path;

/// Returns the default when the file is missing. A damaged file is kept next to it as `*.damaged`.
pub fn read_json<T: DeserializeOwned + Default>(path: &Path) -> Result<T, String> {
    let bytes = match std::fs::read(path) {
        Ok(bytes) => bytes,
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => return Ok(T::default()),
        // Don't treat a locked or unreadable file as empty, or the next save would wipe it
        Err(e) => return Err(format!("Couldn't read {}: {e}", path.display())),
    };
    serde_json::from_slice(&bytes).or_else(|_| {
        std::fs::rename(path, path.with_extension("json.damaged"))
            .map_err(|e| format!("Couldn't set aside damaged {}: {e}", path.display()))?;
        Ok(T::default())
    })
}

pub fn write_json<T: Serialize>(path: &Path, value: &T) -> Result<(), String> {
    let bytes = serde_json::to_vec(value).map_err(|e| e.to_string())?;
    write_file(path, &bytes)
}

fn write_file(path: &Path, bytes: &[u8]) -> Result<(), String> {
    use std::io::Write;
    let save = || -> std::io::Result<()> {
        if let Some(dir) = path.parent() {
            std::fs::create_dir_all(dir)?;
        }
        let temp = path.with_extension("json.tmp");
        let mut file = std::fs::File::create(&temp)?;
        file.write_all(bytes)?;
        file.sync_all()?;
        drop(file);
        std::fs::rename(&temp, path)
    };
    save().map_err(|e| format!("Couldn't save {}: {e}", path.display()))
}

/// Asks where to save a backup or playlist. Returns false when the person closed the window.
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
        _ => return Err("Glint can't save that kind of file.".into()),
    };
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
    write_file(&path, contents.as_bytes())?;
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
        std::fs::remove_dir_all(&dir).unwrap();
    }
}
