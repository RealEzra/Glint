//! Party Jukebox: the code on a TV that lets guests add songs to the queue, without pairing and without anything else.
//! Its secret only opens `/api/guest`, which only knows the requests below. It's never written to disk, and every
//! time the jukebox is turned on there is a new one.

use crate::pairing::{same, short_secret};
use crate::remote::{Id, List, PageSize, RemoteRequest, Search};
use crate::stream::Limit;
use serde::{Deserialize, Serialize};
use serde_json::Value;
use std::collections::HashMap;
use std::net::IpAddr;
use std::sync::{Arc, Mutex, MutexGuard, PoisonError};
use std::time::Instant;
use tauri::{AppHandle, Emitter, State};

/// How many songs come with one answer.
const PAGE: u32 = 50;
const MOST_GUESTS: usize = 200;

/// Everything a guest can ask. Playlists aren't here, since their names can be personal.
#[derive(Debug, PartialEq, Deserialize)]
#[serde(tag = "type", rename_all = "camelCase", deny_unknown_fields)]
pub enum GuestRequest {
    Browse {
        list: GuestList,
        #[serde(default)]
        group: Option<Id>,
        #[serde(default)]
        search: Search,
        offset: u32,
    },
    Add { id: Id },
}

#[derive(Debug, Clone, Copy, PartialEq, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum GuestList {
    Songs,
    Albums,
    Artists,
}

impl GuestRequest {
    /// What the main window is asked for this.
    fn into_remote(self) -> RemoteRequest {
        match self {
            Self::Browse { list, group, search, offset } => {
                let list = match list {
                    GuestList::Songs => List::Songs,
                    GuestList::Albums => List::Albums,
                    GuestList::Artists => List::Artists,
                };
                RemoteRequest::Browse { list, group, search, offset, limit: PageSize::try_from(PAGE).expect("a page size") }
            }
            Self::Add { id } => RemoteRequest::GuestAdd { id },
        }
    }
}

fn pick(from: &Value, fields: &[&str]) -> Value {
    fields.iter().filter_map(|f| Some((f.to_string(), from.get(f)?.clone()))).collect::<serde_json::Map<_, _>>().into()
}

/// Leaves out everything that guests don't need, also what's added to the answers later.
fn for_guests(answer: &Value) -> Value {
    let mut shown = pick(answer, &["ok", "error", "added", "say", "total", "loading"]);
    if let Some(items) = answer["items"].as_array() {
        shown["items"] = items.iter().map(|i| pick(i, &["id", "title", "artist", "durationMs", "name", "detail"])).collect();
    }
    shown
}

#[derive(Debug, PartialEq)]
pub enum NoGuest {
    /// A wrong or old secret, or the jukebox is off. Guests can't tell which.
    Over,
    TooMany,
    TooManySongs,
}

struct Guest {
    requests: Limit,
    songs: Limit,
}

struct Party {
    secret: String,
    guests: HashMap<IpAddr, Guest>,
    /// From all guests together, so they can't keep the main window busy.
    requests: Limit,
}

/// Nobody gets in until the jukebox is turned on.
#[derive(Default)]
pub struct Guests {
    party: Mutex<Option<Party>>,
}

pub type SharedGuests = Arc<Guests>;

/// What a TV needs to show the code.
#[derive(Debug, PartialEq, Serialize)]
pub struct Jukebox {
    on: bool,
    /// The guests' page with the secret after the #, which browsers never send along with a page.
    path: Option<String>,
}

impl Guests {
    fn lock(&self) -> MutexGuard<'_, Option<Party>> {
        self.party.lock().unwrap_or_else(PoisonError::into_inner)
    }

    pub fn jukebox(&self) -> Jukebox {
        let party = self.lock();
        Jukebox { on: party.is_some(), path: party.as_ref().map(|p| format!("/guest#{}", p.secret)) }
    }

    /// Turning it off ends the old code right away. When it's on already, the code stays the same.
    pub fn turn(&self, on: bool) -> Result<Jukebox, String> {
        {
            let mut party = self.lock();
            if !on {
                *party = None;
            } else if party.is_none() {
                *party = Some(Party { secret: short_secret()?, guests: HashMap::new(), requests: Limit::new(100.0, 15.0) });
            }
        }
        Ok(self.jukebox())
    }

    /// Lets one request through, or says why not. A song counts until `give_back`.
    fn enter(&self, secret: &str, from: IpAddr, adds: bool, now: Instant) -> Result<(), NoGuest> {
        let mut party = self.lock();
        let party = party.as_mut().filter(|p| same(&p.secret, secret)).ok_or(NoGuest::Over)?;
        if party.guests.len() >= MOST_GUESTS && !party.guests.contains_key(&from) {
            return Err(NoGuest::TooMany);
        }
        let guest = party.guests.entry(from).or_insert_with(|| Guest {
            requests: Limit::new(30.0, 3.0),
            // Five songs, and then one more every two minutes
            songs: Limit::new(5.0, 1.0 / 120.0),
        });
        if !guest.requests.take(now) || !party.requests.take(now) {
            return Err(NoGuest::TooMany);
        }
        if adds && !guest.songs.take(now) {
            return Err(NoGuest::TooManySongs);
        }
        Ok(())
    }

    /// For a song that wasn't added after all.
    fn give_back(&self, secret: &str, from: IpAddr) {
        if let Some(guest) = self.lock().as_mut().filter(|p| same(&p.secret, secret)).and_then(|p| p.guests.get_mut(&from)) {
            guest.songs.give_back();
        }
    }

    /// Checks a request and answers it with what `ask` gets from the main window.
    pub fn answer<E>(
        &self,
        secret: &str,
        from: IpAddr,
        request: GuestRequest,
        now: Instant,
        ask: impl FnOnce(&RemoteRequest) -> Result<Value, E>,
    ) -> Result<Result<Value, E>, NoGuest> {
        let adds = matches!(request, GuestRequest::Add { .. });
        self.enter(secret, from, adds, now)?;
        let answer = ask(&request.into_remote());
        if adds && !answer.as_ref().is_ok_and(|a| a["added"] == true) {
            self.give_back(secret, from);
        }
        Ok(answer.map(|a| for_guests(&a)))
    }
}

#[tauri::command]
pub fn get_jukebox(guests: State<'_, SharedGuests>) -> Jukebox {
    guests.jukebox()
}

/// The main window keeps the setting, so it hears when the TV window changes it.
#[tauri::command]
pub fn set_jukebox(app: AppHandle, window: tauri::WebviewWindow, guests: State<'_, SharedGuests>, on: bool) -> Result<Jukebox, String> {
    let jukebox = guests.turn(on)?;
    if window.label() != "main" {
        tell_main_window(&app, on);
    }
    Ok(jukebox)
}

pub fn tell_main_window(app: &AppHandle, on: bool) {
    let _ = app.emit_to("main", "glint-jukebox", on);
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;
    use std::time::Duration;

    fn ip(last: u8) -> IpAddr {
        [192, 168, 1, last].into()
    }
    fn add() -> GuestRequest {
        serde_json::from_value(json!({ "type": "add", "id": "ab12-1" })).unwrap()
    }
    fn secret_of(jukebox: &Jukebox) -> String {
        jukebox.path.as_ref().unwrap().strip_prefix("/guest#").unwrap().to_string()
    }

    #[test]
    fn guests_can_only_browse_and_add() {
        let read = |r: &Value| serde_json::from_value::<GuestRequest>(r.clone());
        let browse = read(&json!({ "type": "browse", "list": "albums", "group": "ab12-1", "search": "björk", "offset": 50 })).unwrap();
        let asked = serde_json::to_value(browse.into_remote()).unwrap();
        assert_eq!(asked, json!({ "type": "browse", "list": "albums", "group": "ab12-1", "search": "björk", "offset": 50, "limit": 50 }));
        // Where the song goes isn't up to them
        assert_eq!(serde_json::to_value(add().into_remote()).unwrap(), json!({ "type": "guestAdd", "id": "ab12-1" }));
        for request in [
            json!({ "type": "queue", "offset": 0, "limit": 50 }),
            json!({ "type": "jump", "id": "ab12-1", "index": 0 }),
            json!({ "type": "play", "list": "songs" }),
            json!({ "type": "enqueue", "id": "ab12-1" }),
            json!({ "type": "guestAdd", "id": "ab12-1" }),
            json!({ "type": "add", "id": "ab12-1", "next": true }),
            json!({ "type": "add", "id": "/Music/a.mp3" }),
            json!({ "type": "cover", "id": "ab12-1" }),
            json!({ "type": "stream", "command": "skip", "user": "", "text": "" }),
            json!({ "type": "browse", "list": "playlists", "offset": 0 }),
            json!({ "type": "browse", "list": "songs", "offset": 0, "limit": 100 }),
            json!({ "type": "browse", "list": "songs", "offset": 0, "search": "a".repeat(201) }),
            json!({ "action": "next" }),
            json!(null),
        ] {
            assert!(read(&request).is_err(), "{request}");
        }
    }

    #[test]
    fn guests_only_see_what_they_need() {
        let song = json!({ "id": "a-1", "title": "T", "artist": "A", "durationMs": 1, "cover": "/api/cover?id=a-1", "path": "C:\\Music\\t.mp3" });
        let shown = for_guests(&json!({ "ok": true, "total": 1, "loading": false, "items": [song], "server": "http://nas" }));
        assert_eq!(shown, json!({ "ok": true, "total": 1, "loading": false, "items": [{ "id": "a-1", "title": "T", "artist": "A", "durationMs": 1 }] }));
    }

    #[test]
    fn the_code_works_until_the_jukebox_is_turned_off() {
        let guests = Guests::default();
        let now = Instant::now();
        assert_eq!(guests.jukebox(), Jukebox { on: false, path: None });
        for secret in ["", "nope"] {
            assert_eq!(guests.enter(secret, ip(2), false, now), Err(NoGuest::Over));
        }
        let first = secret_of(&guests.turn(true).unwrap());
        assert_eq!(first.len(), 22);
        // The main window says it again when it starts
        assert_eq!(secret_of(&guests.turn(true).unwrap()), first);
        assert_eq!(guests.enter(&first, ip(2), false, now), Ok(()));
        for secret in ["", "nope", &first[1..], &format!("{first}a")] {
            assert_eq!(guests.enter(secret, ip(2), false, now), Err(NoGuest::Over));
        }
        assert_eq!(guests.turn(false).unwrap(), Jukebox { on: false, path: None });
        assert_eq!(guests.enter(&first, ip(2), false, now), Err(NoGuest::Over));
        let second = secret_of(&guests.turn(true).unwrap());
        assert_ne!(first, second);
        assert_eq!(guests.enter(&first, ip(2), false, now), Err(NoGuest::Over));
        assert_eq!(guests.enter(&second, ip(2), false, now), Ok(()));
    }

    #[test]
    fn each_guest_can_add_a_few_songs_at_a_time() {
        let guests = Guests::default();
        let now = Instant::now();
        let secret = secret_of(&guests.turn(true).unwrap());
        let try_adding = |from: IpAddr, added: bool, now: Instant| {
            guests.answer(&secret, from, add(), now, |_| Ok::<_, ()>(json!({ "ok": true, "added": added }))).map(|a| a.is_ok())
        };
        // Songs that weren't added don't count
        for _ in 0..8 {
            assert_eq!(try_adding(ip(2), false, now), Ok(true));
        }
        for _ in 0..5 {
            assert_eq!(try_adding(ip(2), true, now), Ok(true));
        }
        assert_eq!(try_adding(ip(2), true, now), Err(NoGuest::TooManySongs));
        assert_eq!(guests.enter(&secret, ip(2), false, now), Ok(()));
        assert_eq!(try_adding(ip(3), true, now), Ok(true));
        assert_eq!(try_adding(ip(2), true, now + Duration::from_secs(121)), Ok(true));
        assert_eq!(try_adding(ip(2), true, now + Duration::from_secs(122)), Err(NoGuest::TooManySongs));
    }

    #[test]
    fn guests_cant_keep_the_main_window_busy() {
        let guests = Guests::default();
        let now = Instant::now();
        let secret = secret_of(&guests.turn(true).unwrap());
        let let_in = |from| (0..60).filter(|_| guests.enter(&secret, ip(from), false, now).is_ok()).count();
        assert_eq!((2..7).map(let_in).collect::<Vec<_>>(), [30, 30, 30, 10, 0]);
        assert_eq!(guests.enter(&secret, ip(2), false, now + Duration::from_secs(5)), Ok(()));
    }
}
