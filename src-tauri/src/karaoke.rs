//! Karaoke night on a TV, with paired phones to choose songs. Like the quiz: the main window runs it, and this only checks
//! what screens send and says who sent it. Guests who scanned the jukebox's code never get here.

use crate::quiz::{Name, Quiz};
use crate::remote::{ask_main_window, Id, NoAnswer, RemoteRequest};
use serde::{Deserialize, Serialize};
use serde_json::Value;
use std::sync::Arc;
use tauri::{AppHandle, State};

/// A number from `MIN` to `MAX`.
#[derive(Debug, Clone, Copy, PartialEq, Serialize, Deserialize)]
#[serde(try_from = "i32")]
pub struct Within<const MIN: i32, const MAX: i32>(i32);

impl<const MIN: i32, const MAX: i32> TryFrom<i32> for Within<MIN, MAX> {
    type Error = &'static str;
    fn try_from(value: i32) -> Result<Self, Self::Error> {
        if (MIN..=MAX).contains(&value) { Ok(Self(value)) } else { Err("out of range") }
    }
}

/// Half steps up or down.
type Key = Within<-6, 6>;

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(tag = "type", rename_all = "camelCase", deny_unknown_fields)]
pub enum KaraokeAction {
    Open {},
    Close {},
    Next {},
    Join { name: Name },
    Leave {},
    Sing { song: Id, key: Key },
    Drop { entry: u32 },
    Key { entry: u32, key: Key },
    Voice { quiet: bool },
    /// Phones count their taps and send them together.
    Clap { times: Within<1, 20> },
}

/// What a screen sends. A TV says that it shows the words.
#[derive(Debug, Default, PartialEq, Deserialize)]
#[serde(default, deny_unknown_fields)]
pub struct KaraokeRequest {
    pub screen: bool,
    pub action: Option<KaraokeAction>,
}

/// Whether a night is on, kept apart from the quiz.
#[derive(Default)]
pub struct Karaoke(Quiz);

pub type SharedKaraoke = Arc<Karaoke>;

impl Karaoke {
    pub fn ask(&self, player: Option<String>, request: KaraokeRequest, ask: impl Fn(&RemoteRequest) -> Result<Value, NoAnswer>) -> Result<Value, NoAnswer> {
        let opens = matches!(request.action, Some(KaraokeAction::Open {}));
        self.0.pass_on(opens, &RemoteRequest::Karaoke { player, screen: request.screen, action: request.action }, ask)
    }
}

/// For the TV window, which only shows the words.
#[tauri::command(async)]
pub fn ask_karaoke(app: AppHandle, karaoke: State<'_, SharedKaraoke>, request: KaraokeRequest) -> Result<Value, String> {
    karaoke.ask(None, request, |r| ask_main_window(&app, r)).map_err(|_| crate::server::NO_ANSWER.to_string())
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn reads_only_what_belongs_to_a_karaoke_night() {
        let read = |request: Value| serde_json::from_value::<KaraokeRequest>(request);
        assert_eq!(read(json!({})).unwrap(), KaraokeRequest::default());
        for action in [
            json!({ "type": "open" }),
            json!({ "type": "join", "name": "Zoë" }),
            json!({ "type": "sing", "song": "1a2b3c4d-7", "key": -6 }),
            json!({ "type": "drop", "entry": 3 }),
            json!({ "type": "key", "entry": 3, "key": 2 }),
            json!({ "type": "voice", "quiet": false }),
            json!({ "type": "clap", "times": 20 }),
        ] {
            let request = read(json!({ "action": action })).unwrap();
            // The main window gets exactly what was checked
            assert_eq!(serde_json::to_value(request.action).unwrap(), action);
        }
        for request in [
            json!({ "player": "device a" }),
            json!({ "action": { "type": "join", "name": "a".repeat(41) } }),
            json!({ "action": { "type": "sing", "song": "C:/music/song.mp3", "key": 0 } }),
            json!({ "action": { "type": "sing", "song": "1a2b3c4d-7", "key": 7 } }),
            json!({ "action": { "type": "sing", "song": "1a2b3c4d-7" } }),
            json!({ "action": { "type": "key", "entry": -1, "key": 0 } }),
            json!({ "action": { "type": "clap", "times": 0 } }),
            json!({ "action": { "type": "clap", "times": 21 } }),
            json!({ "action": { "type": "clap", "times": 1, "player": "device a" } }),
        ] {
            assert!(read(request.clone()).is_err(), "{request}");
        }
    }
}
