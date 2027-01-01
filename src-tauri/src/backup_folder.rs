//! Copies of the weekly backups in a folder the person picked, such as a synced one or another disk.
//! Only the dialog here sets the folder. The files in it are the person's: Glint makes no folders there, and removes
//! nothing but its own older copies, which it knows by their exact names.

use crate::{backups, storage};
use ring::rand;
use serde::{Deserialize, Serialize};
use std::fs::{self, File, OpenOptions};
use std::io::{self, ErrorKind};
use std::path::{Path, PathBuf};
use std::sync::{Mutex, MutexGuard, PoisonError};
use std::time::Duration;
use tauri::{AppHandle, State, WebviewWindow};

const KEPT: usize = 3;
/// Weekly ones are further apart than this. One that's made in between is there because the history was cleared, and
/// it shouldn't push out a copy right away.
const SOON_MS: u64 = 6 * 86_400_000;
const GONE: &str = "Glint can't find this folder right now.";

#[derive(Clone, Debug, Default, PartialEq, Serialize, Deserialize)]
#[serde(default)]
struct Settings {
    /// Empty until one is picked.
    folder: PathBuf,
    /// Part of every file name, so two computers can use the same synced folder without removing each other's copies.
    mark: String,
    /// When the backup that was copied last was made.
    copied: Option<u64>,
    problem: Option<String>,
}

/// What the settings page shows.
#[derive(Debug, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct View {
    folder: Option<String>,
    copied_at: Option<u64>,
    problem: Option<String>,
}

#[derive(Default)]
struct Inner {
    settings: Settings,
    loaded: bool,
}

pub struct BackupFolder {
    path: PathBuf,
    inner: Mutex<Inner>,
    /// Held while a copy is made. A slow disk shouldn't keep the settings page waiting, so `inner` isn't.
    copying: Mutex<()>,
}

fn is_mark(mark: &str) -> bool {
    mark.len() == 8 && mark.bytes().all(|b| matches!(b, b'0'..=b'9' | b'a'..=b'f'))
}

fn new_mark() -> Result<String, String> {
    let random = rand::generate::<[u8; 4]>(&rand::SystemRandom::new()).map_err(|_| "This computer couldn't make a name for the copies.")?;
    Ok(format!("{:08x}", u32::from_be_bytes(random.expose())))
}

/// The time in UTC, like 2026-12-31-183005, so the names are in order.
fn stamp(ms: u64) -> String {
    let (days, seconds) = (ms / 86_400_000, ms / 1000 % 86_400);
    // Howard Hinnant's civil_from_days. Years begin in March, so the leap day comes last.
    let days = days + 719_468;
    let (era, day) = (days / 146_097, days % 146_097);
    let year = (day - day / 1460 + day / 36_524 - day / 146_096) / 365;
    let day = day - (365 * year + year / 4 - year / 100);
    let month = (5 * day + 2) / 153;
    let date = day - (153 * month + 2) / 5 + 1;
    let (year, month) = (year + era * 400 + u64::from(month >= 10), if month < 10 { month + 3 } else { month - 9 });
    format!("{year:04}-{month:02}-{date:02}-{:02}{:02}{:02}", seconds / 3600, seconds / 60 % 60, seconds % 60)
}

fn name_for(mark: &str, created_at: u64) -> String {
    format!("glint-backup-{}-{mark}.json", stamp(created_at))
}

/// Whether Glint wrote a file with this name, on this computer.
fn is_ours(mark: &str, name: &str) -> bool {
    let stamp = name.strip_prefix("glint-backup-").and_then(|n| n.strip_suffix(".json")).and_then(|n| n.strip_suffix(mark)).and_then(|n| n.strip_suffix('-'));
    is_mark(mark)
        && stamp.is_some_and(|s| s.len() == 17 && s.bytes().enumerate().all(|(i, b)| if matches!(i, 4 | 7 | 10) { b == b'-' } else { b.is_ascii_digit() }))
}

/// Shared folders and some disks can't promise that everything is written.
fn sync(file: &File) -> io::Result<()> {
    match file.sync_all() {
        Err(e) if matches!(e.kind(), ErrorKind::Unsupported | ErrorKind::InvalidInput) || cfg!(target_os = "macos") && e.raw_os_error() == Some(45) => Ok(()),
        done => done,
    }
}

/// Only a whole copy gets its name, and only then the oldest ones go.
fn copy(backup: &Path, folder: &Path, mark: &str, created_at: u64) -> io::Result<()> {
    let name = name_for(mark, created_at);
    let temp = folder.join(format!("glint-backup-{mark}.tmp"));
    // It has to be new, so a link with that name can't send the history elsewhere
    let _ = fs::remove_file(&temp);
    let done = File::open(backup).and_then(|mut from| {
        let mut to = OpenOptions::new().write(true).create_new(true).open(&temp)?;
        io::copy(&mut from, &mut to)?;
        sync(&to)?;
        drop(to);
        let mut tries = 0;
        // Programs that sync the folder may be reading the new file already
        while let Err(e) = fs::rename(&temp, folder.join(&name)) {
            if tries == 5 {
                return Err(e);
            }
            tries += 1;
            std::thread::sleep(Duration::from_millis(100));
        }
        Ok(())
    });
    if done.is_err() {
        let _ = fs::remove_file(&temp);
        return done;
    }
    // The new copy is safe, so one that can't be removed now is no problem. It goes the next time.
    let mut older: Vec<String> = fs::read_dir(folder)
        .into_iter()
        .flatten()
        .flatten()
        .filter(|entry| entry.file_type().is_ok_and(|t| t.is_file()))
        .filter_map(|entry| entry.file_name().into_string().ok())
        .filter(|n| *n != name && is_ours(mark, n))
        .collect();
    older.sort_by(|a, b| b.cmp(a));
    for old in older.iter().skip(KEPT - 1) {
        let _ = fs::remove_file(folder.join(old));
    }
    Ok(())
}

fn plain(e: &io::Error) -> String {
    match e.kind() {
        ErrorKind::StorageFull | ErrorKind::QuotaExceeded => "There's no room left in this folder.".into(),
        ErrorKind::PermissionDenied | ErrorKind::ReadOnlyFilesystem => "Glint isn't allowed to save in this folder.".into(),
        _ => format!("Glint couldn't save a copy in this folder: {e}"),
    }
}

/// Never made here, since the drive it was on can be gone.
fn copy_newest(newest: Option<&(u64, PathBuf)>, folder: &Path, mark: &str) -> Result<Option<u64>, String> {
    if !folder.is_dir() {
        return Err(GONE.into());
    }
    let Some((created_at, backup)) = newest else { return Ok(None) };
    copy(backup, folder, mark, *created_at).map_err(|e| if folder.is_dir() { plain(&e) } else { GONE.into() })?;
    Ok(Some(*created_at))
}

fn is_due(copied: Option<u64>, newest: u64) -> bool {
    copied.is_none_or(|copied| newest < copied || newest - copied >= SOON_MS)
}

fn view(settings: Settings) -> View {
    let Settings { folder, copied, problem, .. } = settings;
    if folder.as_os_str().is_empty() {
        return View { folder: None, copied_at: None, problem: None };
    }
    let problem = problem.or_else(|| (!folder.is_dir()).then(|| GONE.into()));
    View { folder: Some(folder.display().to_string()), copied_at: copied, problem }
}

impl BackupFolder {
    pub fn new(path: PathBuf) -> Self {
        Self { path, inner: Mutex::default(), copying: Mutex::default() }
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

    fn settings(&self) -> Result<Settings, String> {
        let inner = self.lock();
        if inner.loaded { Ok(inner.settings.clone()) } else { Err("Glint couldn't read which folder you chose. Try again in a moment.".into()) }
    }

    fn save(&self, inner: &mut Inner, settings: Settings) -> Result<(), String> {
        if settings != inner.settings {
            storage::write_json(&self.path, &settings)?;
            inner.settings = settings;
        }
        Ok(())
    }

    /// Uses the folder once a first copy is in it. `own` is where the usual backups are.
    fn pick(&self, own: &Path, folder: PathBuf) -> Result<View, String> {
        let _one = self.copying.lock().unwrap_or_else(PoisonError::into_inner);
        let mut settings = self.settings()?;
        if let (Ok(own), Ok(folder)) = (own.canonicalize(), folder.canonicalize()) {
            if folder.starts_with(own) {
                return Err("Glint already keeps its backups there. Choose another folder.".into());
            }
        }
        if !is_mark(&settings.mark) {
            settings.mark = new_mark()?;
        }
        let newest = backups::newest(own).map_err(|e| e.to_string())?;
        settings.copied = copy_newest(newest.as_ref(), &folder, &settings.mark)?;
        settings.folder = folder;
        settings.problem = None;
        self.save(&mut self.lock(), settings.clone())?;
        Ok(view(settings))
    }

    /// Copies the newest backup if it isn't there yet. What went wrong is part of the answer.
    fn update(&self, own: &Path) -> Result<View, String> {
        let _one = self.copying.lock().unwrap_or_else(PoisonError::into_inner);
        let mut settings = self.settings()?;
        let folder = settings.folder.clone();
        if folder.as_os_str().is_empty() {
            return Ok(view(settings));
        }
        let newest = backups::newest(own).map_err(|e| e.to_string())?;
        if newest.as_ref().is_some_and(|(at, _)| is_due(settings.copied, *at)) {
            if !is_mark(&settings.mark) {
                settings.mark = new_mark()?;
            }
            match copy_newest(newest.as_ref(), &folder, &settings.mark) {
                Ok(copied) => (settings.copied, settings.problem) = (copied, None),
                Err(problem) => settings.problem = Some(problem),
            }
        } else {
            settings.problem = None;
        }
        let mut inner = self.lock();
        // It can be turned off meanwhile
        if inner.settings.folder == folder {
            self.save(&mut inner, settings)?;
        }
        let now = inner.settings.clone();
        drop(inner);
        Ok(view(now))
    }

    /// The files stay there.
    fn leave(&self) -> Result<View, String> {
        let old = self.settings()?;
        let settings = Settings { mark: old.mark, ..Settings::default() };
        self.save(&mut self.lock(), settings.clone())?;
        Ok(view(settings))
    }
}

fn only_main(window: &WebviewWindow) -> Result<(), String> {
    if window.label() == "main" { Ok(()) } else { Err("Only Glint's main window can do that.".into()) }
}

#[tauri::command(async)]
pub fn get_backup_folder(window: WebviewWindow, folder: State<'_, BackupFolder>) -> Result<View, String> {
    only_main(&window)?;
    folder.settings().map(view)
}

/// Asks for a folder. Nothing when the person closed the window.
#[tauri::command(async)]
pub fn pick_backup_folder(window: WebviewWindow, app: AppHandle, folder: State<'_, BackupFolder>) -> Result<Option<View>, String> {
    use tauri_plugin_dialog::DialogExt;
    only_main(&window)?;
    let Some(picked) = window.dialog().file().set_parent(&window).blocking_pick_folder() else {
        return Ok(None);
    };
    folder.pick(&backups::dir(&app)?, picked.into_path().map_err(|e| e.to_string())?).map(Some)
}

#[tauri::command(async)]
pub fn copy_backup_to_folder(window: WebviewWindow, app: AppHandle, folder: State<'_, BackupFolder>) -> Result<View, String> {
    only_main(&window)?;
    folder.update(&backups::dir(&app)?)
}

#[tauri::command(async)]
pub fn leave_backup_folder(window: WebviewWindow, folder: State<'_, BackupFolder>) -> Result<View, String> {
    only_main(&window)?;
    folder.leave()
}

#[cfg(test)]
mod tests {
    use super::*;

    struct Place(PathBuf);
    impl Place {
        fn new(name: &str) -> Self {
            let dir = std::env::temp_dir().join(format!("glint-backup-folder-{name}-{}", std::process::id()));
            let _ = fs::remove_dir_all(&dir);
            fs::create_dir_all(dir.join("own")).unwrap();
            fs::create_dir_all(dir.join("mine")).unwrap();
            Self(dir)
        }
        fn folder(&self) -> BackupFolder {
            BackupFolder::new(self.0.join("backup-folder.json"))
        }
        fn own(&self) -> PathBuf {
            self.0.join("own")
        }
        fn mine(&self) -> PathBuf {
            self.0.join("mine")
        }
        fn back_up(&self, created_at: u64) {
            fs::write(self.own().join(format!("glint-backup-{created_at}-7.json")), created_at.to_string()).unwrap();
        }
        fn names(&self) -> Vec<String> {
            let mut names: Vec<_> = fs::read_dir(self.mine()).unwrap().map(|e| e.unwrap().file_name().into_string().unwrap()).collect();
            names.sort();
            names
        }
        fn contents(&self, mark: &str) -> Vec<String> {
            self.names().iter().filter(|n| is_ours(mark, n) && self.mine().join(n).is_file()).map(|n| fs::read_to_string(self.mine().join(n)).unwrap()).collect()
        }
    }
    impl Drop for Place {
        fn drop(&mut self) {
            let _ = fs::remove_dir_all(&self.0);
        }
    }

    const WEEK: u64 = 7 * 86_400_000;
    const START: u64 = 1_798_741_805_000;

    #[test]
    fn names_say_when_and_are_exact() {
        assert_eq!(stamp(0), "1970-01-01-000000");
        assert_eq!(stamp(951_782_400_000), "2000-02-29-000000");
        assert_eq!(stamp(1_709_251_199_999), "2024-02-29-235959");
        assert_eq!(stamp(1_709_251_200_000), "2024-03-01-000000");
        assert_eq!(stamp(START), "2026-12-31-183005");
        assert_eq!(name_for("0a1b2c3d", START), "glint-backup-2026-12-31-183005-0a1b2c3d.json");
        assert!(is_ours("0a1b2c3d", &name_for("0a1b2c3d", START)) && is_mark(&new_mark().unwrap()));
        for name in [
            // Saved by hand, from another computer, a sync program's copy, unfinished, the usual kind
            "glint-backup-2026-12-31.json",
            "glint-backup-2026-12-31-183005-ffffffff.json",
            "glint-backup-2026-12-31-183005-0a1b2c3d (1).json",
            "glint-backup-2026-12-31-183005-0a1b2c3d.json.bak",
            "glint-backup-2026-12-31-18300x-0a1b2c3d.json",
            "glint-backup-2026-12-31-1830050-0a1b2c3d.json",
            "glint-backup-2026-12-31-1830050a1b2c3d.json",
            "Glint-backup-2026-12-31-183005-0a1b2c3d.json",
            "my glint-backup-2026-12-31-183005-0a1b2c3d.json",
            "glint-backup-0a1b2c3d.tmp",
            "glint-backup-1798741805000-7.json",
        ] {
            assert!(!is_ours("0a1b2c3d", name), "{name}");
        }
        assert!(!is_ours("", "glint-backup-2026-12-31-183005-.json"));
    }

    #[test]
    fn keeps_three_copies_and_touches_nothing_else() {
        let place = Place::new("three");
        let folder = place.folder();
        // Without a folder there's nothing to do
        place.back_up(START);
        assert_eq!(folder.update(&place.own()).unwrap(), View { folder: None, copied_at: None, problem: None });

        let mut others = vec!["glint-backup-2020-01-01-000000-ffffffff.json".to_string(), "glint-backup-2020-01-01.json".into(), "glint-backup-1-1.json".into(), "holiday.json".into()];
        for name in &others {
            fs::write(place.mine().join(name), "mine").unwrap();
        }
        // The first copy is there right away
        assert_eq!(folder.pick(&place.own(), place.mine()).unwrap().copied_at, Some(START));
        let mark = folder.settings().unwrap().mark;
        assert_eq!(place.contents(&mark), [START.to_string()]);
        // A folder that happens to have such a name
        others.push(name_for(&mark, 0));
        fs::create_dir(place.mine().join(&others[4])).unwrap();

        for week in 1..=5 {
            place.back_up(START + week * WEEK);
            assert_eq!(folder.update(&place.own()).unwrap().copied_at, Some(START + week * WEEK));
            // Once is enough, so a copy that the person deletes stays deleted
            if week == 1 {
                fs::remove_file(place.mine().join(name_for(&mark, START + WEEK))).unwrap();
                folder.update(&place.own()).unwrap();
                assert_eq!(place.contents(&mark), [START.to_string()]);
            }
        }
        fs::remove_dir(place.mine().join(others.pop().unwrap())).unwrap();
        assert_eq!(place.contents(&mark), [3, 4, 5].map(|week| (START + week * WEEK).to_string()));
        assert_eq!(place.names().len(), KEPT + others.len());
        assert!(others.iter().all(|name| fs::read(place.mine().join(name)).unwrap() == b"mine"));
        // Another start of Glint goes on with it
        assert_eq!(place.folder().settings().unwrap(), folder.settings().unwrap());
    }

    #[test]
    fn a_folder_that_is_gone_is_told_and_tried_again() {
        let place = Place::new("gone");
        let folder = place.folder();
        place.back_up(START);
        folder.pick(&place.own(), place.mine()).unwrap();
        fs::rename(place.mine(), place.0.join("away")).unwrap();
        assert_eq!(view(folder.settings().unwrap()).problem.as_deref(), Some(GONE));
        place.back_up(START + WEEK);
        let seen = folder.update(&place.own()).unwrap();
        assert_eq!((seen.copied_at, seen.problem.as_deref()), (Some(START), Some(GONE)));
        // It isn't made again, and the usual backups are all there
        assert!(!place.mine().exists());
        assert_eq!(backups::newest(&place.own()).unwrap().unwrap().0, START + WEEK);
        // Also after Glint started again
        let folder = place.folder();
        assert_eq!(view(folder.settings().unwrap()).problem.as_deref(), Some(GONE));
        fs::rename(place.0.join("away"), place.mine()).unwrap();
        assert_eq!(folder.update(&place.own()).unwrap(), View { folder: Some(place.mine().display().to_string()), copied_at: Some(START + WEEK), problem: None });
        assert_eq!(place.names().len(), 2);
    }

    #[test]
    fn a_failed_copy_leaves_nothing_behind_and_keeps_the_old_ones() {
        let place = Place::new("failed");
        let folder = place.folder();
        place.back_up(START);
        folder.pick(&place.own(), place.mine()).unwrap();
        let mark = folder.settings().unwrap().mark;
        // Something is in the way of the next one
        let taken = place.mine().join(name_for(&mark, START + WEEK));
        fs::create_dir(&taken).unwrap();
        place.back_up(START + WEEK);
        assert!(folder.update(&place.own()).unwrap().problem.is_some());
        assert_eq!(place.names().len(), 2);
        fs::remove_dir(&taken).unwrap();
        assert_eq!(folder.update(&place.own()).unwrap().problem, None);
        assert_eq!(place.contents(&mark), [START, START + WEEK].map(|at| at.to_string()));
        assert_eq!(plain(&ErrorKind::StorageFull.into()), "There's no room left in this folder.");
        assert!(plain(&ErrorKind::PermissionDenied.into()).contains("isn't allowed"));
    }

    #[test]
    fn picking_needs_a_folder_that_works() {
        let place = Place::new("pick");
        let folder = place.folder();
        // Nothing to copy yet
        assert_eq!(folder.pick(&place.own(), place.mine()).unwrap(), View { folder: Some(place.mine().display().to_string()), copied_at: None, problem: None });
        place.back_up(START);
        assert_eq!(folder.update(&place.own()).unwrap().copied_at, Some(START));
        // The one from before stays in use
        assert!(folder.pick(&place.own(), place.own()).unwrap_err().contains("already"));
        assert_eq!(folder.pick(&place.own(), place.0.join("nowhere")), Err(GONE.into()));
        assert_eq!(folder.settings().unwrap().folder, place.mine());
        assert_eq!(fs::read_dir(place.own()).unwrap().count(), 1);
    }

    #[test]
    fn turning_it_off_leaves_the_files_and_clearing_the_history_pushes_none_out() {
        let place = Place::new("off");
        let folder = place.folder();
        place.back_up(START);
        folder.pick(&place.own(), place.mine()).unwrap();
        let mark = folder.settings().unwrap().mark;
        // Clearing the history makes a new one between the weekly ones
        place.back_up(START + WEEK / 2);
        assert_eq!(folder.update(&place.own()).unwrap().copied_at, Some(START));
        place.back_up(START + WEEK / 2 + WEEK);
        folder.update(&place.own()).unwrap();
        assert_eq!(place.names().len(), 2);

        assert_eq!(folder.leave().unwrap().folder, None);
        place.back_up(START + 3 * WEEK);
        folder.update(&place.own()).unwrap();
        assert_eq!(place.names().len(), 2);
        // Its own copies are still known when the folder is used again
        folder.pick(&place.own(), place.mine()).unwrap();
        assert_eq!(place.contents(&mark).len(), 3);
        // After the clock was wrong
        assert!(is_due(Some(START + WEEK), START) && !is_due(Some(START), START) && is_due(None, 0));
    }

    #[cfg(unix)]
    #[test]
    fn follows_no_links_out_of_the_folder() {
        let place = Place::new("links");
        let folder = place.folder();
        place.back_up(START);
        folder.pick(&place.own(), place.mine()).unwrap();
        let mark = folder.settings().unwrap().mark;
        fs::write(place.0.join("else"), "mine").unwrap();
        std::os::unix::fs::symlink(place.0.join("else"), place.mine().join(format!("glint-backup-{mark}.tmp"))).unwrap();
        place.back_up(START + WEEK);
        folder.update(&place.own()).unwrap();
        assert_eq!(fs::read(place.0.join("else")).unwrap(), b"mine");
        assert_eq!(place.contents(&mark).len(), 2);
    }
}
