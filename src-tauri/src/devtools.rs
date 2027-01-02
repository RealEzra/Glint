//! Tools for finding bugs in Glint itself. Development builds always have them. In a release they're off until someone
//! puts a `devtools.json` in Glint's data folder:
//!
//! ```json
//! { "enableDevToolsIKnowWhatImDoing": true }
//! ```
//!
//! They can also give Glint a second set of data to try things with. It lives in its own folder inside the real one, and
//! every file Glint keeps goes through `data_dir`, so nothing that's done with test data reaches the real files.

use serde::{Deserialize, Serialize};
use serde_json::{Map, Value};
use std::path::{Path, PathBuf};
use std::sync::OnceLock;
use tauri::{AppHandle, Manager};

const SETTINGS: &str = "devtools.json";
const TEST_FOLDER: &str = "test-data";
/// Filled first and then renamed, so a copy that stopped halfway isn't taken for a whole one.
const NEW_FOLDER: &str = "test-data.new";
/// Held by the Glint that uses the test data, for as long as it runs.
const LOCK: &str = "devtools.lock";
const ENABLED: &str = "enableDevToolsIKnowWhatImDoing";
/// A development build and an installed Glint share the file, and each remembers its own choice.
const DATA: &str = if cfg!(debug_assertions) { "dataInDevelopment" } else { "data" };
/// Asks for the test data to begin again at the next start.
const RESET: &str = "reset";
/// The last time it did. Each page compares the number with its own, and begins again too when it's another one.
const BEGAN: &str = "began";

/// What a copy of the real data has. Everything else stays behind: passwords, paired devices, lights, and the folders
/// that Glint writes to for other programs.
const COPIED: [&str; 4] = ["library.json", "playlists.json", "queue.json", "window-color.txt"];
/// On Android, the player keeps its queue somewhere else.
const COPIED_ANDROID: [&str; 2] = ["last-queue.json", "last-queue-place.json"];

/// How test data begins again. The page does the same with what the browser keeps for it, in public/dev-data.js.
#[derive(Clone, Copy, Debug, PartialEq)]
enum Start {
    Copy,
    Empty,
}

#[derive(Clone, Debug, Default, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DevState {
    enabled: bool,
    test_data: bool,
    /// Made by `tauri dev` or a debug build.
    development: bool,
    /// How the test data began, which the pages do too with what the browser keeps.
    reset: Option<Reset>,
}

#[derive(Clone, Debug, PartialEq, Deserialize, Serialize)]
pub struct Reset {
    from: String,
    id: u64,
}

static STATE: OnceLock<DevState> = OnceLock::new();

fn read(folder: &Path) -> Map<String, Value> {
    std::fs::read(folder.join(SETTINGS))
        .ok()
        // Some editors on Windows put a mark at the start
        .and_then(|bytes| serde_json::from_slice(bytes.strip_prefix(b"\xef\xbb\xbf").unwrap_or(&bytes)).ok())
        .unwrap_or_default()
}

fn write(folder: &Path, settings: &Map<String, Value>) -> Result<(), String> {
    std::fs::create_dir_all(folder).map_err(|e| e.to_string())?;
    let text = serde_json::to_string_pretty(settings).map_err(|e| e.to_string())?;
    let temp = folder.join("devtools.json.tmp");
    std::fs::write(&temp, text).and_then(|()| std::fs::rename(&temp, folder.join(SETTINGS))).map_err(|e| e.to_string())
}

/// What the file asks for. Without the switch, a release ignores the rest of it.
fn decide(settings: &Map<String, Value>, development: bool, data_key: &str) -> DevState {
    let enabled = development || settings.get(ENABLED) == Some(&Value::Bool(true));
    let choice = settings.get(data_key).and_then(Value::as_str);
    let test_data = enabled && if development { choice != Some("mine") } else { choice == Some("test") };
    DevState { enabled, test_data, development, reset: None }
}

static HELD: OnceLock<std::fs::File> = OnceLock::new();

/// False while another Glint uses the test data. Opening Glint twice only shows the first one, but the second gets this
/// far before it notices. With `wait`, one that is just closing for a restart gets a moment.
fn only_one(folder: &Path, wait: bool) -> bool {
    let Ok(file) = std::fs::create_dir_all(folder).and_then(|()| std::fs::File::create(folder.join(LOCK))) else { return true };
    for turn in 0..if wait { 30 } else { 1 } {
        if turn > 0 {
            std::thread::sleep(std::time::Duration::from_millis(100));
        }
        match file.try_lock() {
            Ok(()) => {
                let _ = HELD.set(file);
                return true;
            }
            Err(std::fs::TryLockError::WouldBlock) => {}
            // Some disks can't lock
            Err(std::fs::TryLockError::Error(_)) => return true,
        }
    }
    false
}

/// Reads the file, and begins the test data again when that was asked for. Runs before Glint opens anything.
fn load(folder: &Path, development: bool, only_one: impl FnOnce(bool) -> bool) -> DevState {
    let mut settings = read(folder);
    let mut state = decide(&settings, development, DATA);
    if !state.test_data {
        return state;
    }
    let began = |settings: &Map<String, Value>| settings.get(BEGAN).and_then(|b| serde_json::from_value::<Reset>(b.clone()).ok());
    state.reset = began(&settings);
    let asked = settings.get(RESET).and_then(Value::as_str).map(str::to_string);
    let first = !folder.join(TEST_FOLDER).exists();
    let again = first || asked.is_some();
    if !only_one(again) || !again {
        return state;
    }
    // The first test data is a copy, so Glint looks the same as before
    let from = asked.unwrap_or_else(|| "copy".into());
    let start = if from == "copy" { Start::Copy } else { Start::Empty };
    if let Err(problem) = begin_again(folder, start) {
        eprintln!("Dev tools: couldn't prepare the test data: {problem}");
        // It's asked for again at the next start
        if first {
            // There's nowhere safe to write
            state.test_data = folder.join(TEST_FOLDER).exists();
        }
        return state;
    }
    settings.remove(RESET);
    if first {
        // DevTools.kt says the same when it's asked before this is written
        state.reset = Some(Reset { from, id: 1 });
        settings.insert(BEGAN.into(), serde_json::json!(state.reset));
    }
    if let Err(problem) = write(folder, &settings) {
        eprintln!("Dev tools: couldn't save the settings: {problem}");
    }
    state
}

/// Only ever removes the test folder, and only reads from the real one.
fn begin_again(folder: &Path, start: Start) -> std::io::Result<()> {
    let (test, new) = (folder.join(TEST_FOLDER), folder.join(NEW_FOLDER));
    for old in [&test, &new] {
        // A link could lead to the real data
        if old.symlink_metadata().is_ok_and(|m| m.file_type().is_symlink()) {
            return Err(std::io::Error::other("the test-data folder is a link"));
        }
    }
    if new.exists() {
        std::fs::remove_dir_all(&new)?;
    }
    std::fs::create_dir_all(&new)?;
    if start == Start::Copy {
        copy_into(folder, &new)?;
    }
    if test.exists() {
        std::fs::remove_dir_all(&test)?;
    }
    std::fs::rename(&new, &test)
}

fn copy_into(folder: &Path, test: &Path) -> std::io::Result<()> {
    let android = folder.join("files");
    let files = COPIED.iter().map(|name| (folder.join(name), name)).chain(COPIED_ANDROID.iter().map(|name| (android.join(name), name)));
    for (from, name) in files {
        if from.is_file() {
            std::fs::copy(from, test.join(name))?;
        }
    }
    Ok(())
}

fn now() -> u64 {
    std::time::UNIX_EPOCH.elapsed().map_or(0, |d| d.as_millis() as u64)
}

/// The page has to know before its first script, so this runs before the app is there.
#[cfg(desktop)]
pub fn prepare(identifier: &str) -> DevState {
    // Where Tauri puts it too
    let folder = dirs::data_dir().map(|dir| dir.join(identifier));
    STATE.get_or_init(|| folder.map_or_else(DevState::default, |folder| load(&folder, cfg!(debug_assertions), |wait| only_one(&folder, wait)))).clone()
}

/// Tells every window of Glint, before its own scripts run.
#[cfg(desktop)]
pub fn plugin<R: tauri::Runtime>(state: &DevState) -> tauri::plugin::TauriPlugin<R> {
    let script = if state.enabled {
        format!("window.__GLINT_DEV__ = {};", serde_json::to_string(state).unwrap_or_else(|_| "null".into()))
    } else {
        String::new()
    };
    tauri::plugin::Builder::new("glint-dev").js_init_script(script).build()
}

fn state(app: &AppHandle) -> &'static DevState {
    STATE.get_or_init(|| app.path().app_data_dir().map_or_else(|_| DevState::default(), |folder| load(&folder, cfg!(debug_assertions), |wait| only_one(&folder, wait))))
}

fn inside(folder: PathBuf, state: &DevState) -> PathBuf {
    if state.test_data { folder.join(TEST_FOLDER) } else { folder }
}

/// Where Glint keeps its files. With test data on, that's a folder of its own.
pub fn data_dir(app: &AppHandle) -> tauri::Result<PathBuf> {
    Ok(inside(app.path().app_data_dir()?, state(app)))
}

/// The same for what shouldn't follow someone to another computer.
#[cfg(desktop)]
pub fn local_data_dir(app: &AppHandle) -> tauri::Result<PathBuf> {
    Ok(inside(app.path().app_local_data_dir()?, state(app)))
}

fn change(app: &AppHandle, edit: impl FnOnce(&mut Map<String, Value>)) -> Result<(), String> {
    let folder = app.path().app_data_dir().map_err(|e| e.to_string())?;
    let mut settings = read(&folder);
    edit(&mut settings);
    write(&folder, &settings)
}

/// For the page that asks, and for what it shows about this Glint.
#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Info {
    #[serde(flatten)]
    state: DevState,
    version: String,
    system: String,
    web_view: String,
    settings_file: String,
    data_folder: String,
    /// What Glint's own files take up, without the other set of data.
    data_bytes: u64,
}

fn size(folder: &Path, leave_out: Option<&str>) -> u64 {
    let Ok(entries) = std::fs::read_dir(folder) else { return 0 };
    entries
        .flatten()
        .filter(|e| leave_out.is_none_or(|name| e.file_name() != name))
        .map(|e| match e.file_type() {
            Ok(kind) if kind.is_dir() => size(&e.path(), None),
            Ok(kind) if kind.is_file() => e.metadata().map_or(0, |m| m.len()),
            _ => 0,
        })
        .sum()
}

#[tauri::command(async)]
pub fn get_dev_info(app: AppHandle) -> Result<Info, String> {
    let state = state(&app);
    if !state.enabled {
        return Err("Dev tools are off.".into());
    }
    let folder = data_dir(&app).map_err(|e| e.to_string())?;
    Ok(Info {
        state: state.clone(),
        version: app.package_info().version.to_string(),
        system: format!("{} {}", std::env::consts::OS, std::env::consts::ARCH),
        web_view: tauri::webview_version().unwrap_or_else(|_| "unknown".into()),
        settings_file: app.path().app_data_dir().map_err(|e| e.to_string())?.join(SETTINGS).display().to_string(),
        data_bytes: size(&folder, Some(TEST_FOLDER)),
        data_folder: folder.display().to_string(),
    })
}

/// Takes effect at the next start. `reset` begins the test data again from "copy", "empty" or "library".
#[tauri::command(async)]
pub fn choose_dev_data(app: AppHandle, test: bool, reset: Option<String>) -> Result<(), String> {
    if !state(&app).enabled {
        return Err("Dev tools are off.".into());
    }
    if reset.as_deref().is_some_and(|from| !["copy", "empty", "library"].contains(&from)) {
        return Err("Test data can't begin from that.".into());
    }
    change(&app, |settings| {
        settings.insert(DATA.into(), if test { "test" } else { "mine" }.into());
        match reset {
            Some(from) if test => {
                settings.insert(BEGAN.into(), serde_json::json!(Reset { from: from.clone(), id: now() }));
                settings.insert(RESET.into(), from.into());
            }
            _ => drop(settings.remove(RESET)),
        }
    })
}

/// Turns the tools on or off for the next start. Only phones can turn them on from a page, since there people can't
/// reach the file. Going off also goes back to the real data.
#[tauri::command(async)]
pub fn set_dev_tools(app: AppHandle, enabled: bool) -> Result<(), String> {
    if enabled && cfg!(desktop) && !state(&app).enabled {
        return Err("Dev tools are turned on in devtools.json.".into());
    }
    change(&app, |settings| {
        settings.insert(ENABLED.into(), enabled.into());
        if !enabled {
            settings.remove(DATA);
            settings.remove(RESET);
        }
    })
}

/// Shows the tools in a window of their own, next to Glint.
#[cfg(desktop)]
#[tauri::command]
pub async fn open_dev_window(app: AppHandle) -> Result<(), String> {
    use tauri::{WebviewUrl, WebviewWindowBuilder};
    if !state(&app).enabled {
        return Err("Dev tools are off.".into());
    }
    if let Some(window) = app.get_webview_window("devtools") {
        let _ = window.unminimize();
        return window.set_focus().map_err(|e| e.to_string());
    }
    WebviewWindowBuilder::new(&app, "devtools", WebviewUrl::App("index.html?mode=devtools".into()))
        .title("Glint dev tools")
        .inner_size(720.0, 760.0)
        .min_inner_size(360.0, 320.0)
        .background_color(tauri::window::Color(8, 9, 12, 255))
        .build()
        .map(drop)
        .map_err(|e| e.to_string())
}

// ---- Messages from Rust and from overlays ----

/// For the local server. Overlays in OBS and browsers on this computer are pages of their own, so they can't tell Glint's
/// window what went wrong in them.
#[cfg(desktop)]
pub fn listens_to_pages() -> bool {
    APP.get().is_some()
}

/// Passes on warnings and errors of the page it's put in.
#[cfg(desktop)]
const PAGE_LOG: &str = r#"<script>(function () {
  var left = 50;
  function tell(level, parts) {
    if (left-- <= 0) return;
    try {
      var text = parts.map(function (p) { return p && p.message ? p.message + (p.stack ? "\n" + p.stack : "") : typeof p === "object" ? "(data)" : String(p); }).join(" ").slice(0, 2000);
      fetch("/api/dev-log", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ level: level, page: location.pathname + location.search.replace(/([?&](?!mode=)[^=&]+=)[^&]*/g, "$1…"), message: text }) }).catch(function () {});
    } catch (e) {}
  }
  ["warn", "error"].forEach(function (level) {
    var usual = console[level];
    console[level] = function () { usual.apply(console, arguments); tell(level, [].slice.call(arguments)); };
  });
  addEventListener("error", function (e) { tell("error", [e.error || e.message || "Something couldn't load"]); });
  addEventListener("unhandledrejection", function (e) { tell("error", ["Not handled:", e.reason]); });
  setInterval(function () { left = Math.min(50, left + 10); }, 10000);
})();</script>"#;

#[cfg(desktop)]
pub fn with_page_log(page: &str) -> String {
    page.replacen("<head>", &format!("<head>{PAGE_LOG}"), 1)
}

/// What such a page sent. False when it isn't a message.
#[cfg(desktop)]
pub fn hear_page(body: &[u8]) -> bool {
    #[derive(Deserialize)]
    struct Said {
        level: String,
        page: String,
        message: String,
    }
    let Ok(said) = serde_json::from_slice::<Said>(body) else { return false };
    let short = |text: &str, most: usize| text.chars().take(most).collect::<String>();
    tell(if said.level == "error" { "error" } else { "warn" }, &short(&said.page, 200), &short(&said.message, 4000));
    true
}

static APP: OnceLock<AppHandle> = OnceLock::new();

/// From now on the page hears what Rust has to say.
pub fn start(app: &AppHandle) {
    if state(app).enabled {
        let _ = APP.set(app.clone());
    }
}

/// Unlike the problem log, this isn't cleaned, and nothing of it is written down. The page hides passwords and keys.
#[cfg_attr(not(desktop), allow(dead_code))]
pub fn tell(level: &str, what: &str, message: &str) {
    use tauri::Emitter;
    if let Some(app) = APP.get() {
        let _ = app.emit("dev-log", serde_json::json!({ "level": level, "what": what, "message": message }));
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    fn settings(value: Value) -> Map<String, Value> {
        value.as_object().cloned().unwrap()
    }

    fn load(folder: &Path, development: bool) -> DevState {
        super::load(folder, development, |_| true)
    }

    struct Folder(PathBuf);
    impl Folder {
        fn new(name: &str) -> Self {
            let path = std::env::temp_dir().join(format!("glint-dev-{name}-{}", std::process::id()));
            let _ = std::fs::remove_dir_all(&path);
            std::fs::create_dir_all(&path).unwrap();
            Self(path)
        }
        fn put(&self, name: &str, text: &str) {
            let path = self.0.join(name);
            std::fs::create_dir_all(path.parent().unwrap()).unwrap();
            std::fs::write(path, text).unwrap();
        }
        fn get(&self, name: &str) -> Option<String> {
            std::fs::read_to_string(self.0.join(name)).ok()
        }
    }
    impl Drop for Folder {
        fn drop(&mut self) {
            let _ = std::fs::remove_dir_all(&self.0);
        }
    }

    #[test]
    fn a_release_needs_the_switch() {
        let off = DevState::default();
        assert_eq!(decide(&settings(json!({})), false, "data"), off);
        // Only `true` counts, and the rest of the file does nothing without it
        for value in [json!(false), json!("true"), json!(1), json!(null)] {
            assert_eq!(decide(&settings(json!({ ENABLED: value, "data": "test" })), false, "data"), off);
        }
        let on = decide(&settings(json!({ ENABLED: true })), false, "data");
        assert!(on.enabled && !on.test_data);
        assert!(decide(&settings(json!({ ENABLED: true, "data": "test" })), false, "data").test_data);
    }

    #[test]
    fn development_starts_with_test_data() {
        let first = decide(&settings(json!({})), true, "dataInDevelopment");
        assert!(first.enabled && first.test_data && first.development);
        assert!(!decide(&settings(json!({ "dataInDevelopment": "mine" })), true, "dataInDevelopment").test_data);
        // What the installed Glint uses doesn't matter here
        assert!(decide(&settings(json!({ "data": "mine" })), true, "dataInDevelopment").test_data);
    }

    #[cfg(desktop)]
    #[test]
    fn pages_tell_what_went_wrong_only_in_their_own_words() {
        let page = with_page_log("<html><head><title>x</title></head></html>");
        assert!(page.starts_with("<html><head><script>") && page.ends_with("<title>x</title></head></html>"));
        assert_eq!(page.matches("</script>").count(), 1);
        assert!(hear_page(br#"{"level":"error","page":"/obs","message":"no"}"#));
        for wrong in [&b""[..], b"{}", b"[1]", b"\xff", br#"{"level":1,"page":"/","message":""}"#] {
            assert!(!hear_page(wrong));
        }
        // Nobody asked for it here, so pages stay as they are
        assert!(!listens_to_pages());
    }

    #[test]
    fn a_damaged_file_turns_nothing_on() {
        let folder = Folder::new("damaged");
        for text in ["", "{", "[]", "true", "{\"enableDevToolsIKnowWhatImDoing\": tru"] {
            folder.put(SETTINGS, text);
            assert_eq!(load(&folder.0, false), DevState::default());
        }
        folder.put(SETTINGS, "\u{feff}{ \"enableDevToolsIKnowWhatImDoing\": true }");
        assert!(load(&folder.0, false).enabled);
    }

    #[test]
    fn test_data_never_touches_the_real_files() {
        let folder = Folder::new("apart");
        let real = [("library.json", "songs"), ("playlists.json", "lists"), ("music-server.json", "password"), ("paired-devices.json", "keys"), ("lights.json", "lamp"), ("backups/glint-backup-1-2.json", "old"), ("files/last-queue.json", "queue")];
        for (name, text) in real {
            folder.put(name, text);
        }
        let state = load(&folder.0, true);
        assert_eq!(state.reset, Some(Reset { from: "copy".into(), id: 1 }));
        let test = inside(folder.0.clone(), &state);
        assert_eq!(test, folder.0.join("test-data"));
        assert_eq!(folder.get("test-data/library.json").as_deref(), Some("songs"));
        assert_eq!(folder.get("test-data/last-queue.json").as_deref(), Some("queue"));
        for private in ["music-server.json", "paired-devices.json", "lights.json", "backups/glint-backup-1-2.json"] {
            assert_eq!(folder.get(&format!("test-data/{private}")), None, "{private}");
        }

        // Changed, then begun again from nothing
        folder.put("test-data/library.json", "changed");
        assert_eq!(load(&folder.0, true), state);
        assert_eq!(folder.get("test-data/library.json").as_deref(), Some("changed"));
        folder.put(SETTINGS, r#"{ "reset": "library", "began": { "from": "library", "id": 9 }, "mine too": 1 }"#);
        assert_eq!(load(&folder.0, true).reset, Some(Reset { from: "library".into(), id: 9 }));
        assert_eq!(folder.get("test-data/library.json"), None);
        // Asked for once, and the rest of the file stays
        folder.put("test-data/library.json", "new");
        load(&folder.0, true);
        assert_eq!(folder.get("test-data/library.json").as_deref(), Some("new"));
        assert!(read(&folder.0).contains_key("mine too"));

        for (name, text) in real {
            assert_eq!(folder.get(name).as_deref(), Some(text), "{name}");
        }
    }

    #[test]
    fn a_reset_waits_until_test_data_is_on() {
        let folder = Folder::new("waits");
        folder.put("test-data/library.json", "mine");
        folder.put(SETTINGS, r#"{ "dataInDevelopment": "mine", "reset": "empty" }"#);
        assert!(!load(&folder.0, true).test_data);
        assert!(folder.get("test-data/library.json").is_some());
    }

    #[test]
    fn a_second_glint_leaves_the_test_data_of_the_first_alone() {
        let folder = Folder::new("second");
        folder.put("library.json", "songs");
        load(&folder.0, true);
        // The first one runs, and asked for a reset at the next start
        let first = std::fs::File::create(folder.0.join(LOCK)).unwrap();
        first.try_lock().unwrap();
        folder.put("test-data/library.json", "in use");
        folder.put(SETTINGS, r#"{ "reset": "empty", "began": { "from": "empty", "id": 9 } }"#);
        let second = super::load(&folder.0, true, |_| only_one(&folder.0, false));
        assert!(second.test_data);
        assert_eq!(folder.get("test-data/library.json").as_deref(), Some("in use"));
        assert!(read(&folder.0).contains_key(RESET));
        // A restart waits until the old one is gone
        let old = std::thread::spawn(move || {
            std::thread::sleep(std::time::Duration::from_millis(400));
            drop(first);
        });
        super::load(&folder.0, true, |wait| only_one(&folder.0, wait));
        old.join().unwrap();
        assert_eq!(folder.get("test-data/library.json"), None);
        assert!(!read(&folder.0).contains_key(RESET));
    }

    #[test]
    fn a_copy_that_stopped_halfway_is_made_again() {
        let folder = Folder::new("halfway");
        folder.put("library.json", "songs");
        folder.put("test-data.new/library.json", "so");
        folder.put("test-data.new/rest.json", "old");
        load(&folder.0, true);
        assert_eq!(folder.get("test-data/library.json").as_deref(), Some("songs"));
        assert_eq!(folder.get("test-data/rest.json"), None);
        assert!(!folder.0.join(NEW_FOLDER).exists());
        // And when it can't be made, what's there stays
        folder.put("test-data/library.json", "mine");
        folder.put(NEW_FOLDER, "a file in the way");
        assert!(begin_again(&folder.0, Start::Copy).is_err());
        assert_eq!(folder.get("test-data/library.json").as_deref(), Some("mine"));
    }

    #[cfg(unix)]
    #[test]
    fn a_link_to_the_real_data_is_left_alone() {
        let folder = Folder::new("link");
        folder.put("library.json", "songs");
        std::os::unix::fs::symlink(&folder.0, folder.0.join(TEST_FOLDER)).unwrap();
        assert!(begin_again(&folder.0, Start::Empty).is_err());
        assert_eq!(folder.get("library.json").as_deref(), Some("songs"));
    }

    /// Everything that Glint keeps has to ask `data_dir`, or it would use the real files with test data on.
    #[test]
    fn nobody_else_asks_for_the_real_folder() {
        fn look(folder: &Path, found: &mut Vec<String>) {
            for entry in std::fs::read_dir(folder).unwrap().flatten() {
                let path = entry.path();
                if path.is_dir() {
                    look(&path, found);
                } else if path.extension().is_some_and(|e| e == "rs") && !path.ends_with("devtools.rs") {
                    let text = std::fs::read_to_string(&path).unwrap();
                    if text.contains("app_data_dir(") || text.contains("app_local_data_dir(") || text.contains("app_config_dir(") {
                        found.push(path.display().to_string());
                    }
                }
            }
        }
        let mut found = Vec::new();
        look(&Path::new(env!("CARGO_MANIFEST_DIR")).join("src"), &mut found);
        assert!(found.is_empty(), "{found:?}");
    }
}
