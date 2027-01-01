//! A small log of what went wrong, so people can send it with a bug report. It only leaves this device when they save
//! and share it themselves. Everything written goes through `clean`, which takes out what could be personal.

use regex::{Captures, Regex};
use serde::Deserialize;
use std::collections::{HashMap, VecDeque};
use std::io::Write;
use std::path::{Path, PathBuf};
use std::sync::{LazyLock, Mutex, MutexGuard, PoisonError, TryLockError};

/// Two files of this size at most: the current one and the one before it.
const MOST_BYTES: u64 = 500_000;
/// The newest part that's shown and saved.
const REPORT_BYTES: usize = 100_000;
const MOST_CHARS: usize = 300;
const MOST_EACH_HOUR: u32 = 200;
const MOST_FRAMES: usize = 8;
/// Songs heard lately, whose names are taken out of messages.
const MOST_NAMES: usize = 300;

// ---- Cleaning ----

macro_rules! pattern {
    ($name:ident, $pattern:expr) => {
        static $name: LazyLock<Regex> = LazyLock::new(|| Regex::new($pattern).expect("a valid pattern"));
    };
}

pattern!(CODE, r"os error -?\d+|\bcode: -?\d+|\b0x[0-9A-Fa-f]{8}\b|\bline \d+ column \d+");
// What browsers say about Glint's own code. These names come from the code, never from data.
pattern!(OWN_CODE, r"^(?:Uncaught )?(?:[A-Z]\w*Error: )?[A-Za-z_$][\w$]*(?:\.[\w$]+){0,4} is not (?:a function|a constructor|iterable|defined)");
pattern!(OPENING, r"(?:^|[\s(\[{=:,])(['‘])");
pattern!(CLOSING, r"['’](?:$|[\s)\]}:;,.!?])");
pattern!(SECRET, r"(?i)\b(api[ _-]?key|token|password|secret|authorization|cookie|bearer|user ?name|user|login)\b\s*[=:].*|\b(?:bearer|basic)\s+\S+");
pattern!(VALUE, r"[\w.\[\]-]+=\S+");
pattern!(ADDRESS, r"(?i)\b(?:[a-z][a-z0-9+.-]*://|(?:data|blob|spotify|file|content|mailto|asset):)\S*");
pattern!(PATH, r"(?:^|[\s(\[=:,;<>|])([A-Za-z]:[\\/]|\\\\|//|~[\\/]|/[^\s/]|%\w+%|\$\w+[\\/])");
pattern!(MIME, r"^(?:audio|image|video|text|application|font)/[\w.+-]+$");
pattern!(FILE, r"(?i)^.*\.(?:mp3|flac|m4a|m4b|aac|ogg|oga|opus|wav|wma|aiff?|ape|wv|mp4|mkv|webm|lrc|ttml|m3u8?|cue|jpe?g|png|webp|gif|bmp|json|txt|csv|log|exe|zip|gz)\b");
pattern!(NUMBERED, r"\b\d{1,3}(?:\.\d{1,3}){3}(?::\d+)?\b");
pattern!(COLONS, r"(^|[\s(\[])(?:[0-9A-Fa-f]{0,4}[:-]){2,}[0-9A-Fa-f]\S*");
pattern!(HOST, r"\b[\w-]+(?:\.[\w-]+)*\.[A-Za-z][\w-]+(?::\d+)?|\b[A-Za-z][\w-]*:\d{2,5}\b");
pattern!(FRAME, r"(?:https?://tauri\.localhost|tauri://localhost|http://localhost:1420)/(?:[\w@.-]+/)*([\w.-]+\.(?:m?js|tsx?))(?:\?[\w=&.-]*)?:(\d+):(\d+)");

/// Takes out everything that could tell what someone listens to, who they are or where their things are. When it can't
/// tell where a name or path ends, the rest of the message goes too, since a lost reason is better than a leaked title.
///
/// A song's name outside quotes can only be found when it's in `names`, so messages in the code shouldn't have any.
fn clean(message: &str, names: Option<&Regex>) -> String {
    // On one line, or a name with a line break in it would lose its quotes
    let line: String = message.chars().take(4000).map(|c| if c.is_control() { ' ' } else { c }).collect();
    let codes: Vec<&str> = CODE.find_iter(&line).map(|m| m.as_str()).collect();
    let mut text = names.map_or_else(|| line.clone(), |names| names.replace_all(&line, "$1(name)").into_owned());
    if let Some(own) = OWN_CODE.find(&text) {
        return shorten(own.as_str());
    }
    if let Some(start) = text.find('{') {
        let end = text.rfind('}').filter(|end| *end > start).map_or(text.len(), |end| end + 1);
        text.replace_range(start..end, "(data)");
    }
    text = without_quoted(text);
    text = SECRET.replace_all(&text, "(secret)").into_owned();
    text = without_addresses(&text);
    if let Some(path) = PATH.captures(&text).and_then(|c| c.get(1)) {
        text.replace_range(path.start().., "(path)");
    }
    text = VALUE.replace_all(&text, "(value)").into_owned();
    // The start of a path without a drive can't be told apart from the words before it
    if text.split_whitespace().any(|word| word.contains(['/', '\\']) && !MIME.is_match(word.trim_matches(|c: char| !c.is_ascii_alphanumeric()))) {
        text = "(path)".into();
    }
    text = FILE.replace(&text, "(file)").into_owned();
    for address in [&*NUMBERED, &HOST] {
        text = address.replace_all(&text, "(address)").into_owned();
    }
    text = COLONS.replace_all(&text, "$1(address)").into_owned();
    text = text.split_whitespace().map(clean_word).collect::<Vec<_>>().join(" ");
    for code in codes {
        if !text.contains(code) {
            text.push_str(&format!(" ({code})"));
        }
    }
    shorten(&text)
}

fn shorten(text: &str) -> String {
    text.chars().take(MOST_CHARS).collect()
}

/// From the first quote to the last one, because names can have quotes in them.
fn without_quoted(mut text: String) -> String {
    let is_quote = |c: char| "\"`“”„«»".contains(c);
    if let Some(start) = text.find(is_quote) {
        let end = text.rfind(is_quote).filter(|end| *end > start);
        let end = end.map_or(text.len(), |end| end + text[end..].chars().next().map_or(0, char::len_utf8));
        text.replace_range(start..end, "(text)");
    }
    // Apostrophes inside words aren't quotes
    if let Some(start) = OPENING.captures(&text).and_then(|c| c.get(1)).map(|m| m.start()) {
        let end = CLOSING.find_iter(&text).filter(|m| m.start() > start).last();
        let end = end.map_or(text.len(), |m| m.start() + text[m.start()..].chars().next().map_or(0, char::len_utf8));
        text.replace_range(start..end, "(text)");
    }
    text
}

fn without_addresses(text: &str) -> String {
    let mut out = String::new();
    let mut rest = text;
    while let Some(found) = ADDRESS.find(rest) {
        let in_brackets = rest[..found.start()].ends_with('(');
        out.push_str(&rest[..found.start()]);
        out.push_str("(address)");
        let word = found.as_str();
        // Addresses that someone typed can have spaces, so what follows may belong to it
        let end = match word.rfind(')') {
            Some(end) if in_brackets => found.start() + end,
            _ if word.ends_with([',', ';', ':']) && !word.contains('?') => found.end() - 1,
            _ => return out,
        };
        rest = &rest[end..];
    }
    out + rest
}

fn clean_word(word: &str) -> &str {
    let bare = word.trim_matches(|c: char| c.is_ascii_punctuation());
    let has = |kind: fn(&char) -> bool| bare.chars().any(|c| kind(&c));
    if word.contains('@') {
        "(name)"
    } else if CODE.is_match(bare) {
        word
    } else if bare.chars().any(|c| !c.is_ascii() && !"…–—’‘“”".contains(c)) {
        // Glint's messages are in English, so this is from somewhere else
        "(text)"
    } else if bare.len() >= 24 || (bare.len() >= 8 && has(char::is_ascii_digit) && has(char::is_ascii_alphabetic)) {
        "(key)"
    } else if bare.len() >= 5 && bare.chars().all(|c| c.is_ascii_digit()) {
        "(number)"
    } else {
        word
    }
}

/// Finds these names as whole words, whatever their case. None when there are none.
fn names_pattern(names: impl Iterator<Item = String>) -> Result<Option<Regex>, regex::Error> {
    let mut names: Vec<String> = names.map(|n| n.trim().to_string()).filter(|n| n.chars().count() >= 2).collect();
    if names.is_empty() {
        return Ok(None);
    }
    names.sort_by_key(|n| std::cmp::Reverse(n.len()));
    names.dedup();
    let names: Vec<_> = names.iter().map(|n| {
        let end = if n.ends_with(|c: char| c.is_alphanumeric()) { r"\b" } else { "" };
        regex::escape(n) + end
    }).collect();
    Regex::new(&format!(r"(?i)(^|\W)(?:{})", names.join("|"))).map(Some)
}

/// Who uses this computer, and what it's called.
static OWN_NAMES: LazyLock<Vec<String>> = LazyLock::new(|| {
    let mut names: Vec<String> = ["USERNAME", "USER", "LOGNAME", "COMPUTERNAME", "HOSTNAME"].iter().filter_map(|key| std::env::var(key).ok()).collect();
    let home = ["USERPROFILE", "HOME"].iter().filter_map(std::env::var_os);
    names.extend(home.filter_map(|home| Some(Path::new(&home).file_name()?.to_string_lossy().into_owned())));
    let parts: Vec<_> = names.iter().flat_map(|n| n.split([' ', '.', '-', '_'])).filter(|p| p.len() >= 3).map(str::to_string).collect();
    names.extend(parts);
    names
});

/// Only where in Glint's own code something happened.
fn frames(stack: &str) -> Vec<String> {
    FRAME.captures_iter(stack).take(MOST_FRAMES).map(|c: Captures| format!("{}:{}:{}", &c[1], &c[2], &c[3])).collect()
}

// ---- The log ----

#[derive(Default)]
struct Log {
    /// None until Glint knows where to write.
    folder: Option<PathBuf>,
    about: String,
    waiting: Vec<String>,
    /// How often each message came since Glint started.
    seen: HashMap<String, u32>,
    songs: VecDeque<String>,
    /// The names of the last message and how to find them, since the next one mostly has the same.
    pattern: Option<(Vec<String>, Option<Regex>)>,
    /// An hour, and how much was written in it.
    hour: (u64, u32),
}

impl Log {
    fn note(&mut self, source: &str, message: &str, frames: &[String], times: u32, names: Vec<String>, now: u64) {
        let names: Vec<_> = names.into_iter().chain(self.songs.iter().cloned()).chain(OWN_NAMES.iter().cloned()).collect();
        if self.pattern.as_ref().is_none_or(|(last, _)| *last != names) {
            self.pattern = names_pattern(names.iter().cloned()).ok().map(|pattern| (names, pattern));
        }
        let message = self.pattern.as_ref().map_or_else(|| "(left out)".into(), |(_, names)| clean(message, names.as_ref()));
        let entry = format!("[{source}] {message}{}", frames.iter().map(|f| format!("\n    {f}")).collect::<String>());
        if self.seen.len() >= 500 && !self.seen.contains_key(&entry) {
            self.seen.clear();
        }
        let before = self.seen.get(&entry).copied().unwrap_or(0);
        let count = before.saturating_add(times.max(1));
        self.seen.insert(entry.clone(), count);
        // Again only after 10, 100, 1000 times and so on
        if before > 0 && before.ilog10() == count.ilog10() {
            return;
        }
        if self.hour.0 != now / 3600 {
            self.hour = (now / 3600, 0);
        }
        self.hour.1 += 1;
        let again = if count > 1 { format!(" ({count} times)") } else { String::new() };
        match self.hour.1 {
            ..=MOST_EACH_HOUR => self.write(format!("{}{again} {entry}\n", date_and_time(now))),
            n if n == MOST_EACH_HOUR + 1 => self.write(format!("{} More was left out for the rest of this hour\n", date_and_time(now))),
            _ => {}
        }
    }

    fn write(&mut self, entry: String) {
        let Some(folder) = &self.folder else {
            if self.waiting.len() < 50 {
                self.waiting.push(entry);
            }
            return;
        };
        // A full or locked disk must not cause another problem
        let _ = append(folder, &entry);
    }

    fn report(&self) -> String {
        let read = |name| self.folder.as_ref().and_then(|f| std::fs::read(f.join(name)).ok()).map(|b| String::from_utf8_lossy(&b).into_owned()).unwrap_or_default();
        let all = read(OLD_FILE) + &read(FILE_NAME);
        let mut from = all.len().saturating_sub(REPORT_BYTES);
        if from > 0 {
            from = all.bytes().enumerate().skip(from).find(|(_, b)| *b == b'\n').map_or(all.len(), |(i, _)| i + 1);
        }
        let mut repeated: Vec<_> = self.seen.iter().filter(|(_, count)| **count > 1).collect();
        repeated.sort_by(|a, b| b.1.cmp(a.1).then(a.0.cmp(b.0)));
        let mut report = format!("Glint problem report\n{}\n", self.about);
        if !repeated.is_empty() {
            report += "\nMore than once since Glint started\n";
            repeated.iter().take(20).for_each(|(entry, count)| report += &format!("{count} times: {}\n", entry.lines().next().unwrap_or_default()));
        }
        report += "\nWhat went wrong, newest last (times are UTC)\n";
        report + if all.is_empty() { "Nothing so far\n" } else { &all[from..] }
    }
}

const FILE_NAME: &str = "problems.log";
const OLD_FILE: &str = "problems.old.log";

fn append(folder: &Path, entry: &str) -> std::io::Result<()> {
    std::fs::create_dir_all(folder)?;
    let path = folder.join(FILE_NAME);
    if std::fs::metadata(&path).is_ok_and(|m| m.len() + entry.len() as u64 > MOST_BYTES) {
        std::fs::rename(&path, folder.join(OLD_FILE))?;
    }
    std::fs::OpenOptions::new().create(true).append(true).open(path)?.write_all(entry.as_bytes())
}

/// Like 2026-12-31 14:03:22, from the seconds since 1970.
fn date_and_time(seconds: u64) -> String {
    // Counted in 400 year cycles from March, so leap days come last
    let days = seconds / 86400 + 719_468;
    let (era, day) = (days / 146_097, days % 146_097);
    let year = (day - day / 1460 + day / 36_524 - day / 146_096) / 365;
    let day = day - (365 * year + year / 4 - year / 100);
    let month = (5 * day + 2) / 153;
    let (d, m) = (day - (153 * month + 2) / 5 + 1, if month < 10 { month + 3 } else { month - 9 });
    let y = year + era * 400 + u64::from(m <= 2);
    let s = seconds % 86400;
    format!("{y}-{m:02}-{d:02} {:02}:{:02}:{:02}", s / 3600, s / 60 % 60, s % 60)
}

fn now() -> u64 {
    std::time::UNIX_EPOCH.elapsed().map_or(0, |d| d.as_secs())
}

static LOG: LazyLock<Mutex<Log>> = LazyLock::new(Mutex::default);

fn log() -> MutexGuard<'static, Log> {
    LOG.lock().unwrap_or_else(PoisonError::into_inner)
}

/// Notes crashes in Rust code from now on. They're written once `start` knows the folder.
pub fn watch_for_crashes() {
    let usual = std::panic::take_hook();
    std::panic::set_hook(Box::new(move |crash| {
        usual(crash);
        let message = crash.payload().downcast_ref::<&str>().copied().or_else(|| crash.payload().downcast_ref::<String>().map(String::as_str));
        // The rest of the path is from the computer that built Glint
        let place = crash.location().map(|l| format!("{}:{}:{}", l.file().rsplit(['/', '\\']).next().unwrap_or_default(), l.line(), l.column()));
        // Never waits, since the crash can be in here
        let mut log = match LOG.try_lock() {
            Ok(log) => log,
            Err(TryLockError::Poisoned(log)) => log.into_inner(),
            Err(TryLockError::WouldBlock) => return,
        };
        log.note("crash", message.unwrap_or("Unknown"), place.as_slice(), 1, Vec::new(), now());
    }));
}

pub fn start(app: &tauri::AppHandle) {
    use tauri::Manager;
    let view = tauri::webview_version().unwrap_or_else(|_| "unknown".into());
    let mut log = log();
    log.about = format!("Glint {}, {} {}, web view {view}", app.package_info().version, std::env::consts::OS, std::env::consts::ARCH);
    log.folder = app.path().app_log_dir().ok();
    for entry in std::mem::take(&mut log.waiting) {
        log.write(entry);
    }
}

/// For problems that nobody has to see right away. `what` is a short name for the part of Glint.
#[cfg(desktop)]
pub fn warn(what: &str, message: impl std::fmt::Display) {
    eprintln!("{what}: {message}");
    crate::devtools::tell("warn", what, &message.to_string());
    log().note(what, &message.to_string(), &[], 1, Vec::new(), now());
}

/// Keeps what's playing out of the log.
pub fn remember_song(names: [&str; 3]) {
    let mut log = log();
    for name in names {
        if !name.is_empty() && !log.songs.iter().any(|n| n == name) {
            log.songs.push_back(name.to_string());
        }
    }
    while log.songs.len() > MOST_NAMES {
        log.songs.pop_front();
    }
}

/// Something that went wrong in a page. It's cleaned here, not there.
#[derive(Deserialize)]
pub struct PageProblem {
    message: String,
    stack: String,
    times: u32,
    /// Songs and lyrics that the page knows about.
    names: Vec<String>,
}

#[tauri::command(async)]
pub fn report_problem(window: tauri::WebviewWindow, problem: PageProblem) {
    let source = format!("{} window", window.label());
    log().note(&source, &problem.message, &frames(&problem.stack), problem.times, problem.names, now());
}

#[tauri::command(async)]
pub fn get_problem_report() -> String {
    log().report()
}

#[cfg(test)]
mod tests {
    use super::*;

    fn cleaned(message: &str) -> String {
        clean(message, None)
    }

    /// Each message, and what must not be in the log.
    fn check(cases: &[(&str, &[&str])]) {
        for (message, private) in cases {
            let text = cleaned(message).to_lowercase();
            for word in *private {
                assert!(!text.contains(&word.to_lowercase()), "{message}\n  became {text}\n  with {word}");
            }
        }
    }

    #[test]
    fn leaves_out_files_and_folders() {
        check(&[
            (r"Couldn't read C:\Users\Jo Smith\Music\My Artist\Blue Moon.mp3: Access is denied. (os error 5)", &["Jo", "Smith", "Users", "Artist", "Blue", "Moon", "mp3"]),
            (r"Couldn't save C:/Users/jo/AppData/Roaming/com.ezra.glint/queue.json: no space", &["jo/", "Users", "ezra"]),
            (r#"failed to open file `D:\Music\It's "Live": Pt. 2\a.flac`"#, &["Music", "Live", "Pt", "flac"]),
            (r"\\nas\share\My Song.mp3 is gone", &["nas", "share", "My", "Song"]),
            (r"\\?\C:\Users\jo\x", &["Users", "jo"]),
            ("Couldn't read /home/jo/Music/A: B side.mp3: No such file or directory", &["home", "jo", "Music", "side"]),
            ("open(/Users/jo smith/Library/x) failed", &["Users", "jo", "smith", "Library"]),
            ("at path=/storage/emulated/0/Music/Song name.mp3", &["storage", "Music", "Song", "name"]),
            ("Couldn't open Some Artist/Blue Moon today", &["Some", "Artist", "Blue", "Moon"]),
            (r"Couldn't open Some Artist\Blue Moon", &["Some", "Artist", "Blue", "Moon"]),
            ("Couldn't play Blue Moon.MP3 now", &["Blue", "Moon"]),
            ("~/Music/x and %APPDATA%\\Glint and $HOME/a b", &["Music", "Glint", "a b"]),
            ("file:///C:/Users/jo/a b.mp3", &["jo", "Users", "b.mp3"]),
            ("asset://localhost/C%3A%5CUsers%5Cjo%5Ca.mp3 failed", &["jo", "Users"]),
        ]);
        // The reason stays when it can't be part of the name
        assert_eq!(cleaned(r"Couldn't read C:\Users\jo\a b.mp3: denied (os error 5)"), "Couldn't read (path) (os error 5)");
    }

    #[test]
    fn leaves_out_songs_and_lyrics() {
        check(&[
            (r#"Unexpected token 'B', "Blue Moon Title" is not valid JSON"#, &["Blue", "Moon", "Title"]),
            (r#"[Soloist] Could not find artist in item: {"name":"Blue Moon","artists":[{"n":"Some Artist"}]}"#, &["Blue", "Moon", "Artist\""]),
            (r#"cut off {"name":"Blue Moon"#, &["Blue", "Moon"]),
            ("invalid type: string \"Say \"Hi\" now\", expected u32", &["Say", "Hi", "now"]),
            ("byte index 5 is not a char boundary; it is inside 'é' (bytes 4..6) of `Café Blue Moon`", &["Caf", "Blue", "Moon"]),
            ("Couldn't find 'Rock 'n' Roll' anywhere", &["Rock", "Roll"]),
            ("Couldn't find 'Til I Collapse", &["Til", "Collapse"]),
            ("No match for “Blue Moon” or „Mond“ or «Lune»", &["Blue", "Mond", "Lune"]),
            ("A line\nbreak in \"Blue\nMoon\" here", &["Blue", "Moon"]),
            ("Not found: 夜の海 青いラジオ Björk", &["夜", "青", "Bj"]),
            ("spotify:track:4uLU6hMCjMI75M1A2tKUQC is gone", &["4uLU", "track"]),
        ]);
        let names = ["Blue Moon", "AC/DC", "U2", "Hello, is it me (Live)", "Stay with me tonight"].map(String::from);
        let names = names_pattern(names.into_iter()).unwrap();
        for message in ["Couldn't play blue moon by U2", "AC/DC: Hello, is it me (Live)", "At Stay With Me Tonight."] {
            let text = clean(message, names.as_ref()).to_lowercase();
            for private in ["blue", "moon", "u2", "ac", "hello", "live", "tonight"] {
                assert!(!text.contains(private), "{message} became {text}");
            }
        }
        // Only whole words
        assert_eq!(clean("The U2x menu", names.as_ref()), "The U2x menu");
    }

    #[test]
    fn leaves_out_people_keys_and_addresses() {
        check(&[
            ("error sending request for url (http://192.168.1.20:4533/rest/ping?u=jo&t=abc123&s=x): connection refused", &["192", "4533", "jo", "abc123"]),
            ("Couldn't reach https://music.example.com/a b?x=My Song", &["example", "Song", "music"]),
            ("connect to nas.local:4533 failed, then homeserver:8096 and example.com", &["nas", "homeserver", "example", "4533"]),
            ("from 10.0.0.7 and [fe80::1ff:fe23:4567:890a] and ::1 and 2001:db8::ff00:42:8329", &["10.0", "fe80", "::1", "2001"]),
            ("device aa:bb:cc:dd:ee:ff and AA-BB-CC-DD-EE-FF", &["aa:bb", "aa-bb"]),
            ("mail jo.smith@example.com or @josmith", &["jo", "smith", "example"]),
            ("key spak_a1b2c3d4e5 was refused", &["spak", "a1b2"]),
            ("Authorization: Bearer abc", &["Bearer", "abc"]),
            ("sent Bearer abcdef", &["abcdef"]),
            ("password: my dog is old", &["dog", "old"]),
            ("user: jo smith", &["jo", "smith"]),
            ("token=abc&key=def", &["abc", "def"]),
            ("cookie glint_device=Zm9vYmFyYmF6cXV4", &["Zm9v"]),
            ("id 7f3a9c1e and 550e8400-e29b-41d4-a716-446655440000", &["7f3a", "550e", "a716"]),
            ("code 48213 is wrong", &["48213"]),
            ("ws://127.0.0.1:9090 closed", &["127", "9090"]),
            ("data:image/png;base64,AAAA", &["AAAA", "png"]),
        ]);
        let own = names_pattern(["Jo".to_string(), "JOS-PC".to_string()].into_iter()).unwrap();
        assert_eq!(clean("jo on jos-pc joined", own.as_ref()), "(name) on (name) joined");
        assert!(!OWN_NAMES.is_empty());
    }

    #[test]
    fn keeps_what_helps() {
        for message in [
            "TypeError: e.map is not a function",
            "ReferenceError: foo is not defined",
            "index out of bounds: the len is 3 but the index is 5",
            "ListenBrainz: Error: ListenBrainz answered with an error (503).",
            "attempt to subtract with overflow",
            "Couldn't start the sound: audio/mpeg isn't supported",
            "Failed to start WASAPI loopback: Element not found. (0x80070490)",
        ] {
            assert_eq!(cleaned(message), message);
        }
        assert_eq!(cleaned("Cannot read properties of undefined (reading 'title')"), "Cannot read properties of undefined (reading (text))");
        assert_eq!(cleaned("called `Result::unwrap()` on an `Err` value: Os { code: 2, kind: NotFound, message: \"C:\\a\" }"), "called (text) value: Os (data) (code: 2)");
        assert_eq!(cleaned("error sending request for url (https://a.b/c): connection refused"), "error sending request for url ((address)): connection refused");
        let stack = "TypeError: \"Blue Moon\" at x\n    at Ab (http://tauri.localhost/assets/index-C1Ee7AEN.js:140:75300)\n    at http://localhost:1420/src/lib/looks.ts?t=17:12:5\n    at file:///C:/Users/jo/a.js:1:2\nz@tauri://localhost/assets/x.js:3:4";
        assert_eq!(frames(stack), ["index-C1Ee7AEN.js:140:75300", "looks.ts:12:5", "x.js:3:4"]);
    }

    #[test]
    fn cleaning_never_crashes() {
        let parts = ["'", "\"", "“", "’", "{", "}", "C:\\", "http://", "(", ")", "é", "夜", " ", "\n", "=", ":", "/", "a", "9", "%", "\u{202e}", "İ", "@", "."];
        let mut seed = 7u32;
        let mut next = |most: usize| {
            seed = seed.wrapping_mul(1_103_515_245).wrapping_add(12_345);
            (seed >> 16) as usize % most
        };
        let names = names_pattern(["İa".to_string(), "é".repeat(3)].into_iter()).unwrap();
        for _ in 0..20_000 {
            let message: String = (0..next(12)).map(|_| parts[next(parts.len())]).collect();
            assert!(clean(&message, names.as_ref()).chars().count() <= MOST_CHARS);
        }
        assert!(cleaned(&"x ".repeat(100_000)).len() <= MOST_CHARS);
    }

    fn temp(name: &str) -> (Log, PathBuf) {
        let folder = std::env::temp_dir().join(format!("glint-problems-{name}-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&folder);
        (Log { folder: Some(folder.clone()), about: "Glint 1".into(), ..Default::default() }, folder)
    }

    #[test]
    fn counts_repeats_instead_of_writing_them() {
        let (mut log, folder) = temp("repeats");
        for _ in 0..150 {
            log.note("main window", "Oh no", &["a.js:1:2".into()], 1, Vec::new(), 1_798_675_402);
        }
        log.note("main window", "Other", &[], 1, Vec::new(), 1_798_675_402);
        let written = std::fs::read_to_string(folder.join(FILE_NAME)).unwrap();
        assert_eq!(written.matches("Oh no").count(), 3);
        assert!(written.starts_with("2026-12-31 00:03:22 [main window] Oh no\n    a.js:1:2\n2026-12-31 00:03:22 (10 times) [main window] Oh no"), "{written}");
        let report = log.report();
        assert!(report.starts_with("Glint problem report\nGlint 1\n") && report.contains("150 times: [main window] Oh no\n") && report.ends_with("Other\n"), "{report}");
        std::fs::remove_dir_all(folder).unwrap();
    }

    #[test]
    fn stays_small() {
        let (mut log, folder) = temp("size");
        for hour in 0..20 {
            for i in 0..220u64 {
                log.note("x", &format!("{} {}", "word ".repeat(56), i + hour * 1000), &[], 1, Vec::new(), hour * 3600 + i);
            }
        }
        let sizes = [FILE_NAME, OLD_FILE].map(|name| std::fs::metadata(folder.join(name)).unwrap().len());
        assert!(sizes.iter().all(|size| *size > 0 && *size <= MOST_BYTES), "{sizes:?}");
        assert!(log.report().len() <= REPORT_BYTES + 10_000);
        // Different messages in a loop can't keep the disk busy either
        let (mut log, folder2) = temp("hour");
        (0..1000).for_each(|i| log.note("x", &format!("number {i}"), &[], 1, Vec::new(), 7));
        let written = std::fs::read_to_string(folder2.join(FILE_NAME)).unwrap();
        assert_eq!(written.lines().count(), MOST_EACH_HOUR as usize + 1);
        assert!(written.ends_with("rest of this hour\n"));
        std::fs::remove_dir_all(folder).unwrap();
        std::fs::remove_dir_all(folder2).unwrap();
    }

    #[test]
    fn a_log_that_cant_be_written_is_fine() {
        let (mut log, folder) = temp("blocked");
        // A file where the folder should be
        std::fs::write(&folder, "x").unwrap();
        log.note("x", "Oh no", &[], 1, Vec::new(), 0);
        assert!(log.report().contains("Nothing so far"));
        std::fs::remove_file(&folder).unwrap();
        // Before Glint knows the folder, messages wait
        let mut early = Log::default();
        (0..99).for_each(|i| early.note("x", &format!("n {i}"), &[], 1, Vec::new(), 0));
        assert_eq!(early.waiting.len(), 50);
    }

    #[test]
    fn songs_that_played_stay_out() {
        remember_song(["Purple Teapot Parade", "The Nobodies Quartet", ""]);
        let (mut log, folder) = temp("songs");
        log.songs = LOG.lock().unwrap().songs.clone();
        log.note("x", "Lost purple teapot parade by The Nobodies Quartet, then My Next One", &[], 1, vec!["My Next One".into()], 0);
        let written = std::fs::read_to_string(folder.join(FILE_NAME)).unwrap();
        assert!(written.ends_with("Lost (name) by (name), then (name)\n"), "{written}");
        std::fs::remove_dir_all(folder).unwrap();
    }

    #[test]
    fn notes_crashes() {
        watch_for_crashes();
        // One that comes while another test uses the log is left out
        for _ in 0..50 {
            let _ = std::thread::spawn(|| panic!("Lost \"Blue Moon\" today")).join();
            if log().seen.keys().any(|entry| entry.starts_with("[crash] Lost (text) today\n    problems.rs:")) {
                return;
            }
        }
        panic!("never noted: {:?}", log().seen);
    }

    #[test]
    fn knows_the_date() {
        assert_eq!(date_and_time(0), "1970-01-01 00:00:00");
        assert_eq!(date_and_time(951_782_399), "2000-02-28 23:59:59");
        assert_eq!(date_and_time(951_782_400), "2000-02-29 00:00:00");
        assert_eq!(date_and_time(1_798_761_599), "2026-12-31 23:59:59");
    }
}
