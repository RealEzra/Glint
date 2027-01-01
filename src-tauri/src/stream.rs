//! Tools for streamers: commands that chat tools like Streamer.bot can run by opening a web address, and pulses
//! that overlays follow. The commands have a key of their own, since the tools keep it in plain links.

use crate::audio::AudioVisualizerFrame;
use crate::pairing::{same, secret};
use crate::remote::StreamCommand;
use crate::storage;
use serde::{Deserialize, Serialize};
use std::net::IpAddr;
use std::path::PathBuf;
use std::sync::mpsc::{sync_channel, Receiver, SyncSender};
use std::sync::{Arc, Mutex, MutexGuard, PoisonError};
use std::time::{Duration, Instant};
use tauri::State;

/// YouTube takes the shortest chat messages.
const MAX_ANSWER_CHARS: usize = 200;
const MAX_NAME_CHARS: usize = 60;
const MAX_TEXT_CHARS: usize = 200;
/// Requests sent to overlays, at most.
const MAX_SHOWN: usize = 10;

#[derive(Clone, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct StreamSettings {
    on: bool,
    /// Lets chat skip songs too.
    skip: bool,
    /// Lets other computers on the network use the links.
    network: bool,
    /// Empty until the commands are first turned on.
    key: String,
}

/// A song request, for the overlay. The main window has the real list.
#[derive(Clone, Debug, Default, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct ShownRequest {
    title: String,
    artist: String,
    user: String,
}

#[derive(Clone, Debug, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct ShownRequests {
    playing: Option<ShownRequest>,
    waiting: Vec<ShownRequest>,
    /// All that wait, also the ones left out here.
    total: usize,
}

/// Lets a burst through, and then only so many each second.
pub struct Limit {
    left: f64,
    most: f64,
    each_second: f64,
    at: Option<Instant>,
}

impl Limit {
    pub fn new(most: f64, each_second: f64) -> Self {
        Self { left: most, most, each_second, at: None }
    }

    pub fn take(&mut self, now: Instant) -> bool {
        let waited = self.at.map_or(0.0, |at| now.saturating_duration_since(at).as_secs_f64());
        self.at = Some(now);
        self.left = (self.left + waited * self.each_second).min(self.most);
        let enough = self.left >= 1.0;
        if enough {
            self.left -= 1.0;
        }
        enough
    }

    pub fn give_back(&mut self) {
        self.left = (self.left + 1.0).min(self.most);
    }
}

#[derive(Debug, PartialEq)]
pub enum NoEntry {
    Off,
    OtherComputer,
    WrongKey,
    TooMany,
}

struct Inner {
    settings: StreamSettings,
    loaded: bool,
    commands: Limit,
    /// Counted apart, so someone guessing can't lock the streamer out.
    wrong: Limit,
    requests: ShownRequests,
}

pub struct StreamTools {
    path: PathBuf,
    inner: Mutex<Inner>,
}

pub type SharedStreamTools = Arc<StreamTools>;

impl StreamTools {
    pub fn new(path: PathBuf) -> Self {
        let inner = Inner {
            settings: StreamSettings::default(),
            loaded: false,
            commands: Limit::new(20.0, 2.0),
            wrong: Limit::new(5.0, 0.2),
            requests: ShownRequests::default(),
        };
        Self { path, inner: Mutex::new(inner) }
    }

    fn lock(&self) -> MutexGuard<'_, Inner> {
        let mut inner = self.inner.lock().unwrap_or_else(PoisonError::into_inner);
        // Like pairing, an unreadable file lets nobody in and is tried again
        if !inner.loaded {
            if let Ok(settings) = storage::read_json(&self.path) {
                inner.settings = settings;
                inner.loaded = true;
            }
        }
        inner
    }

    fn change(&self, edit: impl FnOnce(&mut StreamSettings)) -> Result<StreamSettings, String> {
        let mut inner = self.lock();
        if !inner.loaded {
            return Err(format!("Couldn't read {}", self.path.display()));
        }
        let mut settings = inner.settings.clone();
        edit(&mut settings);
        if settings.on && settings.key.is_empty() {
            settings.key = secret()?;
        }
        storage::write_private_json(&self.path, &settings)?;
        inner.settings = settings.clone();
        Ok(settings)
    }

    /// Whether a command with this key may run now.
    pub fn enter(&self, key: &str, this_computer: bool, now: Instant) -> Result<(), NoEntry> {
        let mut inner = self.lock();
        if !inner.settings.on {
            return Err(NoEntry::Off);
        }
        if !this_computer && !inner.settings.network {
            return Err(NoEntry::OtherComputer);
        }
        if inner.settings.key.is_empty() || !same(&inner.settings.key, key) {
            return Err(if inner.wrong.take(now) { NoEntry::WrongKey } else { NoEntry::TooMany });
        }
        if inner.commands.take(now) { Ok(()) } else { Err(NoEntry::TooMany) }
    }

    pub fn may_skip(&self) -> bool {
        self.lock().settings.skip
    }

    pub fn shown_requests(&self) -> ShownRequests {
        self.lock().requests.clone()
    }

    fn show_requests(&self, mut requests: ShownRequests) {
        requests.waiting.truncate(MAX_SHOWN);
        for song in requests.playing.iter_mut().chain(&mut requests.waiting) {
            for text in [&mut song.title, &mut song.artist, &mut song.user] {
                *text = plain(text, MAX_TEXT_CHARS);
            }
        }
        self.lock().requests = requests;
    }

    #[cfg(test)]
    pub fn set(&self, on: bool, skip: bool, network: bool) -> String {
        self.change(|s| (s.on, s.skip, s.network) = (on, skip, network)).unwrap().key
    }
}

#[tauri::command(async)]
pub fn get_stream_tools(tools: State<'_, SharedStreamTools>) -> StreamSettings {
    tools.lock().settings.clone()
}

#[tauri::command(async)]
pub fn set_stream_tools(tools: State<'_, SharedStreamTools>, on: bool, skip: bool, network: bool) -> Result<StreamSettings, String> {
    tools.change(|s| (s.on, s.skip, s.network) = (on, skip, network))
}

/// Links with the old key stop working.
#[tauri::command(async)]
pub fn reset_stream_key(tools: State<'_, SharedStreamTools>) -> Result<StreamSettings, String> {
    let key = secret()?;
    tools.change(|s| s.key = key)
}

#[tauri::command]
pub fn sync_stream_requests(tools: State<'_, SharedStreamTools>, requests: ShownRequests) {
    tools.show_requests(requests);
}

/// For the TV window. TVs on the network ask the server.
#[tauri::command]
pub fn get_stream_requests(tools: State<'_, SharedStreamTools>) -> ShownRequests {
    tools.shown_requests()
}

/// One line without anything invisible that could reorder or hide text.
fn plain(text: &str, most: usize) -> String {
    let hidden = |c: char| matches!(c, '\u{200b}' | '\u{200e}' | '\u{200f}' | '\u{202a}'..='\u{202e}' | '\u{2060}'..='\u{206f}' | '\u{feff}');
    let spaced: String = text.chars().filter(|c| !hidden(*c)).map(|c| if c.is_control() { ' ' } else { c }).collect();
    let line = spaced.split_whitespace().collect::<Vec<_>>().join(" ");
    if line.chars().count() <= most {
        return line;
    }
    line.chars().take(most - 1).collect::<String>().trim_end().to_string() + "…"
}

/// Ready to post in chat. Song titles can say anything, so an answer never starts like a chat command.
pub fn chat_answer(text: &str) -> String {
    let line = plain(text, usize::MAX);
    plain(line.trim_start_matches(|c: char| "/.!\\".contains(c) || c.is_whitespace()), MAX_ANSWER_CHARS)
}

/// Undoes percent encoding. Tools don't always encode, so anything that isn't valid stays as it is.
fn decode(text: &str) -> String {
    let bytes = text.as_bytes();
    let mut out = Vec::with_capacity(bytes.len());
    let mut at = 0;
    while at < bytes.len() {
        let hex = bytes.get(at + 1..at + 3).and_then(|h| std::str::from_utf8(h).ok()).filter(|h| h.bytes().all(|b| b.is_ascii_hexdigit()));
        match (bytes[at], hex.and_then(|h| u8::from_str_radix(h, 16).ok())) {
            (b'%', Some(byte)) => {
                out.push(byte);
                at += 2;
            }
            (b'+', _) => out.push(b' '),
            (byte, _) => out.push(byte),
        }
        at += 1;
    }
    String::from_utf8_lossy(&out).into_owned()
}

#[derive(Debug, PartialEq)]
pub struct Asked {
    pub command: StreamCommand,
    pub key: String,
    pub user: String,
    pub text: String,
}

/// Reads `/api/stream/request?key=…&text=…&user=…`. The name comes last and everything after it belongs to it,
/// so a message that a tool didn't encode can't name someone else.
pub fn read_command(raw_path: &str) -> Option<Asked> {
    let (path, query) = raw_path.split_once('?').unwrap_or((raw_path, ""));
    let command = match path.strip_prefix("/api/stream/")? {
        "song" => StreamCommand::Song,
        "previous" => StreamCommand::Previous,
        "next" => StreamCommand::Next,
        "request" => StreamCommand::Request,
        "requests" => StreamCommand::Requests,
        "remove" => StreamCommand::Remove,
        "skip" => StreamCommand::Skip,
        _ => return None,
    };
    let (query, user) = query.rsplit_once("&user=").unwrap_or((query, ""));
    let (first, text) = query.split_once("&text=").unwrap_or((query, ""));
    let key = first.split('&').find_map(|p| p.strip_prefix("key=")).unwrap_or_default();
    let user = plain(&decode(user), MAX_NAME_CHARS);
    // A tool that didn't fill in the name sends its placeholder
    let filled = !(user.len() > 1 && user.starts_with('%') && user.ends_with('%'));
    Some(Asked {
        command,
        key: key.to_string(),
        user: if filled { user.trim_start_matches('@').to_string() } else { String::new() },
        text: plain(&decode(text), MAX_TEXT_CHARS),
    })
}

// ---- Pulses ----

/// Viewers can be sensitive to flashing, and three a second is the usual limit.
const PULSE_GAP: Duration = Duration::from_millis(340);
/// Overlays open at the same time, each with a thread of its own: on one device, and on all others than this computer.
const MAX_LISTENERS: usize = 8;
const MAX_NETWORK_LISTENERS: usize = 32;

/// Finds sudden rises in the sound. They're smaller in quiet or steady music, so they're compared to the usual ones.
#[derive(Default)]
struct PulseFinder {
    last: Vec<f32>,
    usual: f32,
    pulsed_at: Option<Instant>,
}

impl PulseFinder {
    /// How strong the pulse is that starts now, from 1 to 100.
    fn hear(&mut self, bands: &[f32], now: Instant) -> Option<u8> {
        // Like onsetStrength in src/lib/audio/beat.ts: bass counts more, because kick drums usually carry the beat
        let (mut sum, mut weights) = (0.0, 0.0);
        for (i, level) in bands.iter().enumerate() {
            let weight = if i < bands.len() / 4 { 3.0 } else { 1.0 };
            sum += (level - self.last.get(i).unwrap_or(level)).max(0.0) * weight;
            weights += weight;
        }
        self.last = bands.to_vec();
        let rise = if weights > 0.0 { sum / weights } else { 0.0 };
        let stands_out = rise > 0.025 && rise > self.usual * 2.0;
        self.usual += (rise - self.usual) * 0.04;
        let rested = self.pulsed_at.is_none_or(|at| now.saturating_duration_since(at) >= PULSE_GAP);
        if !stands_out || !rested {
            return None;
        }
        self.pulsed_at = Some(now);
        Some((rise * 500.0).clamp(30.0, 100.0) as u8)
    }
}

#[derive(Default)]
struct Listening {
    /// With the device they're on. This computer is `None`.
    overlays: Vec<(Option<IpAddr>, SyncSender<u8>)>,
    finder: PulseFinder,
}

/// Sends pulses to open overlays. The sound is only listened to while there are any.
pub struct Pulses {
    inner: Mutex<Listening>,
    /// Starts or stops listening. Held while it runs, so a start and a stop can't overtake each other.
    listen: Mutex<Box<dyn FnMut(bool) + Send>>,
}

impl Pulses {
    pub fn new(listen: Box<dyn FnMut(bool) + Send>) -> Self {
        Self { inner: Mutex::default(), listen: Mutex::new(listen) }
    }

    fn inner(&self) -> MutexGuard<'_, Listening> {
        self.inner.lock().unwrap_or_else(PoisonError::into_inner)
    }

    fn update(&self) {
        let mut listen = self.listen.lock().unwrap_or_else(PoisonError::into_inner);
        let wanted = !self.inner().overlays.is_empty();
        listen(wanted);
    }

    /// None while too many overlays are open. Each one that joins also starts the sound again if that failed before.
    fn join(&self, from: Option<IpAddr>) -> Option<Receiver<u8>> {
        // A slow overlay misses a pulse instead of getting old ones later
        let (sender, receiver) = sync_channel(1);
        {
            let mut inner = self.inner();
            let open = |counts: &dyn Fn(Option<IpAddr>) -> bool| inner.overlays.iter().filter(|(on, _)| counts(*on)).count();
            if open(&|on| on == from) >= MAX_LISTENERS || (from.is_some() && open(&|on| on.is_some()) >= MAX_NETWORK_LISTENERS) {
                return None;
            }
            inner.overlays.push((from, sender));
        }
        self.update();
        Some(receiver)
    }

    /// Calls `send` with each pulse, and with nothing now and then, until it returns false.
    /// Returns false when too many overlays are open.
    pub fn follow(&self, from: Option<IpAddr>, check_every: Duration, mut send: impl FnMut(Option<u8>) -> bool) -> bool {
        let Some(receiver) = self.join(from) else { return false };
        let mut open = send(None);
        while open {
            open = send(receiver.recv_timeout(check_every).ok());
        }
        drop(receiver);
        // Sending is the only way to find out whose receiver is gone, and 0 is no pulse
        self.inner().overlays.retain(|(_, s)| !matches!(s.try_send(0), Err(std::sync::mpsc::TrySendError::Disconnected(_))));
        self.update();
        true
    }

    pub fn hear(&self, frame: &AudioVisualizerFrame, now: Instant) {
        let mut inner = self.inner();
        if let Some(pulse) = inner.finder.hear(&frame.bands, now) {
            for (_, overlay) in &inner.overlays {
                let _ = overlay.try_send(pulse);
            }
        }
    }
}

#[cfg(test)]
pub mod tests {
    use super::*;

    pub struct TestTools(pub SharedStreamTools, PathBuf);

    impl TestTools {
        pub fn new(name: &str) -> Self {
            let path = std::env::temp_dir().join(format!("glint-stream-{name}-{}.json", std::process::id()));
            let _ = std::fs::remove_file(&path);
            Self(Arc::new(StreamTools::new(path.clone())), path)
        }
    }

    impl Drop for TestTools {
        fn drop(&mut self) {
            let _ = std::fs::remove_file(&self.1);
        }
    }

    #[test]
    fn only_lets_in_the_right_key() {
        let test = TestTools::new("key");
        let now = Instant::now();
        assert_eq!(test.0.enter("", true, now), Err(NoEntry::Off));
        let key = test.0.set(true, false, false);
        assert!(key.len() >= 40);
        assert_eq!(test.0.enter(&key, true, now), Ok(()));
        assert_eq!(test.0.enter(&key, false, now), Err(NoEntry::OtherComputer));
        assert_eq!(test.0.enter("", true, now), Err(NoEntry::WrongKey));
        // It stays the same after a restart and when other settings change
        let again = StreamTools::new(test.1.clone());
        assert_eq!(again.enter(&key, true, now), Ok(()));
        assert_eq!(again.set(true, true, true), key);
        assert_eq!(again.enter(&key, false, now), Ok(()));
        again.change(|s| s.key = secret().unwrap()).unwrap();
        assert_eq!(again.enter(&key, true, now), Err(NoEntry::WrongKey));
        again.set(false, false, false);
        assert_eq!(again.enter(&key, true, now), Err(NoEntry::Off));
    }

    #[test]
    fn guessing_is_limited_but_never_locks_out_the_right_key() {
        let test = TestTools::new("limit");
        let key = test.0.set(true, false, false);
        let now = Instant::now();
        let wrong: Vec<_> = (0..7).map(|_| test.0.enter("nope", true, now).unwrap_err()).collect();
        assert_eq!(wrong[4..], [NoEntry::WrongKey, NoEntry::TooMany, NoEntry::TooMany]);
        let let_in = (0..50).filter(|_| test.0.enter(&key, true, now).is_ok()).count();
        assert_eq!(let_in, 20);
        assert_eq!(test.0.enter(&key, true, now + Duration::from_secs(1)), Ok(()));
    }

    #[test]
    fn reads_what_chat_tools_send() {
        let read = |path: &str| read_command(path).map(|a| (a.key, a.text, a.user));
        let is = |key: &str, text: &str, user: &str| Some((key.to_string(), text.to_string(), user.to_string()));
        assert_eq!(read("/api/stream/song?key=abc"), is("abc", "", ""));
        assert_eq!(read("/api/stream/request?key=abc&text=Daft%20Punk+One%2BMore&user=Bj%C3%B6rk"), is("abc", "Daft Punk One+More", "Björk"));
        // Not encoded at all
        assert_eq!(read("/api/stream/request?key=abc&text=100%&user=bob&user=eve&co"), is("abc", "100%&user=bob", "eve&co"));
        assert_eq!(read("/api/stream/request?key=abc&text=a%0d%0Ab%E2%80%AE&user=%25userName%25"), is("abc", "a b", ""));
        // A chatter can't bring another key
        assert_eq!(read("/api/stream/request?key=abc&text=x&key=def&user=@bob"), is("abc", "x&key=def", "bob"));
        assert_eq!(read("/api/stream/"), None);
        assert_eq!(read("/api/stream/delete?key=abc"), None);
        assert!(read(&format!("/api/stream/request?key=a&text={}&user=b", "é".repeat(900))).unwrap().1.chars().count() == MAX_TEXT_CHARS);
    }

    #[test]
    fn answers_cant_run_chat_commands() {
        assert_eq!(chat_answer(" /ban someone"), "ban someone");
        assert_eq!(chat_answer(". / !\\./timeout x"), "timeout x");
        assert_eq!(chat_answer("\u{202e}\u{200b}/me\r\n/ban\tx"), "me /ban x");
        let long = chat_answer(&"é".repeat(500));
        assert!(long.chars().count() == MAX_ANSWER_CHARS && long.ends_with('…'));
    }

    /// One frame each 30 ms. A drum hits, and the levels fall like the real ones do.
    fn pulses(seconds: usize, hit_every_ms: u64) -> usize {
        let start = Instant::now();
        let mut finder = PulseFinder::default();
        let mut level = 0.0f32;
        (0..seconds as u64 * 1000 / 30)
            .filter(|i| {
                let ms = i * 30;
                let hit = hit_every_ms > 0 && ms % hit_every_ms < 30;
                level = if hit { level * 0.22 + 0.9 * 0.78 } else { level * 0.7 + 0.3 * 0.3 };
                finder.hear(&[level; 16], start + Duration::from_millis(ms)).is_some()
            })
            .count()
    }

    #[test]
    fn pulses_with_the_beat_but_never_flashes() {
        assert!((18..=20).contains(&pulses(10, 510)), "{}", pulses(10, 510));
        // 600 hits a minute
        assert!((10..=30).contains(&pulses(10, 90)), "{}", pulses(10, 90));
        assert!(pulses(10, 0) <= 1);
        let mut silent = PulseFinder::default();
        assert!((0..100).all(|_| silent.hear(&[0.0; 16], Instant::now()).is_none()));
    }

    #[test]
    fn listens_only_while_an_overlay_is_open() {
        let heard = Arc::new(Mutex::new(Vec::new()));
        let log = Arc::clone(&heard);
        let pulses = Arc::new(Pulses::new(Box::new(move |on| log.lock().unwrap().push(on))));
        let (one, two) = (pulses.join(None).unwrap(), Arc::clone(&pulses));
        assert!(two.follow(None, Duration::from_millis(1), |_| false));
        assert_eq!(*heard.lock().unwrap(), [true, true, true]);
        drop(one);
        assert!(pulses.follow(None, Duration::from_millis(1), |_| false));
        assert_eq!(heard.lock().unwrap().last(), Some(&false));
        let device = |n: usize| Some(IpAddr::from([192, 168, 1, n as u8]));
        let open: Vec<_> = (0..MAX_NETWORK_LISTENERS).map(|n| pulses.join(device(n / MAX_LISTENERS)).unwrap()).collect();
        assert!(pulses.join(device(0)).is_none() && pulses.join(device(99)).is_none());
        // Other devices never take the room of the overlays in OBS
        let own: Vec<_> = (0..MAX_LISTENERS).map(|_| pulses.join(None).unwrap()).collect();
        assert!(pulses.join(None).is_none());
        drop((open, own));
    }
}
