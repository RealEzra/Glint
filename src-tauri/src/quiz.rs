//! Guess the song on a TV, with paired phones to answer. The main window has the songs, so it runs the game. This only
//! checks what screens send and says who sent it, so a phone can't answer for another one. Guests who scanned the
//! jukebox's code never get here.

use crate::remote::{ask_main_window, NoAnswer, RemoteRequest};
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use std::net::IpAddr;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::Arc;
use tauri::{AppHandle, State};

const MAX_NAME_CHARS: usize = 40;

#[derive(Debug, Clone, Copy, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum Game {
    Cover,
    Sound,
    Finish,
    First,
    Plays,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(try_from = "String")]
pub struct Name(String);

impl TryFrom<String> for Name {
    type Error = &'static str;
    fn try_from(name: String) -> Result<Self, Self::Error> {
        if name.chars().count() <= MAX_NAME_CHARS { Ok(Self(name)) } else { Err("too long") }
    }
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(tag = "type", rename_all = "camelCase", deny_unknown_fields)]
pub enum QuizAction {
    Open { game: Game },
    Start {},
    Next {},
    Close {},
    Join { name: Name },
    Leave {},
    Answer { round: u8, choice: u8 },
}

/// What a screen sends. A TV says that it shows the game.
#[derive(Debug, Default, PartialEq, Deserialize)]
#[serde(default, deny_unknown_fields)]
pub struct QuizRequest {
    pub screen: bool,
    pub action: Option<QuizAction>,
}

/// How the main window knows a player. A paired device is the same one after it changed its address.
pub fn player(device: Option<String>, from: IpAddr) -> String {
    device.map_or_else(|| format!("address {from}"), |id| format!("device {id}"))
}

/// Whether a game is on, so phones that ask now and then don't keep the main window busy.
#[derive(Default)]
pub struct Quiz(AtomicBool);

pub type SharedQuiz = Arc<Quiz>;

impl Quiz {
    pub fn ask(&self, player: Option<String>, request: QuizRequest, ask: impl Fn(&RemoteRequest) -> Result<Value, NoAnswer>) -> Result<Value, NoAnswer> {
        let opens = matches!(request.action, Some(QuizAction::Open { .. }));
        self.pass_on(opens, &RemoteRequest::Quiz { player, screen: request.screen, action: request.action }, ask)
    }

    /// Asks the main window, unless nothing is on and this doesn't open it. A karaoke night has one of these too.
    pub fn pass_on(&self, opens: bool, request: &RemoteRequest, ask: impl Fn(&RemoteRequest) -> Result<Value, NoAnswer>) -> Result<Value, NoAnswer> {
        if !opens && !self.0.load(Ordering::SeqCst) {
            return Ok(json!({ "ok": true, "on": false }));
        }
        let answer = ask(request)?;
        // An error is about what someone did, and the game goes on
        if answer["ok"] == true {
            self.0.store(answer["on"] == true, Ordering::SeqCst);
        }
        Ok(answer)
    }
}

/// For the TV window, which only shows the game.
#[tauri::command(async)]
pub fn ask_quiz(app: AppHandle, quiz: State<'_, SharedQuiz>, request: QuizRequest) -> Result<Value, String> {
    quiz.ask(None, request, |r| ask_main_window(&app, r)).map_err(|_| crate::server::NO_ANSWER.to_string())
}

#[tauri::command(async)]
pub fn get_quiz_cover(app: AppHandle, round: u8) -> Option<String> {
    let answer = ask_main_window(&app, &RemoteRequest::QuizCover { round }).ok()?;
    answer.get("cover")?.as_str().map(str::to_string)
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::cell::RefCell;

    #[test]
    fn reads_only_what_belongs_to_the_game() {
        let read = |request: Value| serde_json::from_value::<QuizRequest>(request);
        assert_eq!(read(json!({})).unwrap(), QuizRequest::default());
        for action in [
            json!({ "type": "open", "game": "cover" }),
            json!({ "type": "open", "game": "finish" }),
            json!({ "type": "open", "game": "first" }),
            json!({ "type": "open", "game": "plays" }),
            json!({ "type": "join", "name": "Zoë" }),
            json!({ "type": "answer", "round": 3, "choice": 0 }),
            json!({ "type": "start" }),
        ] {
            let request = read(json!({ "action": action })).unwrap();
            // The main window gets exactly what was checked
            assert_eq!(serde_json::to_value(request.action).unwrap(), action);
        }
        for request in [
            json!({ "player": "device a" }),
            json!({ "action": { "type": "open", "game": "lyrics" } }),
            json!({ "action": { "type": "join", "name": "a".repeat(41) } }),
            json!({ "action": { "type": "join", "name": "a", "player": "device a" } }),
            json!({ "action": { "type": "answer", "round": 1, "choice": -1 } }),
            json!({ "action": { "type": "answer", "round": 1 } }),
            json!({ "action": { "type": "win" } }),
        ] {
            assert!(read(request.clone()).is_err(), "{request}");
        }
    }

    #[test]
    fn leaves_the_main_window_alone_without_a_game() {
        let quiz = Quiz::default();
        let (asked, on) = (RefCell::new(0), RefCell::new(true));
        let ask = |action| {
            let answer = quiz.ask(None, QuizRequest { screen: true, action }, |_| {
                *asked.borrow_mut() += 1;
                Ok(json!({ "ok": true, "on": *on.borrow() }))
            });
            answer.unwrap()["on"] == true
        };
        assert!(!ask(None) && !ask(Some(QuizAction::Start {})) && *asked.borrow() == 0);
        assert!(ask(Some(QuizAction::Open { game: Game::Cover })) && ask(None) && *asked.borrow() == 2);
        // The game ended by itself, or Glint's window started over
        *on.borrow_mut() = false;
        assert!(!ask(None) && !ask(None) && *asked.borrow() == 3);
    }

    #[test]
    fn a_refused_action_does_not_end_the_game() {
        let quiz = Quiz::default();
        quiz.0.store(true, Ordering::SeqCst);
        let refused = quiz.ask(None, QuizRequest::default(), |_| Ok(json!({ "ok": false, "error": "Someone already has that name." })));
        assert_eq!(refused.unwrap()["ok"], false);
        assert!(quiz.0.load(Ordering::SeqCst));
        assert_eq!(quiz.ask(None, QuizRequest::default(), |_| Err(NoAnswer)), Err(NoAnswer));
        assert!(quiz.0.load(Ordering::SeqCst));
    }
}
