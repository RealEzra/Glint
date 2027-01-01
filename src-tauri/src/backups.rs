//! The backups Glint makes by itself, about once a week. They stay on this device. Only the app reads what's inside.

use serde::Serialize;
use std::fs::{self, File, OpenOptions};
use std::io::{ErrorKind, Read, Seek, SeekFrom, Write};
use std::path::{Path, PathBuf};
use tauri::{AppHandle, Manager};

const KEPT: usize = 3;
/// They can be large, so they cross to the app in parts.
const PART: u64 = 1 << 20;

#[derive(Debug, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Saved {
    name: String,
    /// In milliseconds since 1970.
    created_at: u64,
    plays: u64,
}

#[derive(Serialize)]
pub struct Part {
    text: String,
    /// Where the next part begins, or nothing after the last one.
    next: Option<u64>,
}

pub fn dir(app: &AppHandle) -> Result<PathBuf, String> {
    let data = app.path().app_data_dir().map_err(|e| e.to_string())?;
    // Android sends everything else in there to the person's Google account
    let data = if cfg!(target_os = "android") { data.join("no_backup") } else { data };
    Ok(data.join("backups"))
}

/// The name says what the app needs to know, so the files don't have to be opened for it.
fn read_name(name: &str) -> Option<Saved> {
    let (created_at, plays) = name.strip_prefix("glint-backup-")?.strip_suffix(".json")?.split_once('-')?;
    Some(Saved { name: name.into(), created_at: created_at.parse().ok()?, plays: plays.parse().ok()? })
}

/// Newest first.
fn list(dir: &Path) -> std::io::Result<Vec<Saved>> {
    let entries = match fs::read_dir(dir) {
        Err(e) if e.kind() == ErrorKind::NotFound => return Ok(Vec::new()),
        entries => entries?,
    };
    let mut saved = Vec::new();
    for entry in entries {
        saved.extend(entry?.file_name().to_str().and_then(read_name));
    }
    saved.sort_by_key(|s| std::cmp::Reverse(s.created_at));
    Ok(saved)
}

/// When the newest one was made, and where it is.
#[cfg(desktop)]
pub fn newest(dir: &Path) -> std::io::Result<Option<(u64, PathBuf)>> {
    Ok(list(dir)?.first().map(|saved| (saved.created_at, dir.join(&saved.name))))
}

fn unfinished(dir: &Path) -> PathBuf {
    dir.join("backup.tmp")
}

fn write(dir: &Path, part: &str, first: bool) -> std::io::Result<()> {
    fs::create_dir_all(dir)?;
    let mut options = OpenOptions::new();
    if first {
        options.write(true).create(true).truncate(true);
    } else {
        options.append(true);
    }
    let path = unfinished(dir);
    let written = options.open(&path)?.write_all(part.as_bytes());
    if written.is_err() {
        // The disk may be full
        let _ = fs::remove_file(&path);
    }
    written
}

/// Only a whole backup gets its name, and only then the oldest ones go.
fn finish(dir: &Path, created_at: u64, plays: u64) -> std::io::Result<()> {
    let temp = unfinished(dir);
    OpenOptions::new().write(true).open(&temp)?.sync_all()?;
    fs::rename(&temp, dir.join(format!("glint-backup-{created_at}-{plays}.json")))?;
    for old in list(dir)?.iter().skip(KEPT) {
        fs::remove_file(dir.join(&old.name))?;
    }
    Ok(())
}

fn read(path: &Path, from: u64) -> std::io::Result<Part> {
    let mut file = File::open(path)?;
    file.seek(SeekFrom::Start(from))?;
    let mut bytes = Vec::new();
    file.take(PART).read_to_end(&mut bytes)?;
    // A letter can be cut in half at the end
    let whole = match std::str::from_utf8(&bytes) {
        Err(e) if e.error_len().is_none() && bytes.len() as u64 == PART => e.valid_up_to(),
        Err(e) => return Err(std::io::Error::new(ErrorKind::InvalidData, e)),
        Ok(_) => bytes.len(),
    };
    let next = (bytes.len() as u64 == PART).then_some(from + whole as u64);
    bytes.truncate(whole);
    Ok(Part { text: String::from_utf8_lossy(&bytes).into_owned(), next })
}

#[tauri::command(async)]
pub fn list_backups(app: AppHandle) -> Result<Vec<Saved>, String> {
    list(&dir(&app)?).map_err(|e| e.to_string())
}

/// Adds to a new backup, which doesn't count before `finish_backup`.
#[tauri::command(async)]
pub fn write_backup(app: AppHandle, part: String, first: bool) -> Result<(), String> {
    write(&dir(&app)?, &part, first).map_err(|e| e.to_string())
}

#[tauri::command(async)]
pub fn finish_backup(app: AppHandle, created_at: u64, plays: u64) -> Result<(), String> {
    finish(&dir(&app)?, created_at, plays).map_err(|e| e.to_string())
}

#[tauri::command(async)]
pub fn read_backup(app: AppHandle, name: String, from: u64) -> Result<Part, String> {
    let known = read_name(&name).filter(|s| format!("glint-backup-{}-{}.json", s.created_at, s.plays) == name);
    known.ok_or("That isn't one of Glint's backups.")?;
    read(&dir(&app)?.join(name), from).map_err(|e| e.to_string())
}

/// For when the person clears their listening history, which is in these too.
#[tauri::command(async)]
pub fn delete_backups(app: AppHandle) -> Result<(), String> {
    let dir = dir(&app)?;
    for saved in list(&dir).map_err(|e| e.to_string())? {
        fs::remove_file(dir.join(saved.name)).map_err(|e| e.to_string())?;
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    fn test_dir(name: &str) -> PathBuf {
        let dir = std::env::temp_dir().join(format!("glint-backups-{name}-test-{}", std::process::id()));
        let _ = fs::remove_dir_all(&dir);
        dir
    }

    #[test]
    fn keeps_the_last_three_and_only_whole_ones() {
        let dir = test_dir("keep");
        assert_eq!(list(&dir).unwrap(), []);
        for n in 1..=4 {
            write(&dir, "{\"a\":", true).unwrap();
            write(&dir, "1}", false).unwrap();
            // Until it's whole, nothing else changes
            assert_eq!(list(&dir).unwrap().len(), (n as usize - 1).min(KEPT));
            finish(&dir, n * 1000, n).unwrap();
        }
        fs::write(dir.join("notes.txt"), "mine").unwrap();
        let saved = list(&dir).unwrap();
        assert_eq!(saved.iter().map(|s| (s.created_at, s.plays)).collect::<Vec<_>>(), [(4000, 4), (3000, 3), (2000, 2)]);
        assert_eq!(fs::read(dir.join(&saved[0].name)).unwrap(), b"{\"a\":1}");
        // One that was cut off starts over
        write(&dir, "{\"half", true).unwrap();
        write(&dir, "{}", true).unwrap();
        finish(&dir, 5000, 0).unwrap();
        assert_eq!(fs::read(dir.join("glint-backup-5000-0.json")).unwrap(), b"{}");
        assert!(finish(&dir, 6000, 0).is_err());
        assert_eq!(list(&dir).unwrap().len(), KEPT);
        assert!(dir.join("notes.txt").exists());
        fs::remove_dir_all(&dir).unwrap();
    }

    #[test]
    fn reads_long_ones_in_parts_without_cutting_letters() {
        let dir = test_dir("read");
        // Two bytes each, after a single one, so a part ends in the middle of a letter
        let long = format!("x{}", "é".repeat(PART as usize));
        write(&dir, &long, true).unwrap();
        let (mut text, mut from) = (String::new(), Some(0));
        while let Some(at) = from {
            let part = read(&unfinished(&dir), at).unwrap();
            text += &part.text;
            from = part.next;
        }
        assert!(text == long);
        fs::write(unfinished(&dir), b"a\xff").unwrap();
        assert!(read(&unfinished(&dir), 0).is_err());
        fs::remove_dir_all(&dir).unwrap();
    }

    #[test]
    fn other_files_are_not_backups() {
        for name in ["glint-backup-1.json", "glint-backup-a-1.json", "../glint-backup-1-1.json", "glint-backup-1-1.json.tmp", "library.json"] {
            assert_eq!(read_name(name), None);
        }
    }
}
