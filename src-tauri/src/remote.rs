//! What phones and other screens can ask about the queue and the library. The main window has both, so it answers.
//! Everything a device sends is checked here first. Songs only go by IDs that the main window made up, never by file.

use crate::karaoke::KaraokeAction;
use crate::quiz::QuizAction;
use base64::{engine::general_purpose::STANDARD, Engine};
use serde::{Deserialize, Serialize};
use std::collections::HashMap;
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::mpsc::{sync_channel, SyncSender};
use std::sync::{Arc, Mutex, PoisonError};
use std::time::Duration;
use tauri::{AppHandle, Emitter, Manager, State};

/// The largest request a device can send here.
pub const MAX_REQUEST_BYTES: usize = 4096;
const MAX_SEARCH_CHARS: usize = 200;
const MAX_PAGE: u32 = 100;
/// Requests waiting for the main window at the same time, from all devices together.
const MAX_WAITING: usize = 32;
/// Long enough to read a cover from a slow disk.
const ANSWER_WITHIN: Duration = Duration::from_secs(8);

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(tag = "type", rename_all = "camelCase", deny_unknown_fields)]
pub enum RemoteRequest {
    /// The songs up next.
    Queue { offset: u32, limit: PageSize },
    /// Plays a song from the queue. The index tells the same song apart when it's there twice.
    Jump { id: Id, index: u32 },
    /// One part of a list. With a group, the songs of that album, artist or playlist.
    Browse {
        list: List,
        #[serde(default)]
        group: Option<Id>,
        #[serde(default)]
        search: Search,
        offset: u32,
        limit: PageSize,
    },
    /// Plays the same songs that `Browse` lists, from the one with this ID.
    Play {
        list: List,
        #[serde(default)]
        group: Option<Id>,
        #[serde(default)]
        search: Search,
        #[serde(default)]
        id: Option<Id>,
        #[serde(default)]
        shuffle: bool,
    },
    /// Adds a song to the queue, either right after the current song or at the end.
    Enqueue {
        id: Id,
        #[serde(default)]
        next: bool,
    },
    /// Has its own address, so pictures can load it.
    #[serde(skip_deserializing)]
    Cover { id: Id },
    /// Adds a guest's song. Guests have their own address, so phones can't send it here.
    #[serde(skip_deserializing)]
    GuestAdd { id: Id },
    /// The song requests of a stream, to approve. Only host_remote.rs asks this, for devices with that permission.
    #[serde(skip_deserializing)]
    Requests {},
    #[serde(skip_deserializing)]
    AnswerRequest { id: Id, accept: bool },
    /// A phone as the effects pad. Only host_remote.rs sends these two, for devices with that permission, and says which one it is.
    #[serde(skip_deserializing)]
    Effects { from: String, hands: Hands },
    #[serde(skip_deserializing)]
    CutPads {},
    /// Guess the song on a TV. quiz.rs asks this, and says who is playing.
    #[serde(skip_deserializing)]
    Quiz { player: Option<String>, screen: bool, action: Option<QuizAction> },
    #[serde(skip_deserializing)]
    QuizCover { round: u8 },
    /// Karaoke night on a TV. karaoke.rs asks this, and says who it is.
    #[serde(skip_deserializing)]
    Karaoke { player: Option<String>, screen: bool, action: Option<KaraokeAction> },
    /// A command from a stream's chat. It has its own addresses and key, so phones can't send it here.
    #[serde(skip_deserializing)]
    Stream { command: StreamCommand, user: String, text: String },
}

/// Everything a phone holds right now, so a lost message never leaves something on.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Hands {
    pub touch: Option<Touch>,
    /// Holds Build-up.
    pub build: bool,
    /// Holds a loop of the last beats.
    #[serde(rename = "loop", default, skip_serializing_if = "std::ops::Not::not")]
    pub looping: bool,
    pub pad: Option<PadTap>,
}

/// Where a finger is on the pad, in percent: the filter to both sides, and echo or reverb going up. A dial only has the filter.
#[derive(Debug, Clone, Copy, PartialEq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Touch {
    x: Percent<-100>,
    y: Option<Percent<0>>,
}

#[derive(Debug, Clone, Copy, PartialEq, Serialize, Deserialize)]
#[serde(try_from = "i32")]
pub struct Percent<const MIN: i32>(i32);

impl<const MIN: i32> TryFrom<i32> for Percent<MIN> {
    type Error = &'static str;
    fn try_from(value: i32) -> Result<Self, Self::Error> {
        if (MIN..=100).contains(&value) { Ok(Self(value)) } else { Err("not on the pad") }
    }
}

/// The pad that was pressed last. Each press has a number of its own, so a quick one counts after the finger is gone.
#[derive(Debug, Clone, Copy, PartialEq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct PadTap {
    pad: PadNumber,
    tap: u32,
    down: bool,
}

#[derive(Debug, Clone, Copy, PartialEq, Serialize, Deserialize)]
#[serde(try_from = "u8")]
pub struct PadNumber(u8);

impl TryFrom<u8> for PadNumber {
    type Error = &'static str;
    fn try_from(pad: u8) -> Result<Self, Self::Error> {
        if pad < 8 { Ok(Self(pad)) } else { Err("not a pad") }
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub enum StreamCommand {
    Song,
    Previous,
    Next,
    Request,
    Requests,
    Remove,
    Skip,
}

#[derive(Debug, Clone, Copy, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum List {
    Songs,
    Albums,
    Artists,
    Playlists,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(try_from = "String")]
pub struct Id(String);

impl TryFrom<String> for Id {
    type Error = &'static str;
    fn try_from(id: String) -> Result<Self, Self::Error> {
        let is_id = (1..=64).contains(&id.len()) && id.bytes().all(|b| b.is_ascii_alphanumeric() || b == b'-');
        if is_id { Ok(Self(id)) } else { Err("not an ID") }
    }
}

#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize)]
#[serde(try_from = "String")]
pub struct Search(String);

impl TryFrom<String> for Search {
    type Error = &'static str;
    fn try_from(text: String) -> Result<Self, Self::Error> {
        if text.chars().count() <= MAX_SEARCH_CHARS { Ok(Self(text)) } else { Err("too long") }
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Serialize, Deserialize)]
#[serde(try_from = "u32")]
pub struct PageSize(u32);

impl TryFrom<u32> for PageSize {
    type Error = &'static str;
    fn try_from(size: u32) -> Result<Self, Self::Error> {
        if (1..=MAX_PAGE).contains(&size) { Ok(Self(size)) } else { Err("not a page size") }
    }
}

/// The main window is closed, busy, or still starting.
#[derive(Debug, PartialEq)]
pub struct NoAnswer;

/// Questions that the main window hasn't answered yet.
#[derive(Default)]
pub struct Remote {
    waiting: Mutex<HashMap<u64, SyncSender<serde_json::Value>>>,
    last_id: AtomicU64,
}

pub type SharedRemote = Arc<Remote>;

impl Remote {
    fn ask(&self, send: impl FnOnce(u64) -> bool, within: Duration) -> Result<serde_json::Value, NoAnswer> {
        let id = self.last_id.fetch_add(1, Ordering::Relaxed) + 1;
        let (sender, receiver) = sync_channel(1);
        {
            let mut waiting = self.waiting.lock().unwrap_or_else(PoisonError::into_inner);
            if waiting.len() >= MAX_WAITING {
                return Err(NoAnswer);
            }
            waiting.insert(id, sender);
        }
        let answer = if send(id) { receiver.recv_timeout(within).map_err(|_| NoAnswer) } else { Err(NoAnswer) };
        self.waiting.lock().unwrap_or_else(PoisonError::into_inner).remove(&id);
        answer
    }

    fn answer(&self, id: u64, answer: serde_json::Value) {
        if let Some(sender) = self.waiting.lock().unwrap_or_else(PoisonError::into_inner).remove(&id) {
            let _ = sender.try_send(answer);
        }
    }
}

/// Asks the main window, and waits for its answer. Call this from a thread that may wait.
pub fn ask_main_window(app: &AppHandle, request: &RemoteRequest) -> Result<serde_json::Value, NoAnswer> {
    let send = |id| {
        app.get_webview_window("main").is_some()
            && app.emit_to("main", "glint-remote-request", serde_json::json!({ "id": id, "request": request })).is_ok()
    };
    app.state::<SharedRemote>().ask(send, ANSWER_WITHIN)
}

#[tauri::command]
pub fn answer_remote_request(window: tauri::WebviewWindow, remote: State<'_, SharedRemote>, id: u64, answer: serde_json::Value) {
    if window.label() == "main" {
        remote.answer(id, answer);
    }
}

/// For the TV window. It may ask what paired phones may ask.
#[tauri::command(async)]
pub fn ask_library(app: AppHandle, request: RemoteRequest) -> Result<serde_json::Value, String> {
    ask_main_window(&app, &request).map_err(|_| crate::server::NO_ANSWER.to_string())
}

#[tauri::command(async)]
pub fn get_library_cover(app: AppHandle, id: Id) -> Option<String> {
    let answer = ask_main_window(&app, &RemoteRequest::Cover { id }).ok()?;
    answer.get("cover")?.as_str().map(str::to_string)
}

/// The type and bytes of a picture the main window sent as a data URL.
pub fn read_picture(answer: &serde_json::Value) -> Option<(&'static str, Vec<u8>)> {
    let (kind, data) = answer.get("cover")?.as_str()?.strip_prefix("data:")?.split_once(";base64,")?;
    let kind = ["image/jpeg", "image/png", "image/webp", "image/gif"].into_iter().find(|k| *k == kind)?;
    Some((kind, STANDARD.decode(data).ok()?))
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    fn read(request: serde_json::Value) -> Result<RemoteRequest, String> {
        serde_json::from_slice(request.to_string().as_bytes()).map_err(|e| e.to_string())
    }

    #[test]
    fn reads_what_devices_may_ask() {
        assert!(read(json!({ "type": "queue", "offset": 0, "limit": 50 })).is_ok());
        assert!(read(json!({ "type": "jump", "id": "ab12-s3", "index": 4 })).is_ok());
        assert!(read(json!({ "type": "play", "list": "songs", "shuffle": true })).is_ok());
        assert_eq!(
            read(json!({ "type": "enqueue", "id": "ab12-s3" })).unwrap(),
            RemoteRequest::Enqueue { id: Id::try_from("ab12-s3".to_string()).unwrap(), next: false }
        );
        assert_eq!(
            read(json!({ "type": "enqueue", "id": "ab12-s3", "next": true })).unwrap(),
            RemoteRequest::Enqueue { id: Id::try_from("ab12-s3".to_string()).unwrap(), next: true }
        );
        let browse = json!({ "type": "browse", "list": "albums", "group": "ab12-g1", "search": "björk", "offset": 100, "limit": 100 });
        // The main window gets exactly what was checked
        assert_eq!(serde_json::to_value(read(browse.clone()).unwrap()).unwrap(), browse);
    }

    #[test]
    fn refuses_everything_else() {
        let long = "a".repeat(201);
        for request in [
            json!({ "type": "queue", "offset": 0, "limit": 101 }),
            json!({ "type": "queue", "offset": 0, "limit": 0 }),
            json!({ "type": "queue", "offset": -1, "limit": 10 }),
            json!({ "type": "queue", "offset": 0, "limit": 10, "path": "/etc/passwd" }),
            json!({ "type": "browse", "list": "files", "offset": 0, "limit": 10 }),
            json!({ "type": "browse", "list": "songs", "search": long, "offset": 0, "limit": 10 }),
            json!({ "type": "browse", "list": "songs", "offset": 0 }),
            json!({ "type": "play", "list": "songs", "id": "/Music/a.mp3" }),
            json!({ "type": "play", "list": "songs", "id": "..", "shuffle": false }),
            json!({ "type": "play", "list": "songs", "id": "" }),
            json!({ "type": "play", "list": "songs", "id": "a".repeat(65) }),
            json!({ "type": "jump", "id": "C:\\a.mp3", "index": 0 }),
            json!({ "type": "enqueue", "id": "/Music/a.mp3" }),
            json!({ "type": "enqueue", "id": "" }),
            json!({ "type": "enqueue", "id": "a".repeat(65) }),
            json!({ "type": "enqueue", "next": true }),
            json!({ "type": "enqueue", "id": "ab12-s3", "extra": 1 }),
            json!({ "type": "cover", "id": "ab12-s3" }),
            json!({ "type": "stream", "command": "skip", "user": "a", "text": "" }),
            json!({ "type": "guestAdd", "id": "ab12-s3" }),
            json!({ "type": "requests" }),
            json!({ "type": "quiz", "player": "device a", "screen": false, "action": null }),
            json!({ "type": "quizCover", "round": 1 }),
            json!({ "type": "karaoke", "player": "device a", "screen": false, "action": null }),
            json!({ "type": "answerRequest", "id": "ab12-s3", "accept": true }),
            json!({ "type": "effects", "from": "a", "hands": { "touch": null, "build": true, "pad": null } }),
            json!({ "type": "cutPads" }),
            json!({ "type": "delete" }),
            json!([]),
        ] {
            assert!(read(request.clone()).is_err(), "{request}");
        }
    }

    #[test]
    fn matches_answers_to_questions() {
        let remote = Arc::new(Remote::default());
        let within = Duration::from_secs(5);
        let threads: Vec<_> = (0..8)
            .map(|_| {
                let remote = Arc::clone(&remote);
                std::thread::spawn(move || {
                    let answering = Arc::clone(&remote);
                    let mut asked = 0;
                    let answer = remote.ask(
                        |id| {
                            asked = id;
                            std::thread::spawn(move || answering.answer(id, json!(id)));
                            true
                        },
                        within,
                    );
                    assert_eq!(answer, Ok(json!(asked)));
                })
            })
            .collect();
        threads.into_iter().for_each(|t| t.join().unwrap());
        assert!(remote.waiting.lock().unwrap().is_empty());
        // Nobody asked this
        remote.answer(999, json!(1));
    }

    #[test]
    fn gives_up_when_nobody_answers() {
        let remote = Remote::default();
        assert_eq!(remote.ask(|_| false, Duration::from_secs(60)), Err(NoAnswer));
        assert_eq!(remote.ask(|_| true, Duration::from_millis(10)), Err(NoAnswer));
        assert!(remote.waiting.lock().unwrap().is_empty());
        for id in 0..MAX_WAITING as u64 {
            remote.waiting.lock().unwrap().insert(1000 + id, sync_channel(1).0);
        }
        assert_eq!(remote.ask(|_| panic!("asked while busy"), Duration::from_secs(60)), Err(NoAnswer));
    }

    #[test]
    fn sends_only_pictures() {
        assert_eq!(read_picture(&json!({ "cover": "data:image/png;base64,AAEC" })), Some(("image/png", vec![0, 1, 2])));
        for cover in [json!("data:text/html;base64,AAEC"), json!("data:image/svg+xml;base64,AAEC"), json!("https://a.b/c.png"), json!(null)] {
            assert_eq!(read_picture(&json!({ "cover": cover })), None);
        }
    }
}
