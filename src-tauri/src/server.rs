#![cfg_attr(not(desktop), allow(dead_code))]

#[cfg(desktop)]
use crate::{
    control_playback, devtools,
    guests::{self, GuestRequest, NoGuest, SharedGuests},
    host_remote::{self, HostAction, NotDone},
    karaoke::{KaraokeRequest, SharedKaraoke},
    lights::SharedLights,
    overlay::OverlayState,
    pairing::{PairRequest, Refused, SharedPairing},
    quiz::{self, QuizRequest, SharedQuiz},
    remote::{self, NoAnswer, RemoteRequest, StreamCommand},
    stream::{self, NoEntry, Pulses, SharedStreamTools},
    ControlRequest,
};
#[cfg(desktop)]
use std::collections::HashMap;
#[cfg(desktop)]
use std::io::{BufRead, BufReader, Read};
use std::io::Write;
#[cfg(desktop)]
use std::net::{IpAddr, Ipv4Addr, TcpListener};
use std::net::TcpStream;
use std::path::{Component, Path};
#[cfg(desktop)]
use std::sync::{
    atomic::{AtomicBool, Ordering},
    Arc, Condvar, Mutex, PoisonError, RwLock,
};
#[cfg(desktop)]
use std::time::{Duration, Instant};
#[cfg(desktop)]
use tauri::{AppHandle, Emitter};
#[cfg(not(desktop))]
use tauri::AppHandle;

pub const COMPANION_SERVER_PORT: u16 = 4190;

const OBS_HTML: &str = include_str!("obs.html");
const LOOK_GOES_HERE: &str = r#"const LOOK = "";"#;

fn write_response(stream: &mut TcpStream, status: &str, content_type: &str, body: &str) {
    write_bytes_response(stream, status, content_type, "", body.as_bytes());
}

/// `headers` are extra lines, each with its line ending. Nothing is cached unless they say so.
fn write_bytes_response(stream: &mut TcpStream, status: &str, content_type: &str, headers: &str, body: &[u8]) {
    let cache = if headers.contains("Cache-Control:") { "" } else { "Cache-Control: no-store\r\n" };
    let header = format!(
        "HTTP/1.1 {}\r\nContent-Type: {}\r\n{cache}{}Content-Length: {}\r\nConnection: close\r\n\r\n",
        status,
        content_type,
        headers,
        body.len()
    );
    // In pieces, since Windows gives each write as a whole only the time that `SLOWEST_WRITE` allows
    let _ = std::iter::once(header.as_bytes()).chain(body.chunks(32 * 1024)).try_for_each(|part| stream.write_all(part));
    let _ = stream.flush();
}

fn guess_mime(path: &str) -> &'static str {
    if path.ends_with(".html") {
        "text/html; charset=utf-8"
    } else if path.ends_with(".js") || path.ends_with(".mjs") {
        "application/javascript; charset=utf-8"
    } else if path.ends_with(".css") {
        "text/css; charset=utf-8"
    } else if path.ends_with(".svg") {
        "image/svg+xml"
    } else if path.ends_with(".png") {
        "image/png"
    } else if path.ends_with(".ico") {
        "image/x-icon"
    } else if path.ends_with(".json") {
        "application/json; charset=utf-8"
    } else if path.ends_with(".woff2") {
        "font/woff2"
    } else {
        "application/octet-stream"
    }
}

/// A file from a folder that was built before, for `tauri dev`. Released versions only have the files inside them.
fn built_file(folders: [&str; 2], rel: &str) -> Option<(Vec<u8>, String)> {
    // A drive or a network folder would replace the folder it's looked for in
    let stays_inside = !rel.contains([':', '\\']) && Path::new(rel).components().all(|part| matches!(part, Component::Normal(_)));
    if !cfg!(debug_assertions) || !stays_inside {
        return None;
    }
    let path = folders.iter().map(|folder| Path::new(folder).join(rel)).find(|path| path.is_file())?;
    Some((std::fs::read(path).ok()?, guess_mime(rel).to_string()))
}

fn resolve_frontend_asset(app: &AppHandle, req_path: &str) -> Option<(Vec<u8>, String)> {
    let clean = req_path.trim_start_matches('/');
    let rel = if clean.is_empty() { "index.html" } else { clean };
    if rel.contains("..") {
        return None;
    }

    // 1. Production builds: read directly from Tauri's embedded frontendDist assets
    if let Some(asset) = app.asset_resolver().get(rel.to_string()) {
        return Some((asset.bytes, asset.mime_type));
    }

    // 2. Dev builds: fall back to the built ../dist directory on disk if present
    built_file(["../dist", "dist"], rel)
}

/// The name in a `Host` header, without the port.
fn host_name(host: &str) -> &str {
    if host.starts_with('[') {
        return host.split_inclusive(']').next().unwrap_or(host);
    }
    host.split(':').next().unwrap_or(host)
}

/// Whether a request may use the API. Websites can make a browser send requests here, so only Glint's own pages
/// and programs outside a browser, which send no origin, are let in.
fn is_trusted(host: &str, origin: Option<&str>) -> bool {
    let name = host_name(host);
    // A website can point its own domain at this computer, so only names that can't be bought are accepted
    let private_name = name.starts_with('[')
        || name.parse::<std::net::Ipv4Addr>().is_ok()
        || (!name.is_empty() && !name.contains('.'))
        || [".local", ".lan", ".home", ".internal", ".home.arpa", ".localdomain"].iter().any(|s| name.ends_with(s));
    private_name && origin.is_none_or(|o| o.strip_prefix("http://") == Some(host))
}

const PAIR_HTML: &str = include_str!("pair.html");
const GUEST_HTML: &str = include_str!("guest.html");
const DEVICE_COOKIE: &str = "glint_device";

/// A year. Each visit starts it again.
fn device_cookie(token: &str) -> String {
    format!("Set-Cookie: {DEVICE_COOKIE}={token}; Path=/; Max-Age=31536000; HttpOnly; SameSite=Lax\r\n")
}

fn is_page(path: &str) -> bool {
    matches!(path, "/" | "/index.html" | "/obs" | "/deskthing" | "/deskthing/" | "/deskthing/index.html")
}

/// Programs on this computer, like OBS and DeskThing, don't have to pair. The addresses come from the connection
/// itself, and another device can't hold one with this computer's own address.
#[cfg(desktop)]
fn is_this_computer(stream: &TcpStream) -> bool {
    let Ok(from) = stream.peer_addr() else {
        return false;
    };
    let from = from.ip().to_canonical();
    from.is_loopback() || stream.local_addr().is_ok_and(|to| to.ip().to_canonical() == from)
}

/// Whether the page on the other side tells the dev tools about its errors.
#[cfg(desktop)]
fn logs_pages(stream: &TcpStream) -> bool {
    devtools::listens_to_pages() && is_this_computer(stream)
}

/// One value from the address, as it was written.
fn query<'a>(raw_path: &'a str, name: &str) -> Option<&'a str> {
    raw_path.split_once('?')?.1.split('&').find_map(|pair| pair.split_once('=').filter(|(key, _)| *key == name).map(|(_, value)| value))
}

/// The overlay design that the address names.
#[cfg(desktop)]
fn look(server: &Server, raw_path: &str) -> Option<String> {
    server.overlay.read().ok()?.looks.get(query(raw_path, "look")?).cloned()
}

/// Tells an overlay when its design changed. It's left out until the main window has sent the designs.
#[cfg(desktop)]
fn with_look(server: &Server, raw_path: &str, mut json: serde_json::Value) -> serde_json::Value {
    if let Some(look) = look(server, raw_path) {
        json["look"] = look.into();
    }
    json
}

/// The overlay with its design filled in, so it doesn't show another one first.
fn overlay_page(look: Option<String>) -> String {
    // Inside a script, so nothing in it may end that
    let look = serde_json::json!(look.unwrap_or_default()).to_string().replace('<', "\\u003c");
    OBS_HTML.replacen(LOOK_GOES_HERE, &format!("const LOOK = {look};"), 1)
}

#[cfg(desktop)]
struct Server {
    overlay: Arc<RwLock<OverlayState>>,
    pairing: SharedPairing,
    control: Box<dyn Fn(ControlRequest) -> Result<(), String> + Send + Sync>,
    /// A file of the web player.
    asset: Box<dyn Fn(&str) -> Option<(Vec<u8>, String)> + Send + Sync>,
    is_this_computer: fn(&TcpStream) -> bool,
    /// Called while an overlay shows lyrics that Glint hasn't looked up yet.
    lyrics_needed: Box<dyn Fn() + Send + Sync>,
    /// Asks the main window about the queue and the library.
    ask: Box<dyn Fn(&RemoteRequest) -> Result<serde_json::Value, NoAnswer> + Send + Sync>,
    stream_tools: SharedStreamTools,
    guests: SharedGuests,
    /// Called when a TV turned the jukebox on or off.
    jukebox_turned: Box<dyn Fn(bool) + Send + Sync>,
    pulses: Arc<Pulses>,
    /// Turns the lights on or off, or only looks. Nothing when there are none.
    lights: Box<dyn Fn(Option<bool>) -> Result<Option<bool>, String> + Send + Sync>,
    quiz: SharedQuiz,
    karaoke: SharedKaraoke,
}

#[cfg(desktop)]
fn write_error(stream: &mut TcpStream, status: &str, error: &str) {
    write_response(stream, status, "application/json", &serde_json::json!({ "ok": false, "error": error }).to_string());
}

#[cfg(desktop)]
fn write_jukebox(stream: &mut TcpStream, jukebox: guests::Jukebox) {
    write_response(stream, "200 OK", "application/json", &serde_json::json!(jukebox).to_string());
}

#[cfg(desktop)]
pub const NO_ANSWER: &str = "Glint isn't answering. Check that it's open on your computer.";

/// Runs a command from a chat tool and answers with a line to post. Tools often only show the text of a 200 answer,
/// so anything a viewer should read is one.
#[cfg(desktop)]
fn answer_chat(stream: &mut TcpStream, server: &Server, method: &str, raw_path: &str, from_website: bool) {
    let refuse = |stream: &mut TcpStream, status, why| write_response(stream, status, "text/plain; charset=utf-8", why);
    // Opening a link can change the queue, so a page or a preview in this computer's browser must not be able to
    if from_website {
        return refuse(stream, "403 Forbidden", "Websites can't use these links");
    }
    if method != "GET" {
        return refuse(stream, "405 Method Not Allowed", "Open this address with GET");
    }
    let Some(asked) = stream::read_command(raw_path) else {
        return refuse(stream, "404 Not Found", "Glint doesn't know that command");
    };
    match server.stream_tools.enter(&asked.key, (server.is_this_computer)(stream), Instant::now()) {
        Ok(()) => {}
        Err(NoEntry::Off) => return refuse(stream, "403 Forbidden", "Chat commands are off in Glint"),
        Err(NoEntry::OtherComputer) => return refuse(stream, "403 Forbidden", "Only the computer with Glint can use these links"),
        Err(NoEntry::WrongKey) => return refuse(stream, "401 Unauthorized", "Copy this link from Glint again"),
        Err(NoEntry::TooMany) => return refuse(stream, "429 Too Many Requests", "Too many commands. Wait a moment"),
    }
    let answer = if asked.command == StreamCommand::Skip && !server.stream_tools.may_skip() {
        "Skipping songs from chat is off.".to_string()
    } else {
        let request = RemoteRequest::Stream { command: asked.command, user: asked.user, text: asked.text };
        match (server.ask)(&request) {
            Ok(answer) => answer["say"].as_str().or(answer["error"].as_str()).unwrap_or("Something went wrong in Glint.").to_string(),
            Err(NoAnswer) => return refuse(stream, "503 Service Unavailable", "Glint isn't answering"),
        }
    };
    let headers = "X-Content-Type-Options: nosniff\r\n";
    write_bytes_response(stream, "200 OK", "text/plain; charset=utf-8", headers, stream::chat_answer(&answer).as_bytes());
}

/// All that guests can do. Nothing else looks at their secret, so it doesn't open any other address.
#[cfg(desktop)]
fn answer_guest(stream: &mut TcpStream, server: &Server, method: &str, secret: &str, body: &[u8]) {
    if method != "POST" {
        return write_error(stream, "405 Method Not Allowed", "Glint doesn't know that request");
    }
    let Ok(from) = stream.peer_addr() else { return };
    if body.len() > remote::MAX_REQUEST_BYTES {
        return write_error(stream, "413 Content Too Large", "That request is too large");
    }
    let Ok(request) = serde_json::from_slice::<GuestRequest>(body) else {
        return write_error(stream, "403 Forbidden", "Guests can only add songs");
    };
    match server.guests.answer(secret, from.ip().to_canonical(), request, Instant::now(), |r| (server.ask)(r)) {
        Ok(Ok(answer)) => {
            let status = if answer["ok"] == true { "200 OK" } else { "409 Conflict" };
            write_response(stream, status, "application/json", &answer.to_string());
        }
        Ok(Err(NoAnswer)) => write_error(stream, "503 Service Unavailable", "Glint isn't answering. Try again in a moment."),
        Err(NoGuest::Over) => write_error(stream, "401 Unauthorized", "This code doesn't work anymore. Scan the one on the TV again."),
        Err(NoGuest::TooMany) => write_error(stream, "429 Too Many Requests", "That was a bit fast. Try again in a moment."),
        Err(NoGuest::TooManySongs) => write_error(stream, "429 Too Many Requests", "You added a lot of songs. Try again in a few minutes."),
    }
}

/// Song requests and lights, for a device that may. `token` is the device's own, so nobody has these without pairing,
/// also not on this computer or while all devices are let in.
#[cfg(desktop)]
fn answer_host(stream: &mut TcpStream, server: &Server, method: &str, token: Option<&str>, body: &[u8]) {
    let mut may = token.map(|t| server.pairing.may(t)).unwrap_or_default();
    let mut from = token.and_then(|t| server.pairing.device(t)).unwrap_or_default();
    // The Car Thing plays with the effects through DeskThing on this computer, which has no place to pair
    if token.is_none() && method == "POST" && (server.is_this_computer)(stream) {
        may.effects = true;
        from = "this computer".into();
    }
    let done = if method == "GET" {
        host_remote::state(may, &server.ask, &server.lights)
    } else {
        let action = serde_json::from_slice::<HostAction>(body).ok().filter(|_| body.len() <= remote::MAX_REQUEST_BYTES);
        let Some(action) = action else {
            return write_error(stream, "400 Bad Request", "Glint doesn't know that request");
        };
        host_remote::act(may, &from, action, &server.ask, &server.lights)
    };
    match done {
        Ok(state) => write_response(stream, "200 OK", "application/json", &state.to_string()),
        Err(NotDone::NotAllowed) => write_error(stream, "403 Forbidden", "This device isn't allowed to do that. Change it in Glint's settings on your computer."),
        Err(NotDone::NoAnswer) => write_error(stream, "503 Service Unavailable", NO_ANSWER),
        Err(NotDone::Failed(why)) => write_error(stream, "409 Conflict", &why),
    }
}

/// Guess the song. Who plays comes from the pairing, or from the address where every device is let in without it.
#[cfg(desktop)]
fn answer_quiz(stream: &mut TcpStream, server: &Server, token: Option<&str>, body: &[u8]) {
    let Ok(from) = stream.peer_addr() else { return };
    let request = serde_json::from_slice::<QuizRequest>(body).ok().filter(|_| body.len() <= remote::MAX_REQUEST_BYTES);
    let Some(request) = request else {
        return write_error(stream, "400 Bad Request", "Glint doesn't know that request");
    };
    let player = quiz::player(token.and_then(|t| server.pairing.device(t)), from.ip().to_canonical());
    write_game(stream, server.quiz.ask(Some(player), request, &server.ask));
}

/// Karaoke night, in the same way.
#[cfg(desktop)]
fn answer_karaoke(stream: &mut TcpStream, server: &Server, token: Option<&str>, body: &[u8]) {
    let Ok(from) = stream.peer_addr() else { return };
    let request = serde_json::from_slice::<KaraokeRequest>(body).ok().filter(|_| body.len() <= remote::MAX_REQUEST_BYTES);
    let Some(request) = request else {
        return write_error(stream, "400 Bad Request", "Glint doesn't know that request");
    };
    let player = quiz::player(token.and_then(|t| server.pairing.device(t)), from.ip().to_canonical());
    write_game(stream, server.karaoke.ask(Some(player), request, &server.ask));
}

#[cfg(desktop)]
fn write_game(stream: &mut TcpStream, answer: Result<serde_json::Value, NoAnswer>) {
    match answer {
        Ok(answer) => {
            let status = if answer["ok"] == true { "200 OK" } else { "409 Conflict" };
            write_response(stream, status, "application/json", &answer.to_string());
        }
        Err(NoAnswer) => write_error(stream, "503 Service Unavailable", NO_ANSWER),
    }
}

/// How long a request may take to arrive, and one piece of an answer to be taken. Without an end, a device could keep
/// connections open for as long as it likes.
#[cfg(desktop)]
const SLOWEST_REQUEST: Duration = Duration::from_secs(if cfg!(test) { 2 } else { 10 });
#[cfg(desktop)]
const SLOWEST_WRITE: Duration = Duration::from_secs(if cfg!(test) { 1 } else { 15 });

/// Reads a request until its time is up, and gives up sooner when nothing comes.
#[cfg(desktop)]
struct Incoming<'a> {
    stream: &'a TcpStream,
    until: Instant,
}

#[cfg(desktop)]
impl Read for Incoming<'_> {
    fn read(&mut self, buffer: &mut [u8]) -> std::io::Result<usize> {
        let left = self.until.saturating_duration_since(Instant::now());
        if left.is_zero() {
            return Err(std::io::ErrorKind::TimedOut.into());
        }
        self.stream.set_read_timeout(Some(left.min(Duration::from_secs(3))))?;
        self.stream.read(buffer)
    }
}

/// Connections open at the same time, each with a thread of its own: by one other device, by all of them, and by
/// this computer. Browsers open about six, and overlays keep one more each.
#[cfg(desktop)]
const MOST_EACH: usize = 64;
#[cfg(desktop)]
const MOST_NETWORK: usize = 512;
#[cfg(desktop)]
const MOST_THIS_COMPUTER: usize = 256;

/// Counts open connections by address, so one device can't take the room of all others. This computer is `None`.
#[cfg(desktop)]
#[derive(Default)]
struct Open(Mutex<HashMap<Option<IpAddr>, usize>>);

#[cfg(desktop)]
struct Place(Arc<Open>, Option<IpAddr>);

#[cfg(desktop)]
impl Open {
    fn enter(self: &Arc<Self>, from: Option<IpAddr>) -> Option<Place> {
        let mut open = self.0.lock().unwrap_or_else(PoisonError::into_inner);
        let own = open.get(&from).copied().unwrap_or(0);
        let has_room = match from {
            None => own < MOST_THIS_COMPUTER,
            Some(_) => own < MOST_EACH && open.iter().filter(|(from, _)| from.is_some()).map(|(_, n)| n).sum::<usize>() < MOST_NETWORK,
        };
        has_room.then(|| {
            open.insert(from, own + 1);
            Place(Arc::clone(self), from)
        })
    }
}

#[cfg(desktop)]
impl Drop for Place {
    fn drop(&mut self) {
        let mut open = self.0.0.lock().unwrap_or_else(PoisonError::into_inner);
        if let Some(count) = open.get_mut(&self.1) {
            *count -= 1;
            if *count == 0 {
                open.remove(&self.1);
            }
        }
    }
}

/// Who a connection counts for. Nothing when it's already closed again.
#[cfg(desktop)]
fn sender(stream: &TcpStream, server: &Server) -> Option<Option<IpAddr>> {
    let from = stream.peer_addr().ok()?.ip().to_canonical();
    Some((!(server.is_this_computer)(stream)).then_some(from))
}

/// How often an open overlay is checked, which is how Glint notices that it was closed.
#[cfg(desktop)]
const CHECK_OVERLAY: Duration = Duration::from_secs(2);

/// Keeps the connection open and sends a line for each pulse in the music.
#[cfg(desktop)]
fn send_pulses(stream: &mut TcpStream, server: &Server, from: Option<IpAddr>, still_allowed: impl Fn() -> bool) {
    let _ = stream.set_nodelay(true);
    let _ = stream.set_write_timeout(Some(CHECK_OVERLAY));
    let header = "HTTP/1.1 200 OK\r\nContent-Type: text/event-stream\r\nCache-Control: no-store\r\nConnection: close\r\n\r\n: hello\n\n";
    let mut greeted = false;
    let followed = server.pulses.follow(from, CHECK_OVERLAY, |pulse| {
        if !greeted {
            greeted = true;
            if stream.write_all(header.as_bytes()).is_err() {
                return false;
            }
        }
        let line = match pulse {
            Some(strength @ 1..) => format!("data: {strength}\n\n"),
            _ if !still_allowed() => return false,
            _ => ":\n\n".into(),
        };
        stream.write_all(line.as_bytes()).is_ok()
    });
    if !followed {
        write_error(stream, "503 Service Unavailable", "Too many overlays are open");
    }
}

#[cfg(desktop)]
fn handle_connection(mut stream: TcpStream, server: &Server) {
    let _ = stream.set_write_timeout(Some(SLOWEST_WRITE));
    let mut reader = BufReader::new(Incoming { stream: &stream, until: Instant::now() + SLOWEST_REQUEST }.take(128 * 1024));

    let mut request_line = String::new();
    if reader.read_line(&mut request_line).is_err() || request_line.is_empty() {
        return;
    }

    let mut content_length: usize = 0;
    let mut host = String::new();
    let mut origin = None;
    let mut agent = String::new();
    let mut from_page = false;
    let mut from_other_page = false;
    let mut tokens = Vec::new();
    let mut guest = String::new();
    loop {
        let mut line = String::new();
        if reader.read_line(&mut line).is_err() || line.is_empty() {
            // Cut off, so what says that a website sent it can be missing
            return;
        }
        if line.trim_end().is_empty() {
            break;
        }
        if let Some((k, v)) = line.split_once(':') {
            let (k, v) = (k.trim(), v.trim());
            if k.eq_ignore_ascii_case("content-length") {
                content_length = v.parse().unwrap_or(0).min(65536);
            } else if k.eq_ignore_ascii_case("host") {
                host = v.to_ascii_lowercase();
            } else if k.eq_ignore_ascii_case("origin") {
                origin = Some(v.to_ascii_lowercase());
            } else if k.eq_ignore_ascii_case("sec-fetch-site") {
                // "none" is someone opening the address themselves
                from_page |= !v.eq_ignore_ascii_case("none");
                from_other_page |= !["none", "same-origin"].iter().any(|own| v.eq_ignore_ascii_case(own));
            } else if k.eq_ignore_ascii_case("sec-purpose") || k.eq_ignore_ascii_case("purpose") {
                from_page = true;
            } else if k.eq_ignore_ascii_case("user-agent") {
                agent = v.to_string();
            } else if k.eq_ignore_ascii_case("x-glint-guest") {
                guest = v.to_string();
            } else if k.eq_ignore_ascii_case("cookie") {
                let cookies = v.split(';').filter_map(|c| c.trim().split_once('='));
                tokens.extend(cookies.filter(|(name, _)| *name == DEVICE_COOKIE).map(|(_, token)| token.to_string()));
            }
        }
    }
    // Read before any answer, since closing with something unread can lose the answer
    let mut body = vec![0u8; content_length];
    let _ = reader.read_exact(&mut body);

    let mut parts = request_line.split_whitespace();
    let method = parts.next().unwrap_or("GET");
    let raw_path = parts.next().unwrap_or("/");
    let path = raw_path.split('?').next().unwrap_or("/");

    if path.starts_with("/api/") && !is_trusted(&host, origin.as_deref()) {
        write_response(&mut stream, "403 Forbidden", "text/plain; charset=utf-8", "Open Glint by its IP address");
        return;
    }

    if path.starts_with("/api/stream/") {
        return answer_chat(&mut stream, server, method, raw_path, from_page || origin.is_some());
    }

    // Pictures and the like come without an origin, so any website could keep Glint busy with them. Browsers only say
    // this on the computer with Glint. An overlay inside another page still counts as Glint's own.
    if path.starts_with("/api/") && from_other_page {
        return write_error(&mut stream, "403 Forbidden", "Websites can't use Glint");
    }

    if path == "/api/guest" {
        return answer_guest(&mut stream, server, method, &guest, &body);
    }

    let token = tokens.into_iter().find(|t| server.pairing.is_paired(t));
    if (method, path) == ("GET", "/guest") {
        if token.is_some() {
            // It can do more already. The # leaves the secret out of the new address.
            write_bytes_response(&mut stream, "302 Found", "text/plain; charset=utf-8", "Location: /#\r\n", b"");
        } else {
            write_response(&mut stream, "200 OK", "text/html; charset=utf-8", GUEST_HTML);
        }
        return;
    }
    let is_allowed = token.is_some() || (server.is_this_computer)(&stream) || server.pairing.allows_all();

    if (method, path) == ("POST", "/api/pair") {
        let request = serde_json::from_slice::<PairRequest>(&body).unwrap_or_default();
        let from = stream.peer_addr().map(|a| a.ip().to_canonical());
        let result = match (is_allowed, from) {
            // Nothing to do, so this keeps the code for another device
            (true, _) => Ok(None),
            (_, Ok(from)) => server.pairing.pair(&request, from, &agent, Instant::now()).map(Some),
            _ => return,
        };
        let (status, headers, body) = match result {
            Ok(token) => ("200 OK", token.map(|t| device_cookie(&t)).unwrap_or_default(), r#"{"ok":true}"#),
            Err(Refused::Wrong) => ("403 Forbidden", String::new(), r#"{"ok":false,"error":"Wrong or expired code"}"#),
            Err(Refused::TooManyTries) => ("429 Too Many Requests", String::new(), r#"{"ok":false,"error":"Too many wrong codes"}"#),
            Err(Refused::NotSaved) => ("500 Internal Server Error", String::new(), r#"{"ok":false,"error":"Couldn't save this device"}"#),
        };
        write_bytes_response(&mut stream, status, "application/json", &headers, body.as_bytes());
        return;
    }

    if !is_allowed {
        if method == "GET" && is_page(path) {
            write_response(&mut stream, "401 Unauthorized", "text/html; charset=utf-8", PAIR_HTML);
        } else {
            write_response(&mut stream, "401 Unauthorized", "application/json", r#"{"ok":false,"error":"Pair this device first"}"#);
        }
        return;
    }
    let cookie = token.as_ref().filter(|_| is_page(path)).map(|t| device_cookie(t)).unwrap_or_default();

    match (method, path) {
        ("GET", "/api/state") => {
            let json = server
                .overlay
                .read()
                .ok()
                .and_then(|s| serde_json::to_string(&*s.for_screens()).ok())
                .unwrap_or_else(|| "{}".to_string());
            write_response(&mut stream, "200 OK", "application/json", &json);
        }
        ("GET", "/api/overlay") => {
            let now = Instant::now();
            let shows_lyrics = query(raw_path, "lyrics") == Some("1");
            let needed = shows_lyrics && server.overlay.write().is_ok_and(|mut s| s.ask_for_lyrics(now));
            if needed {
                (server.lyrics_needed)();
            }
            let json = server.overlay.read().ok().and_then(|s| serde_json::to_value(s.for_overlay(now)).ok());
            let json = with_look(server, raw_path, json.unwrap_or_else(|| serde_json::json!({})));
            write_response(&mut stream, "200 OK", "application/json", &json.to_string());
        }
        ("GET", "/api/lyrics") => {
            let json = server.overlay.read().map_or_else(|_| "null".into(), |s| s.lyrics.to_string());
            write_response(&mut stream, "200 OK", "application/json", &json);
        }
        ("GET", "/api/requests") => {
            let accent = server.overlay.read().map_or_else(|_| String::new(), |s| s.accent());
            let json = serde_json::json!({ "accentHex": accent, "requests": server.stream_tools.shown_requests() });
            let json = with_look(server, raw_path, json);
            write_response(&mut stream, "200 OK", "application/json", &json.to_string());
        }
        ("GET", "/api/jukebox") => write_jukebox(&mut stream, server.guests.jukebox()),
        ("POST", "/api/jukebox") => {
            let Some(on) = serde_json::from_slice::<serde_json::Value>(&body).ok().and_then(|b| b["on"].as_bool()) else {
                return write_error(&mut stream, "400 Bad Request", "Glint doesn't know that request");
            };
            match server.guests.turn(on) {
                Ok(jukebox) => {
                    (server.jukebox_turned)(on);
                    write_jukebox(&mut stream, jukebox);
                }
                Err(e) => write_error(&mut stream, "500 Internal Server Error", &e),
            }
        }
        ("GET", "/api/pulses") => {
            let Some(from) = sender(&stream, server) else { return };
            send_pulses(&mut stream, server, from, || {
                from.is_none() || server.pairing.allows_all() || token.as_ref().is_some_and(|t| server.pairing.is_paired(t))
            });
        }
        ("POST", "/api/control") => {
            let result = serde_json::from_slice::<ControlRequest>(&body)
                .map_err(|e| e.to_string())
                .and_then(|cmd| {
                    // The window only reads the volume now and then, so the next answer would still have the old one
                    let volume = cmd.volume.filter(|_| cmd.action == "set_volume");
                    (server.control)(cmd)?;
                    if let (Some(volume), Ok(mut overlay)) = (volume, server.overlay.write()) {
                        overlay.volume = Some(volume.min(100));
                    }
                    Ok(())
                });
            match result {
                Ok(()) => write_response(&mut stream, "200 OK", "application/json", r#"{"ok":true}"#),
                Err(e) => {
                    let body = serde_json::json!({ "ok": false, "error": e }).to_string();
                    write_response(&mut stream, "400 Bad Request", "application/json", &body);
                }
            }
        }
        ("POST", "/api/library") => {
            if body.len() > remote::MAX_REQUEST_BYTES {
                return write_error(&mut stream, "413 Content Too Large", "That request is too large");
            }
            let Ok(request) = serde_json::from_slice::<RemoteRequest>(&body) else {
                return write_error(&mut stream, "400 Bad Request", "Glint doesn't know that request");
            };
            match (server.ask)(&request) {
                Ok(answer) => {
                    let status = if answer["ok"] == true { "200 OK" } else { "409 Conflict" };
                    write_response(&mut stream, status, "application/json", &answer.to_string());
                }
                Err(NoAnswer) => write_error(&mut stream, "503 Service Unavailable", NO_ANSWER),
            }
        }
        ("GET" | "POST", "/api/host") => answer_host(&mut stream, server, method, token.as_deref(), &body),
        ("POST", "/api/quiz") => answer_quiz(&mut stream, server, token.as_deref(), &body),
        ("POST", "/api/karaoke") => answer_karaoke(&mut stream, server, token.as_deref(), &body),
        ("GET", "/api/quiz/cover") => {
            let Some(round) = query(raw_path, "round").and_then(|round| round.parse().ok()) else {
                return write_error(&mut stream, "400 Bad Request", "Glint doesn't know that cover");
            };
            match (server.ask)(&RemoteRequest::QuizCover { round }) {
                Ok(answer) => match remote::read_picture(&answer) {
                    Some((kind, bytes)) => write_bytes_response(&mut stream, "200 OK", kind, "X-Content-Type-Options: nosniff\r\n", &bytes),
                    None => write_error(&mut stream, "404 Not Found", "There's no picture for this round"),
                },
                Err(NoAnswer) => write_error(&mut stream, "503 Service Unavailable", NO_ANSWER),
            }
        }
        ("GET", "/api/cover") => {
            let id = raw_path.split_once("?id=").and_then(|(_, id)| remote::Id::try_from(id.to_string()).ok());
            let Some(id) = id else {
                return write_error(&mut stream, "400 Bad Request", "Glint doesn't know that cover");
            };
            match (server.ask)(&RemoteRequest::Cover { id }) {
                Ok(answer) => match remote::read_picture(&answer) {
                    // IDs never mean another song later, so the device can keep it
                    Some((kind, bytes)) => {
                        let headers = "Cache-Control: private, max-age=86400\r\nX-Content-Type-Options: nosniff\r\n";
                        write_bytes_response(&mut stream, "200 OK", kind, headers, &bytes);
                    }
                    None => write_error(&mut stream, "404 Not Found", "This song has no cover"),
                },
                Err(NoAnswer) => write_error(&mut stream, "503 Service Unavailable", NO_ANSWER),
            }
        }
        // Only while the dev tools are on, and only from a page on this computer
        ("POST", "/api/dev-log") if logs_pages(&stream) => {
            if devtools::hear_page(&body) {
                write_response(&mut stream, "200 OK", "application/json", r#"{"ok":true}"#);
            } else {
                write_error(&mut stream, "400 Bad Request", "That isn't a message");
            }
        }
        ("GET", "/obs") => {
            let page = overlay_page(look(server, raw_path));
            let page = if logs_pages(&stream) { devtools::with_page_log(&page) } else { page };
            write_bytes_response(&mut stream, "200 OK", "text/html; charset=utf-8", &cookie, page.as_bytes());
        }
        ("GET", "/deskthing" | "/deskthing/" | "/deskthing/index.html") => {
            // The web player's own small landscape page. Its files are only found from the main address.
            let headers = format!("Location: /?mode=deskthing\r\n{cookie}");
            write_bytes_response(&mut stream, "302 Found", "text/plain; charset=utf-8", &headers, b"");
        }
        ("GET", asset) => {
            if let Some((mut bytes, mime)) = (server.asset)(asset) {
                if matches!(asset, "/" | "/index.html") && logs_pages(&stream) {
                    if let Ok(page) = std::str::from_utf8(&bytes) {
                        bytes = devtools::with_page_log(page).into();
                    }
                }
                write_bytes_response(&mut stream, "200 OK", &mime, &cookie, &bytes);
            } else {
                write_response(&mut stream, "404 Not Found", "text/plain; charset=utf-8", "Not Found");
            }
        }
        _ => {
            write_response(&mut stream, "404 Not Found", "text/plain; charset=utf-8", "Not Found");
        }
    }
}

/// Answers until `stop` says so, which it's only asked after each new connection.
#[cfg(desktop)]
fn serve(listener: TcpListener, server: &Arc<Server>, stop: impl Fn() -> bool) {
    let open = Arc::new(Open::default());
    for stream in listener.incoming() {
        if stop() {
            return;
        }
        let Ok(stream) = stream else { continue };
        let Some(place) = sender(&stream, server).and_then(|from| open.enter(from)) else { continue };
        let server = Arc::clone(server);
        // Without room for another thread only this connection is lost
        let _ = std::thread::Builder::new().spawn(move || {
            let _place = place;
            handle_connection(stream, &server);
        });
    }
}

#[cfg(desktop)]
#[derive(Clone, Debug, Default, PartialEq, serde::Serialize)]
#[serde(tag = "state", content = "reason", rename_all = "camelCase")]
pub enum ServerState {
    #[default]
    Starting,
    Running,
    /// Another program has the port on the network, so phones can't connect.
    ThisComputerOnly,
    PortTaken,
    Failed(String),
}

/// Whether other screens can connect right now, for Settings.
#[cfg(desktop)]
#[derive(Default)]
pub struct ServerStatus {
    state: Mutex<ServerState>,
    retry: AtomicBool,
    retried: Condvar,
}

#[cfg(desktop)]
pub type SharedServerStatus = Arc<ServerStatus>;

#[cfg(desktop)]
impl ServerStatus {
    pub fn get(&self) -> ServerState {
        self.state.lock().unwrap_or_else(PoisonError::into_inner).clone()
    }

    fn set(&self, state: ServerState) {
        *self.state.lock().unwrap_or_else(PoisonError::into_inner) = state;
    }

    /// Opens the port again now, unless everything already works.
    fn retry(&self, port: u16) {
        let state = self.get();
        if matches!(state, ServerState::Starting | ServerState::Running) {
            return;
        }
        self.set(ServerState::Starting);
        self.retry.store(true, Ordering::SeqCst);
        self.retried.notify_all();
        if state == ServerState::ThisComputerOnly {
            // The server only notices with its next connection
            let _ = TcpStream::connect_timeout(&(Ipv4Addr::LOCALHOST, port).into(), Duration::from_secs(1));
        }
    }

    fn wait(&self, longest: Duration) {
        let state = self.state.lock().unwrap_or_else(PoisonError::into_inner);
        let _ = self.retried.wait_timeout_while(state, longest, |_| !self.retry.load(Ordering::SeqCst));
    }
}

/// Phones, tablets and the Car Thing connect to `network`. Without it, programs on this computer still can.
#[cfg(desktop)]
fn open_port(network: Ipv4Addr, port: u16) -> Result<(TcpListener, ServerState), ServerState> {
    use std::io::ErrorKind;
    let error = match TcpListener::bind((network, port)) {
        Ok(listener) => return Ok((listener, ServerState::Running)),
        Err(error) => error,
    };
    if let Ok(listener) = TcpListener::bind((Ipv4Addr::LOCALHOST, port)) {
        return Ok((listener, ServerState::ThisComputerOnly));
    }
    Err(match error.kind() {
        // Windows says this when another program reserved the port
        ErrorKind::AddrInUse | ErrorKind::PermissionDenied => ServerState::PortTaken,
        _ => ServerState::Failed(error.to_string()),
    })
}

/// Serves for as long as Glint runs. While the port is taken, it tries again every few seconds.
#[cfg(desktop)]
fn keep_serving(server: Server, status: &ServerStatus, network: Ipv4Addr, port: u16) {
    let server = Arc::new(server);
    loop {
        status.retry.store(false, Ordering::SeqCst);
        match open_port(network, port) {
            Ok((listener, state)) => {
                status.set(state);
                serve(listener, &server, || status.retry.load(Ordering::SeqCst));
            }
            Err(state) => {
                status.set(state);
                status.wait(Duration::from_secs(5));
            }
        }
    }
}

#[cfg(desktop)]
#[tauri::command]
pub fn get_server_status(status: tauri::State<'_, SharedServerStatus>) -> ServerState {
    status.get()
}

#[cfg(desktop)]
#[tauri::command(async)]
pub fn retry_server(status: tauri::State<'_, SharedServerStatus>) {
    status.retry(COMPANION_SERVER_PORT);
}

/// Hears the same frames as the visualizers, and has the sound captured while an overlay needs them.
#[cfg(desktop)]
fn listen_for_pulses(app: &AppHandle) -> Arc<Pulses> {
    use crate::{audio::{AudioUser, AudioVisualizerFrame}, SharedVisualizer};
    use tauri::{Listener, Manager};
    Arc::new_cyclic(|pulses: &std::sync::Weak<Pulses>| {
        let (app, pulses) = (app.clone(), pulses.clone());
        let mut frames = None;
        Pulses::new(Box::new(move |on| {
            let sound = &app.state::<SharedVisualizer>().0;
            if !on {
                sound.stop(AudioUser::Overlay);
                frames.take().into_iter().for_each(|id| app.unlisten(id));
                return;
            }
            let pulses = pulses.clone();
            frames.get_or_insert_with(|| {
                app.listen_any("audio-visualizer-frame", move |event| {
                    if let (Some(pulses), Ok(frame)) = (pulses.upgrade(), serde_json::from_str::<AudioVisualizerFrame>(event.payload())) {
                        pulses.hear(&frame, Instant::now());
                    }
                })
            });
            // Without sound the overlay just doesn't pulse. The next one that opens tries again.
            let _ = sound.start(app.clone(), AudioUser::Overlay);
        }))
    })
}

#[cfg(desktop)]
pub fn start_companion_server(
    app: AppHandle,
    overlay: Arc<RwLock<OverlayState>>,
    pairing: SharedPairing,
    stream_tools: SharedStreamTools,
    guests: SharedGuests,
    status: SharedServerStatus,
) {
    std::thread::spawn(move || {
        let pulses = listen_for_pulses(&app);
        let quiz = tauri::Manager::state::<SharedQuiz>(&app).inner().clone();
        let karaoke = tauri::Manager::state::<SharedKaraoke>(&app).inner().clone();
        let (assets, window, main, jukebox, lamps) = (app.clone(), app.clone(), app.clone(), app.clone(), app.clone());
        let server = Server {
            overlay,
            pairing,
            control: Box::new(move |cmd| control_playback(&app, cmd)),
            asset: Box::new(move |path| resolve_frontend_asset(&assets, path)),
            is_this_computer,
            lyrics_needed: Box::new(move || {
                let _ = window.emit_to("main", "glint-overlay-lyrics", ());
            }),
            ask: Box::new(move |request| remote::ask_main_window(&main, request)),
            stream_tools,
            guests,
            jukebox_turned: Box::new(move |on| guests::tell_main_window(&jukebox, on)),
            pulses,
            lights: Box::new(move |on| {
                use tauri::Manager;
                // They start a moment after the server
                lamps.try_state::<SharedLights>().map_or(Ok(None), |lights| lights.switch(on))
            }),
            quiz,
            karaoke,
        };
        keep_serving(server, &status, Ipv4Addr::UNSPECIFIED, COMPANION_SERVER_PORT);
    });
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::media::NativeMediaState;
    use crate::pairing::tests::TestPairing;
    use crate::stream::tests::TestTools;
    use std::sync::atomic::AtomicUsize;

    struct TestServer {
        port: u16,
        overlay: Arc<RwLock<OverlayState>>,
        pairing: TestPairing,
        controls: Arc<AtomicUsize>,
        lookups: Arc<AtomicUsize>,
        /// What reached the main window.
        asked: Arc<Mutex<Vec<serde_json::Value>>>,
        tools: TestTools,
        guests: SharedGuests,
        /// What the main window heard about the jukebox.
        turned: Arc<Mutex<Vec<bool>>>,
        pulses: Arc<Pulses>,
        /// Whether the sound is captured.
        listening: Arc<AtomicBool>,
        lights: Arc<AtomicBool>,
    }

    /// A real server on a free port. Tests can only connect from this computer, so `network` treats them as another device.
    fn start(name: &str, network: bool) -> TestServer {
        let listener = TcpListener::bind("127.0.0.1:0").unwrap();
        let port = listener.local_addr().unwrap().port();
        let (test, server) = prepare(name, network, port);
        std::thread::spawn(move || serve(listener, &Arc::new(server), || false));
        test
    }

    fn prepare(name: &str, network: bool, port: u16) -> (TestServer, Server) {
        let asked = Arc::new(Mutex::new(Vec::new()));
        let pairing = TestPairing::new(name);
        let tools = TestTools::new(name);
        let listening = Arc::new(AtomicBool::new(false));
        let pulses = Arc::new(Pulses::new(Box::new({
            let listening = Arc::clone(&listening);
            move |on| listening.store(on, Ordering::SeqCst)
        })));
        let guests = SharedGuests::default();
        let lights = Arc::new(AtomicBool::new(false));
        let turned = Arc::new(Mutex::new(Vec::new()));
        let controls = Arc::new(AtomicUsize::new(0));
        let lookups = Arc::new(AtomicUsize::new(0));
        let mut overlay = OverlayState::default();
        overlay.set_media(NativeMediaState { title: "Secret song".into(), ..Default::default() }, Instant::now());
        overlay.set_lyrics(serde_json::json!({ "title": "Secret song" }));
        let overlay = Arc::new(RwLock::new(overlay));
        let server = Server {
            overlay: Arc::clone(&overlay),
            pairing: Arc::clone(&pairing.0),
            control: Box::new({
                let controls = Arc::clone(&controls);
                move |_| {
                    controls.fetch_add(1, Ordering::SeqCst);
                    Ok(())
                }
            }),
            asset: Box::new(|path| {
                let size = if path == "/large.js" { 30_000_000 } else { 0 };
                Some((format!("{}file {path}", " ".repeat(size)).into_bytes(), "text/plain".into()))
            }),
            is_this_computer: if network { |_| false } else { is_this_computer },
            lyrics_needed: Box::new({
                let lookups = Arc::clone(&lookups);
                move || {
                    lookups.fetch_add(1, Ordering::SeqCst);
                }
            }),
            ask: Box::new({
                let asked = Arc::clone(&asked);
                move |request| {
                    let request = serde_json::to_value(request).unwrap();
                    asked.lock().unwrap().push(request.clone());
                    match request["type"].as_str() {
                        Some("cover") => Ok(serde_json::json!({ "ok": true, "cover": "data:image/png;base64,U2VjcmV0" })),
                        Some("play") => Ok(serde_json::json!({ "ok": false, "error": "Gone" })),
                        Some("jump") => Err(NoAnswer),
                        Some("guestAdd") => Ok(serde_json::json!({ "ok": true, "added": true, "say": "Added it." })),
                        Some("stream") => Ok(serde_json::json!({ "ok": true, "say": "/ban\nSecret song" })),
                        Some("quiz") => Ok(serde_json::json!({ "ok": true, "on": true, "choices": ["Secret song"] })),
                        Some("karaoke") => Ok(serde_json::json!({ "ok": true, "on": true, "list": ["Secret song"] })),
                        Some("quizCover") => Ok(serde_json::json!({ "ok": true, "cover": "data:image/png;base64,U2VjcmV0" })),
                        _ => Ok(serde_json::json!({ "ok": true, "items": ["Secret song"] })),
                    }
                }
            }),
            stream_tools: Arc::clone(&tools.0),
            guests: Arc::clone(&guests),
            jukebox_turned: Box::new({
                let turned = Arc::clone(&turned);
                move |on| turned.lock().unwrap().push(on)
            }),
            pulses: Arc::clone(&pulses),
            lights: Box::new({
                let lights = Arc::clone(&lights);
                move |on| {
                    on.inspect(|on| lights.store(*on, Ordering::SeqCst));
                    Ok(Some(lights.load(Ordering::SeqCst)))
                }
            }),
            quiz: SharedQuiz::default(),
            karaoke: SharedKaraoke::default(),
        };
        (TestServer { port, overlay, pairing, controls, lookups, asked, tools, guests, turned, pulses, listening, lights }, server)
    }

    impl TestServer {
        /// Returns the whole answer as text.
        fn ask(&self, method: &str, path: &str, headers: &str, body: &str) -> String {
            let mut stream = TcpStream::connect(("127.0.0.1", self.port)).unwrap();
            let host = format!("127.0.0.1:{}", self.port);
            write!(stream, "{method} {path} HTTP/1.1\r\nHost: {host}\r\n{headers}Content-Length: {}\r\n\r\n{body}", body.len()).unwrap();
            let mut answer = String::new();
            stream.read_to_string(&mut answer).unwrap();
            answer
        }
        fn get(&self, path: &str, headers: &str) -> String {
            self.ask("GET", path, headers, "")
        }
        fn control(&self, headers: &str) -> String {
            self.ask("POST", "/api/control", headers, r#"{"action":"next"}"#)
        }
        fn pair(&self, body: serde_json::Value) -> String {
            self.ask("POST", "/api/pair", "", &body.to_string())
        }
    }

    #[test]
    fn pages_cant_write_in_a_log_that_nobody_reads() {
        let server = start("http-dev-log", false);
        assert!(server.ask("POST", "/api/dev-log", "", r#"{"level":"error","page":"/","message":"x"}"#).starts_with("HTTP/1.1 404 "));
        assert!(!server.get("/obs", "").contains("/api/dev-log"));
    }

    #[test]
    fn overlays_follow_the_design_their_link_names() {
        let server = start("http-looks", false);
        // Before the main window has sent any, the page starts with the usual one and hears about it later
        assert!(server.get("/obs?look=current", "").contains(LOOK_GOES_HERE));
        assert!(!server.get("/api/overlay?lyrics=0&look=current", "").contains("\"look\""));
        server.overlay.write().unwrap().looks = [("current", "theme=swiss"), ("a-1", "theme=</script>")].map(|(k, v)| (k.into(), v.into())).into();
        assert!(server.get("/obs?look=current", "").contains(r#"const LOOK = "theme=swiss";"#));
        assert!(server.get("/obs?look=a-1", "").contains(r#"const LOOK = "theme=\u003c/script>";"#));
        for path in ["/api/overlay?lyrics=0&look=current", "/api/requests?look=current"] {
            assert!(server.get(path, "").contains(r#""look":"theme=swiss""#), "{path}");
        }
        // Older links have their design in the address, and a deleted preset keeps what it shows
        assert!(server.get("/obs?theme=light", "").contains(LOOK_GOES_HERE));
        for path in ["/api/overlay?lyrics=0", "/api/overlay?lyrics=0&look=gone", "/api/requests"] {
            assert!(!server.get(path, "").contains("\"look\""), "{path}");
        }
    }

    #[test]
    fn screens_hear_the_volume_once_it_is_known_and_right_after_changing_it() {
        let server = start("http-volume", false);
        assert!(!server.get("/api/state", "").contains("volume"));
        server.control("");
        assert!(!server.get("/api/state", "").contains("volume"));
        server.ask("POST", "/api/control", "", r#"{"action":"set_volume","volume":20}"#);
        assert!(server.get("/api/state", "").contains(r#""volume":20"#));
    }

    #[test]
    fn screens_only_hear_about_shuffle_and_repeat_when_the_player_has_them() {
        let server = start("http-play-modes", false);
        let state = server.get("/api/state", "");
        assert!(!state.contains("shuffle") && !state.contains("repeat"));
        {
            let mut overlay = server.overlay.write().unwrap();
            (overlay.shuffle, overlay.repeat) = (Some(false), Some("context".into()));
        }
        assert!(server.get("/api/state", "").contains(r#""shuffle":false,"repeat":"context""#));
        // Not without pairing, and the same goes for changing them
        let unpaired = start("http-play-modes-unpaired", true);
        for action in ["toggle_shuffle", "cycle_repeat"] {
            assert!(unpaired.ask("POST", "/api/control", "", &format!(r#"{{"action":"{action}"}}"#)).starts_with("HTTP/1.1 401 "));
        }
        assert_eq!(unpaired.controls.load(Ordering::SeqCst), 0);
    }

    #[test]
    fn screens_have_surprises_only_when_the_computer_does() {
        let server = start("http-surprises", false);
        assert!(server.get("/api/state", "").contains(r#""surprises":false"#));
        server.overlay.write().unwrap().surprises = true;
        assert!(server.get("/api/state", "").contains(r#""surprises":true"#));
    }

    #[test]
    fn chat_commands_need_to_be_on_and_have_the_key() {
        let server = start("http-chat", false);
        assert!(server.get("/api/stream/song?key=", "").starts_with("HTTP/1.1 403 "));
        let key = server.tools.0.set(true, false, false);
        for path in ["/api/stream/song", "/api/stream/song?key=", "/api/stream/song?key=nope", "/api/stream/song?token=nope"] {
            let answer = server.get(path, "");
            assert!(answer.starts_with("HTTP/1.1 401 ") && !answer.contains("Secret"), "{path}");
        }
        assert!(server.asked.lock().unwrap().is_empty());

        let answer = server.get(&format!("/api/stream/request?key={key}&text=One%20More+Time&user=Bob"), "");
        assert!(answer.starts_with("HTTP/1.1 200 ") && answer.contains("Content-Type: text/plain") && answer.contains("nosniff"));
        // Without the slash that would make it a chat command
        assert!(answer.ends_with("\r\n\r\nban Secret song"), "{answer}");
        let asked = serde_json::json!({ "type": "stream", "command": "request", "user": "Bob", "text": "One More Time" });
        assert_eq!(*server.asked.lock().unwrap(), [asked]);

        // Skipping has a switch of its own
        let skip = format!("/api/stream/skip?key={key}");
        assert!(server.get(&skip, "").ends_with("Skipping songs from chat is off."));
        assert_eq!(server.asked.lock().unwrap().len(), 1);
        server.tools.0.set(true, true, false);
        assert!(server.get(&skip, "").ends_with("ban Secret song"));

        assert!(server.ask("POST", &skip, "", "").starts_with("HTTP/1.1 405 "));
        assert!(server.get(&format!("/api/stream/other?key={key}"), "").starts_with("HTTP/1.1 404 "));
        // Phones can't get at them through the library either
        assert!(server.ask("POST", "/api/library", "", r#"{"type":"stream","command":"skip","user":"","text":""}"#).starts_with("HTTP/1.1 400 "));
        assert_eq!(server.asked.lock().unwrap().len(), 2);
    }

    #[test]
    fn websites_cant_run_chat_commands_even_with_the_key() {
        let server = start("http-chat-website", false);
        let path = format!("/api/stream/request?key={}&text=a&user=b", server.tools.0.set(true, true, true));
        let own = format!("Origin: http://127.0.0.1:{}\r\n", server.port);
        for headers in [
            "Origin: https://example.com\r\n",
            "Origin: null\r\n",
            &own,
            "Sec-Fetch-Site: cross-site\r\n",
            "Sec-Fetch-Site: same-site\r\n",
            "sec-fetch-site: same-origin\r\n",
            "Sec-Fetch-Site: none\r\nSec-Purpose: prefetch;prerender\r\n",
        ] {
            assert!(server.get(&path, headers).starts_with("HTTP/1.1 403 "), "{headers}");
        }
        assert!(server.asked.lock().unwrap().is_empty());
        assert!(server.get(&path, "Sec-Fetch-Site: none\r\n").starts_with("HTTP/1.1 200 "));
    }

    #[test]
    fn chat_commands_stay_on_this_computer_unless_allowed() {
        let server = start("http-chat-network", true);
        let path = format!("/api/stream/song?key={}", server.tools.0.set(true, false, false));
        // Being paired isn't enough
        let link = server.pairing.0.new_link(Instant::now()).unwrap();
        let cookie = cookie_from(&server.pair(serde_json::json!({ "link": link })));
        for headers in ["", &cookie, "X-Forwarded-For: 127.0.0.1\r\n"] {
            assert!(server.get(&path, headers).starts_with("HTTP/1.1 403 "));
        }
        server.tools.0.set(true, false, true);
        assert!(server.get(&path, "").starts_with("HTTP/1.1 200 "));
        assert!(server.get("/api/stream/song?key=nope", &cookie).starts_with("HTTP/1.1 401 "));
        let answers: Vec<_> = (0..25).map(|_| server.get(&path, "")).collect();
        assert!(answers.last().unwrap().starts_with("HTTP/1.1 429 "));
        // The list for overlays follows the usual pairing
        assert!(server.get("/api/requests", "").starts_with("HTTP/1.1 401 "));
        assert!(server.get("/api/requests", &cookie).contains(r#""waiting":[]"#));
    }

    #[test]
    fn overlays_get_pulses_while_they_are_open() {
        let server = start("http-pulses", false);
        assert!(start("http-pulses-unpaired", true).get("/api/pulses", "").starts_with("HTTP/1.1 401 "));
        assert!(server.get("/api/pulses", "Origin: https://example.com\r\n").starts_with("HTTP/1.1 403 "));
        assert!(!server.listening.load(Ordering::SeqCst));

        let mut stream = TcpStream::connect(("127.0.0.1", server.port)).unwrap();
        stream.set_read_timeout(Some(Duration::from_secs(5))).unwrap();
        write!(stream, "GET /api/pulses HTTP/1.1\r\nHost: 127.0.0.1:{}\r\n\r\n", server.port).unwrap();
        let wait = |on: bool| {
            let start = Instant::now();
            while server.listening.load(Ordering::SeqCst) != on {
                assert!(start.elapsed() < Duration::from_secs(8), "never {on}");
                std::thread::sleep(Duration::from_millis(5));
            }
        };
        wait(true);
        let hear = |level: f32| server.pulses.hear(&crate::audio::AudioVisualizerFrame { bands: vec![level; 16], bass: level, energy: level }, Instant::now());
        hear(0.1);
        let sent = Instant::now();
        hear(0.9);
        let mut lines = BufReader::new(&stream).lines().map(Result::unwrap);
        assert_eq!(lines.next().unwrap(), "HTTP/1.1 200 OK");
        assert!(lines.any(|l| l == "Content-Type: text/event-stream"));
        assert!(lines.any(|l| l == "data: 100"));
        assert!(sent.elapsed() < Duration::from_millis(500), "{:?}", sent.elapsed());
        drop(lines);
        drop(stream);
        wait(false);
    }

    #[test]
    fn other_websites_cant_keep_glint_busy_with_pictures() {
        let server = start("http-pictures", false);
        // What Edge sends for <img> and fetch without CORS: no origin
        for site in ["cross-site", "same-site", "Cross-Site"] {
            let headers = format!("Sec-Fetch-Site: {site}\r\nSec-Fetch-Dest: image\r\nSec-Fetch-Mode: no-cors\r\n");
            for path in ["/api/pulses", "/api/overlay?lyrics=1", "/api/state", "/api/cover?id=a"] {
                assert!(server.get(path, &headers).starts_with("HTTP/1.1 403 "), "{site} {path}");
            }
            // A link to the page itself still opens, and so does an overlay inside a page of the streamer's own
            assert!(server.get("/obs", &headers).starts_with("HTTP/1.1 200 "));
        }
        assert!(!server.listening.load(Ordering::SeqCst));
        assert_eq!(server.lookups.load(Ordering::SeqCst), 0);
        // Glint's own pages, an address someone typed, and Node, which only sends the mode
        for headers in ["Sec-Fetch-Site: same-origin\r\n", "Sec-Fetch-Site: none\r\n", "Sec-Fetch-Mode: cors\r\n", ""] {
            assert!(server.get("/api/overlay?lyrics=1", headers).contains("Secret song"), "{headers}");
            assert!(server.control(headers).starts_with("HTTP/1.1 200 "));
        }
        // An address so long that the rest is cut off
        let mut stream = TcpStream::connect(("127.0.0.1", server.port)).unwrap();
        let long = "a".repeat(128 * 1024 - 50);
        let _ = write!(stream, "GET /api/state?{long} HTTP/1.1\r\nHost: 127.0.0.1\r\nSec-Fetch-Site: cross-site\r\n\r\n");
        let mut answer = Vec::new();
        let _ = stream.read_to_end(&mut answer);
        assert!(!String::from_utf8_lossy(&answer).contains("Secret song"));
    }

    #[test]
    fn one_device_cant_take_the_room_of_all_others() {
        let open = Arc::new(Open::default());
        let device = |n: usize| Some(IpAddr::from([192, 168, (n / 250) as u8, (n % 250) as u8]));
        let mut places: Vec<_> = (0..MOST_EACH).map(|_| open.enter(device(0)).unwrap()).collect();
        assert!(open.enter(device(0)).is_none());
        assert!(open.enter(device(1)).is_some());
        drop(places.pop());
        places.push(open.enter(device(0)).unwrap());
        // A big party, with a few connections each
        places.extend((0..MOST_NETWORK - MOST_EACH).map(|n| open.enter(device(1 + n / 4)).unwrap()));
        assert!(open.enter(device(400)).is_none());
        // What the network does never reaches this computer
        let own: Vec<_> = (0..MOST_THIS_COMPUTER).map(|_| open.enter(None).unwrap()).collect();
        assert!(open.enter(None).is_none());
        drop((places, own));
        assert!(open.0.lock().unwrap().is_empty());
    }

    #[test]
    fn slow_connections_end_and_make_room_again() {
        let server = start("http-slow", true);
        server.pairing.0.set_allow_all(true).unwrap();
        let connect = || TcpStream::connect(("127.0.0.1", server.port)).unwrap();
        let start = Instant::now();
        let mut idle: Vec<_> = (0..MOST_EACH).map(|_| connect()).collect();
        let mut last = connect();
        let _ = write!(last, "GET /api/state HTTP/1.1\r\nHost: 127.0.0.1\r\n\r\n");
        let mut answer = Vec::new();
        let _ = last.read_to_end(&mut answer);
        assert!(answer.is_empty() && start.elapsed() < SLOWEST_REQUEST);
        // Even while they keep sending a little
        while start.elapsed() < SLOWEST_REQUEST + Duration::from_millis(500) {
            idle.iter_mut().for_each(|s| drop(s.write_all(b"a")));
            std::thread::sleep(Duration::from_millis(200));
        }
        assert!(server.get("/api/state", "").contains("Secret song"));

        // Asking for something large without ever taking it
        let mut lazy = connect();
        write!(lazy, "GET /large.js HTTP/1.1\r\nHost: 127.0.0.1\r\n\r\n").unwrap();
        // Linux takes a last bit of it twice, and the time starts again after each
        std::thread::sleep(SLOWEST_WRITE * 5);
        let mut taken = Vec::new();
        let _ = lazy.read_to_end(&mut taken);
        assert!(taken.len() < 30_000_000, "{}", taken.len());
        assert!(server.get("/large.js", "").ends_with("file /large.js"));
    }

    #[test]
    fn development_only_serves_files_of_the_built_folder() {
        let folder = std::env::temp_dir().join(format!("glint-built-{}", std::process::id()));
        let built = folder.join("dist");
        std::fs::create_dir_all(built.join("assets")).unwrap();
        std::fs::write(built.join("assets/a.js"), "ok").unwrap();
        std::fs::write(folder.join("secret.json"), "secret").unwrap();
        let read = |rel: &str| built_file([built.to_str().unwrap(), "nowhere"], rel).map(|(bytes, mime)| (String::from_utf8(bytes).unwrap(), mime));
        assert_eq!(read("assets/a.js").unwrap(), ("ok".into(), "application/javascript; charset=utf-8".into()));
        let secret = folder.join("secret.json").to_str().unwrap().to_string();
        assert!(Path::new(&secret).is_file());
        let slashes = secret.replace('\\', "/");
        let no_drive = secret.split_once(':').map_or(secret.clone(), |(_, rest)| rest.to_string());
        for rel in [&secret, &slashes, &no_drive, "../secret.json", "..\\secret.json", "assets/../../secret.json", "\\\\127.0.0.1\\share\\a", "assets", ""] {
            assert!(read(rel).is_none(), "{rel}");
        }
        std::fs::remove_dir_all(folder).unwrap();
    }

    #[test]
    fn many_screens_are_answered_at_once() {
        let server = start("http-many", true);
        server.pairing.0.set_allow_all(true).unwrap();
        std::thread::scope(|scope| {
            for _ in 0..40 {
                scope.spawn(|| (0..10).for_each(|_| assert!(server.get("/api/state", "").contains("Secret song"))));
            }
        });
    }

    #[test]
    fn only_an_overlay_with_lyrics_has_them_looked_up() {
        let server = start("http-overlay", false);
        for path in ["/api/state", "/api/overlay", "/api/overlay?lyrics=0"] {
            assert!(server.get(path, "").contains("Secret song"), "{path}");
        }
        assert_eq!(server.lookups.load(Ordering::SeqCst), 0);
        assert!(server.get("/api/overlay?lyrics=1", "").contains("Secret song"));
        assert_eq!(server.lookups.load(Ordering::SeqCst), 1);
    }

    fn cookie_from(answer: &str) -> String {
        let line = answer.lines().find(|l| l.starts_with("Set-Cookie: ")).expect("a cookie");
        assert!(line.contains("; HttpOnly") && line.contains("; SameSite=Lax"));
        format!("Cookie: other=1; {}\r\n", line["Set-Cookie: ".len()..].split(';').next().unwrap())
    }

    /// The secret in the address that a TV shows.
    fn guest_secret(server: &TestServer) -> String {
        let jukebox = serde_json::json!(server.guests.turn(true).unwrap());
        jukebox["path"].as_str().unwrap().strip_prefix("/guest#").unwrap().to_string()
    }
    fn as_guest(secret: &str) -> String {
        format!("X-Glint-Guest: {secret}\r\n")
    }
    const GUEST_BROWSE: &str = r#"{"type":"browse","list":"songs","offset":0}"#;
    const GUEST_ADD: &str = r#"{"type":"add","id":"a-1"}"#;

    #[test]
    fn guests_can_browse_and_add_songs() {
        let server = start("http-guest", true);
        let guest = as_guest(&guest_secret(&server));
        assert!(server.get("/guest", "").starts_with("HTTP/1.1 200 "));
        assert!(server.ask("POST", "/api/guest", &guest, GUEST_BROWSE).starts_with("HTTP/1.1 200 "));
        assert!(server.ask("POST", "/api/guest", &guest, GUEST_ADD).contains(r#""added":true"#));
        let asked = [
            serde_json::json!({ "type": "browse", "list": "songs", "group": null, "search": "", "offset": 0, "limit": 50 }),
            serde_json::json!({ "type": "guestAdd", "id": "a-1" }),
        ];
        assert_eq!(*server.asked.lock().unwrap(), asked);
        for _ in 0..4 {
            assert!(server.ask("POST", "/api/guest", &guest, GUEST_ADD).starts_with("HTTP/1.1 200 "));
        }
        assert!(server.ask("POST", "/api/guest", &guest, GUEST_ADD).starts_with("HTTP/1.1 429 "));
        assert_eq!(server.asked.lock().unwrap().len(), 6);
    }

    #[test]
    fn a_guest_secret_opens_nothing_else() {
        let server = start("http-guest-only", true);
        let secret = guest_secret(&server);
        server.tools.0.set(true, true, true);
        // Wherever a guest puts the secret, it isn't a paired device, a chat key or a pairing code
        let all = format!("{}Cookie: glint_device={secret}; glint_guest={secret}\r\nAuthorization: Bearer {secret}\r\n", as_guest(&secret));
        for path in [
            "/", "/index.html", "/obs", "/deskthing/", "/assets/index.js", "/api/state", "/api/overlay?lyrics=1", "/api/lyrics", "/api/requests",
            "/api/pulses", "/api/cover?id=a-1", "/api/library", "/api/control", "/api/jukebox", "/api/guest/", "/api/guest/state", "/api/added-later",
        ] {
            for method in ["GET", "POST", "PUT", "DELETE"] {
                for address in [path.to_string(), format!("{path}{}key={secret}", if path.contains('?') { '&' } else { '?' })] {
                    let answer = server.ask(method, &address, &all, r#"{"on":false,"action":"next","type":"play","list":"songs"}"#);
                    assert!(answer.starts_with("HTTP/1.1 401 "), "{method} {address}: {answer}");
                    assert!(!answer.contains("Secret song") && !answer.contains("file "), "{method} {address}");
                }
            }
        }
        assert!(server.get(&format!("/api/stream/skip?key={secret}"), &all).starts_with("HTTP/1.1 401 "));
        for body in [serde_json::json!({ "link": secret }), serde_json::json!({ "code": secret })] {
            let answer = server.ask("POST", "/api/pair", &all, &body.to_string());
            assert!(answer.starts_with("HTTP/1.1 403 ") && !answer.contains("Set-Cookie"), "{answer}");
        }
        for body in [
            QUEUE,
            r#"{"type":"play","list":"songs"}"#,
            r#"{"type":"jump","id":"a-1","index":0}"#,
            r#"{"type":"enqueue","id":"a-1","next":true}"#,
            r#"{"type":"cover","id":"a-1"}"#,
            r#"{"type":"stream","command":"skip","user":"","text":""}"#,
            r#"{"type":"browse","list":"playlists","offset":0}"#,
            r#"{"action":"set_volume","volume":100}"#,
            "not json",
            "",
        ] {
            assert!(server.ask("POST", "/api/guest", &all, body).starts_with("HTTP/1.1 403 "), "{body}");
        }
        for method in ["GET", "PUT", "DELETE"] {
            assert!(server.ask(method, "/api/guest", &all, GUEST_ADD).starts_with("HTTP/1.1 405 "));
        }
        // Not from a website either
        let website = format!("{all}Origin: http://example.com\r\n");
        assert!(server.ask("POST", "/api/guest", &website, GUEST_ADD).starts_with("HTTP/1.1 403 "));
        assert!(server.asked.lock().unwrap().is_empty() && server.turned.lock().unwrap().is_empty());
        assert_eq!(server.controls.load(Ordering::SeqCst), 0);
    }

    #[test]
    fn guests_need_the_code_that_is_on_the_tv_now() {
        // Even where everything else is open
        for network in [true, false] {
            let server = start(&format!("http-guest-code-{network}"), network);
            let refused = |headers: &str| {
                [GUEST_BROWSE, GUEST_ADD].iter().all(|body| server.ask("POST", "/api/guest", headers, body).starts_with("HTTP/1.1 401 "))
            };
            assert!(refused("") && refused(&as_guest("")) && refused(&as_guest("nope")));
            let first = as_guest(&guest_secret(&server));
            assert!(refused("") && refused(&as_guest("")) && refused(&as_guest("nope")));
            assert!(server.ask("POST", "/api/guest", &first, GUEST_BROWSE).starts_with("HTTP/1.1 200 "));
            server.guests.turn(false).unwrap();
            assert!(refused(&first));
            let second = as_guest(&guest_secret(&server));
            assert!(refused(&first));
            assert!(server.ask("POST", "/api/guest", &second, GUEST_BROWSE).starts_with("HTTP/1.1 200 "));
            assert_eq!(server.asked.lock().unwrap().len(), 2);
        }
    }

    #[test]
    fn paired_devices_keep_full_access_and_turn_the_jukebox_on() {
        let server = start("http-jukebox", true);
        let link = server.pairing.0.new_link(Instant::now()).unwrap();
        let cookie = cookie_from(&server.pair(serde_json::json!({ "link": link })));
        assert!(server.get("/api/jukebox", &cookie).ends_with(r#"{"on":false,"path":null}"#));
        let on = server.ask("POST", "/api/jukebox", &cookie, r#"{"on":true}"#);
        let secret = on.split_once("/guest#").unwrap().1.split('"').next().unwrap().to_string();
        assert!(server.get("/api/jukebox", &cookie).contains(&secret));
        assert!(server.ask("POST", "/api/guest", &as_guest(&secret), GUEST_ADD).starts_with("HTTP/1.1 200 "));

        // Scanning the code opens the whole player there, and it stays paired
        let scanned = server.get("/guest", &cookie);
        assert!(scanned.starts_with("HTTP/1.1 302 ") && scanned.contains("Location: /#\r\n"));
        assert!(server.control(&format!("{cookie}{}", as_guest(&secret))).starts_with("HTTP/1.1 200 "));

        assert!(server.ask("POST", "/api/jukebox", &cookie, r#"{"on":"no"}"#).starts_with("HTTP/1.1 400 "));
        assert!(server.ask("POST", "/api/jukebox", &cookie, r#"{"on":false}"#).contains(r#""on":false"#));
        assert!(server.ask("POST", "/api/guest", &as_guest(&secret), GUEST_ADD).starts_with("HTTP/1.1 401 "));
        assert_eq!(*server.turned.lock().unwrap(), [true, false]);
        // Nothing else that screens read has the secret
        let secret = guest_secret(&server);
        for path in ["/", "/api/state", "/api/overlay?lyrics=1", "/api/requests", "/api/lyrics", "/obs"] {
            assert!(!server.get(path, &cookie).contains(&secret), "{path}");
        }
    }

    #[test]
    fn unpaired_devices_only_get_the_pairing_page() {
        let server = start("http-unpaired", true);
        for path in ["/", "/index.html", "/obs?layout=vinyl", "/deskthing", "/deskthing/", "/?mode=obs"] {
            let answer = server.get(path, "");
            assert!(answer.starts_with("HTTP/1.1 401 ") && answer.contains("Pair this device with Glint"), "{path}");
        }
        for path in ["/api/state", "/api/overlay?lyrics=1", "/api/lyrics", "/api/other", "/assets/index.js", "/deskthing/assets/index.js", "//", "/obs/"] {
            for headers in ["", "Cookie: glint_device=\r\n", "Cookie: glint_device=nope\r\n", "X-Forwarded-For: 127.0.0.1\r\n"] {
                let answer = server.get(path, headers);
                assert!(answer.starts_with("HTTP/1.1 401 "), "{path}");
                assert!(!answer.contains("Secret song") && !answer.contains("file "), "{path}");
            }
        }
        assert!(server.control("").starts_with("HTTP/1.1 401 "));
        assert_eq!(server.controls.load(Ordering::SeqCst), 0);
    }

    const QUEUE: &str = r#"{"type":"queue","offset":0,"limit":50}"#;

    #[test]
    fn unpaired_devices_get_nothing_from_the_library() {
        let server = start("http-library-unpaired", true);
        for headers in ["", "Cookie: glint_device=\r\n", "Cookie: glint_device=nope\r\n", "X-Forwarded-For: 127.0.0.1\r\n"] {
            let requests = [
                QUEUE,
                r#"{"type":"browse","list":"songs","offset":0,"limit":50}"#,
                r#"{"type":"play","list":"songs"}"#,
                r#"{"type":"jump","id":"a","index":0}"#,
                "not json",
            ];
            let mut answers = requests.map(|body| server.ask("POST", "/api/library", headers, body)).to_vec();
            answers.push(server.get("/api/cover?id=a", headers));
            for answer in answers {
                assert!(answer.starts_with("HTTP/1.1 401 ") && !answer.contains("Secret"), "{answer}");
            }
        }
        // Websites, even in the browser of a device that may connect
        let local = start("http-library-website", false);
        for headers in ["Origin: http://example.com\r\n", "Origin: null\r\n"] {
            assert!(local.ask("POST", "/api/library", headers, QUEUE).starts_with("HTTP/1.1 403 "));
            assert!(local.get("/api/cover?id=a", headers).starts_with("HTTP/1.1 403 "));
        }
        // Nothing reached the main window
        assert!(server.asked.lock().unwrap().is_empty() && local.asked.lock().unwrap().is_empty());
    }

    #[test]
    fn paired_devices_use_the_library_until_removed() {
        let server = start("http-library", true);
        let link = server.pairing.0.new_link(Instant::now()).unwrap();
        let cookie = cookie_from(&server.pair(serde_json::json!({ "link": link })));
        let library = |body: &str| server.ask("POST", "/api/library", &cookie, body);

        let answer = library(QUEUE);
        assert!(answer.starts_with("HTTP/1.1 200 ") && answer.contains("Secret song"));
        assert_eq!(server.asked.lock().unwrap()[0]["limit"], 50);
        assert!(library(r#"{"type":"play","list":"songs"}"#).starts_with("HTTP/1.1 409 "));
        assert!(library(r#"{"type":"jump","id":"a","index":0}"#).starts_with("HTTP/1.1 503 "));
        let cover = server.get("/api/cover?id=ab-1", &cookie);
        assert!(cover.starts_with("HTTP/1.1 200 ") && cover.contains("image/png") && cover.ends_with("Secret"));
        assert!(cover.contains("private, max-age") && !cover.contains("no-store"));

        // Bad requests never reach the main window
        let asked = server.asked.lock().unwrap().len();
        for body in ["", "[]", r#"{"type":"cover","id":"a"}"#, r#"{"type":"play","list":"songs","id":"/a.mp3"}"#] {
            assert!(library(body).starts_with("HTTP/1.1 400 "), "{body}");
        }
        assert!(library(&" ".repeat(5000)).starts_with("HTTP/1.1 413 "));
        for id in ["", "?id=", "?id=../a", "?id=%2Fetc%2Fpasswd", "?path=/etc/passwd", "?id=a&b=c"] {
            assert!(server.get(&format!("/api/cover{id}"), &cookie).starts_with("HTTP/1.1 400 "), "{id}");
        }
        assert_eq!(server.asked.lock().unwrap().len(), asked);

        server.pairing.0.remove(None).unwrap();
        assert!(library(QUEUE).starts_with("HTTP/1.1 401 "));
        assert!(server.get("/api/cover?id=ab-1", &cookie).starts_with("HTTP/1.1 401 "));
        assert_eq!(server.asked.lock().unwrap().len(), asked);
    }

    #[test]
    fn only_devices_with_the_permission_approve_requests_or_change_the_lights() {
        let server = start("http-host", true);
        let (get, post) = (|headers: &str| server.get("/api/host", headers), |headers: &str, body: &str| server.ask("POST", "/api/host", headers, body));
        let (approve, light) = (r#"{"type":"answer","id":"ab-1","accept":true}"#, r#"{"type":"lights","on":true}"#);
        let (play, cut) = (r#"{"type":"effects","hands":{"touch":{"x":-40,"y":25},"build":true,"pad":{"pad":7,"tap":12,"down":true}}}"#, r#"{"type":"cutPads"}"#);
        let asked = || std::mem::take(&mut *server.asked.lock().unwrap());
        // Not paired, also not with a guest's code
        let guest = as_guest(&guest_secret(&server));
        for headers in ["", &guest] {
            assert!(get(headers).starts_with("HTTP/1.1 401 ") && post(headers, light).starts_with("HTTP/1.1 401 "));
            assert!(post(headers, play).starts_with("HTTP/1.1 401 "));
        }
        let link = server.pairing.0.new_link(Instant::now()).unwrap();
        let cookie = cookie_from(&server.pair(serde_json::json!({ "link": link })));
        // Paired, but nobody allowed it
        assert!(get(&cookie).ends_with(r#"{"effects":false,"lights":null,"ok":true,"requests":null}"#), "{}", get(&cookie));
        for body in [approve, light, play, cut] {
            assert!(post(&cookie, body).starts_with("HTTP/1.1 403 "));
        }
        assert!(asked().is_empty() && !server.lights.load(Ordering::SeqCst));

        let id = server.pairing.0.info(Instant::now()).unwrap();
        let id = serde_json::to_value(id).unwrap()["devices"][0]["id"].as_str().unwrap().to_string();
        let allow = |requests, lights| server.pairing.0.set_may(&id, crate::pairing::May { requests, lights, effects: false }).unwrap();
        // One doesn't come with the other
        allow(true, false);
        assert!(post(&cookie, light).starts_with("HTTP/1.1 403 ") && !server.lights.load(Ordering::SeqCst));
        assert!(asked().is_empty());
        let answer = post(&cookie, approve);
        assert!(answer.starts_with("HTTP/1.1 200 ") && answer.contains(r#""lights":null"#) && answer.contains("Secret song"));
        assert_eq!(asked(), [serde_json::json!({ "type": "answerRequest", "id": "ab-1", "accept": true }), serde_json::json!({ "type": "requests" })]);
        allow(false, true);
        assert!(post(&cookie, approve).starts_with("HTTP/1.1 403 "));
        assert!(post(&cookie, light).ends_with(r#"{"effects":false,"lights":{"on":true},"ok":true,"requests":null}"#));
        assert!(server.lights.load(Ordering::SeqCst) && asked().is_empty());
        for body in [play, cut] {
            assert!(post(&cookie, body).starts_with("HTTP/1.1 403 "));
        }
        // The effects pad doesn't bring the others, and the computer hears which phone it is
        server.pairing.0.set_may(&id, crate::pairing::May { effects: true, ..Default::default() }).unwrap();
        for body in [approve, light] {
            assert!(post(&cookie, body).starts_with("HTTP/1.1 403 "));
        }
        assert!(get(&cookie).contains(r#""effects":true"#) && asked().is_empty());
        assert!(post(&cookie, play).starts_with("HTTP/1.1 200 ") && post(&cookie, cut).starts_with("HTTP/1.1 200 "));
        let hands = serde_json::json!({ "touch": { "x": -40, "y": 25 }, "build": true, "pad": { "pad": 7, "tap": 12, "down": true } });
        assert_eq!(asked(), [serde_json::json!({ "type": "effects", "from": id, "hands": hands }), serde_json::json!({ "type": "cutPads" })]);
        for body in [
            r#"{"type":"effects","hands":{"touch":{"x":101,"y":0},"build":false,"pad":null}}"#,
            r#"{"type":"effects","hands":{"touch":{"x":0,"y":-1},"build":false,"pad":null}}"#,
            r#"{"type":"effects","hands":{"touch":null,"build":false,"pad":{"pad":8,"tap":1,"down":true}}}"#,
            r#"{"type":"effects","hands":{"touch":null,"build":false,"pad":null,"tempo":4}}"#,
            r#"{"type":"effects","from":"x","hands":{"touch":null,"build":false,"pad":null}}"#,
            r#"{"type":"effects"}"#,
        ] {
            assert!(post(&cookie, body).starts_with("HTTP/1.1 400 "), "{body}");
        }
        assert!(asked().is_empty());

        // The usual address for phones doesn't take them, and nothing else gets through here
        for body in [r#"{"type":"requests"}"#, r#"{"type":"answerRequest","id":"ab-1","accept":true}"#] {
            assert!(server.ask("POST", "/api/library", &cookie, body).starts_with("HTTP/1.1 400 "));
        }
        for body in [r#"{"type":"lights","on":true,"brightness":1}"#, r#"{"type":"lights"}"#, r#"{"type":"answer","id":"../a","accept":true}"#, r#"{"type":"mode"}"#, "x"] {
            assert!(post(&cookie, body).starts_with("HTTP/1.1 400 "), "{body}");
        }
        let website = format!("{cookie}Origin: https://example.com\r\n");
        assert!(post(&website, light).starts_with("HTTP/1.1 403 "));
        // Taken back, and with everyone let in: a device without a name of its own still may nothing
        allow(false, false);
        assert!(post(&cookie, light).starts_with("HTTP/1.1 403 "));
        server.pairing.0.set_allow_all(true).unwrap();
        assert!(post("", light).starts_with("HTTP/1.1 403 ") && get("").contains(r#""lights":null"#));
        assert!(asked().is_empty());
    }

    #[test]
    fn a_program_on_this_computer_only_gets_the_effects() {
        let (local, remote) = (start("http-host-local", false), start("http-host-remote", true));
        remote.pairing.0.set_allow_all(true).unwrap();
        let dial = r#"{"type":"effects","hands":{"touch":{"x":-40,"y":null},"build":false,"loop":true,"pad":null}}"#;
        assert!(local.ask("POST", "/api/host", "", dial).starts_with("HTTP/1.1 200 "));
        let hands = serde_json::json!({ "touch": { "x": -40, "y": null }, "build": false, "loop": true, "pad": null });
        assert_eq!(*local.asked.lock().unwrap(), [serde_json::json!({ "type": "effects", "from": "this computer", "hands": hands })]);
        for body in [r#"{"type":"answer","id":"ab-1","accept":true}"#, r#"{"type":"lights","on":true}"#] {
            assert!(local.ask("POST", "/api/host", "", body).starts_with("HTTP/1.1 403 "));
        }
        for website in ["Origin: https://example.com\r\n", "Sec-Fetch-Site: cross-site\r\n"] {
            assert!(local.ask("POST", "/api/host", website, dial).starts_with("HTTP/1.1 403 "));
        }
        assert_eq!(local.asked.lock().unwrap().len(), 1);
        // Another device doesn't, also when every device is let in without pairing
        assert!(remote.ask("POST", "/api/host", "", dial).starts_with("HTTP/1.1 403 "));
        assert!(remote.asked.lock().unwrap().is_empty());
    }

    #[test]
    fn only_devices_that_were_let_in_play_and_never_for_each_other() {
        let server = start("http-quiz", true);
        let post = |headers: &str, body: &str| server.ask("POST", "/api/quiz", headers, body);
        let asked = || std::mem::take(&mut *server.asked.lock().unwrap());
        let (open, join) = (r#"{"screen":true,"action":{"type":"open","game":"cover"}}"#, r#"{"action":{"type":"join","name":"Ann"}}"#);
        let guest = as_guest(&guest_secret(&server));
        for headers in ["", &guest] {
            assert!(post(headers, open).starts_with("HTTP/1.1 401 ") && post(headers, join).starts_with("HTTP/1.1 401 "));
            assert!(server.get("/api/quiz/cover?round=1", headers).starts_with("HTTP/1.1 401 "));
        }
        let paired = || {
            let link = server.pairing.0.new_link(Instant::now()).unwrap();
            cookie_from(&server.pair(serde_json::json!({ "link": link })))
        };
        let (tv, phone) = (paired(), paired());
        // Without a game nothing reaches the main window
        assert!(post(&phone, join).ends_with(r#"{"ok":true,"on":false}"#) && asked().is_empty());
        assert!(post(&tv, open).contains("Secret song"));
        assert!(post(&phone, join).starts_with("HTTP/1.1 200 ") && post(&phone, "{}").starts_with("HTTP/1.1 200 "));
        let players: Vec<_> = asked().iter().map(|r| r["player"].as_str().unwrap().to_string()).collect();
        assert!(players[0] != players[1] && players[1] == players[2] && players.iter().all(|p| p.starts_with("device ")));

        // The usual address for phones doesn't take it, also not with another player's name
        for body in [r#"{"type":"quiz","player":"device a","screen":false,"action":null}"#, r#"{"type":"quizCover","round":1}"#] {
            assert!(server.ask("POST", "/api/library", &phone, body).starts_with("HTTP/1.1 400 "));
        }
        for body in [r#"{"player":"device a"}"#, r#"{"action":{"type":"answer","round":1,"choice":300}}"#, "x"] {
            assert!(post(&phone, body).starts_with("HTTP/1.1 400 "), "{body}");
        }
        assert!(post(&format!("{phone}Origin: https://example.com\r\n"), join).starts_with("HTTP/1.1 403 "));
        assert!(asked().is_empty());
        let cover = server.get("/api/quiz/cover?round=1", &phone);
        assert!(cover.contains("image/png") && cover.contains("no-store") && cover.ends_with("Secret"));
        assert!(server.get("/api/quiz/cover?round=x", &phone).starts_with("HTTP/1.1 400 "));
        // Everyone is let in: such a device is known by its address
        server.pairing.0.set_allow_all(true).unwrap();
        asked();
        post("", join);
        assert_eq!(asked()[0]["player"], "address 127.0.0.1");
    }

    #[test]
    fn only_devices_that_were_let_in_sing_and_never_for_each_other() {
        let server = start("http-karaoke", true);
        let post = |headers: &str, body: &str| server.ask("POST", "/api/karaoke", headers, body);
        let asked = || std::mem::take(&mut *server.asked.lock().unwrap());
        let (open, sing) = (r#"{"screen":true,"action":{"type":"open"}}"#, r#"{"action":{"type":"sing","song":"a-1","key":1}}"#);
        let guest = as_guest(&guest_secret(&server));
        for headers in ["", &guest] {
            assert!(post(headers, open).starts_with("HTTP/1.1 401 ") && post(headers, sing).starts_with("HTTP/1.1 401 "));
        }
        let paired = || {
            let link = server.pairing.0.new_link(Instant::now()).unwrap();
            cookie_from(&server.pair(serde_json::json!({ "link": link })))
        };
        let (tv, phone) = (paired(), paired());
        // Without a karaoke night nothing reaches the main window, also not while a quiz is on
        assert!(server.ask("POST", "/api/quiz", &tv, r#"{"screen":true,"action":{"type":"open","game":"cover"}}"#).contains("Secret song"));
        asked();
        assert!(post(&phone, sing).ends_with(r#"{"ok":true,"on":false}"#) && asked().is_empty());
        assert!(post(&tv, open).contains("Secret song") && post(&phone, sing).starts_with("HTTP/1.1 200 "));
        let players: Vec<_> = asked().iter().map(|r| r["player"].as_str().unwrap().to_string()).collect();
        assert!(players[0] != players[1] && players.iter().all(|p| p.starts_with("device ")));
        assert!(server.ask("POST", "/api/library", &phone, r#"{"type":"karaoke","player":"device a","screen":false,"action":null}"#).starts_with("HTTP/1.1 400 "));
        for body in [r#"{"player":"device a"}"#, r#"{"action":{"type":"clap","times":500}}"#, "x"] {
            assert!(post(&phone, body).starts_with("HTTP/1.1 400 "), "{body}");
        }
        assert!(post(&format!("{phone}Origin: https://example.com\r\n"), sing).starts_with("HTTP/1.1 403 "));
        assert!(asked().is_empty());
    }

    fn wait_for(status: &ServerStatus, wanted: ServerState) {
        let start = Instant::now();
        while status.get() != wanted {
            assert!(start.elapsed() < Duration::from_secs(4), "still {:?}", status.get());
            std::thread::sleep(Duration::from_millis(10));
        }
    }

    #[test]
    fn says_when_the_port_is_taken_and_recovers() {
        let other = TcpListener::bind("127.0.0.1:0").unwrap();
        let port = other.local_addr().unwrap().port();
        let (test, server) = prepare("http-port", false, port);
        let status = SharedServerStatus::default();
        let shared = Arc::clone(&status);
        // Only this computer's own address, so the test never opens a port on the network
        std::thread::spawn(move || keep_serving(server, &shared, Ipv4Addr::LOCALHOST, port));
        wait_for(&status, ServerState::PortTaken);
        drop(other);
        status.retry(port);
        wait_for(&status, ServerState::Running);
        assert!(test.get("/api/state", "").contains("Secret song"));

        // The same when only the network's address was taken
        status.set(ServerState::ThisComputerOnly);
        status.retry(port);
        wait_for(&status, ServerState::Running);
        assert!(test.get("/api/state", "").contains("Secret song"));
    }

    #[test]
    fn tells_settings_how_the_server_is_doing() {
        let sent = |state: ServerState| serde_json::to_value(state).unwrap();
        assert_eq!(sent(ServerState::ThisComputerOnly), serde_json::json!({ "state": "thisComputerOnly" }));
        assert_eq!(sent(ServerState::Failed("No network".into())), serde_json::json!({ "state": "failed", "reason": "No network" }));
    }

    #[test]
    fn a_device_pairs_and_can_be_removed() {
        let server = start("http-paired", true);
        let link = server.pairing.0.new_link(Instant::now()).unwrap();
        let answer = server.pair(serde_json::json!({ "link": link }));
        assert!(answer.starts_with("HTTP/1.1 200 "));
        let cookie = cookie_from(&answer);

        assert!(server.get("/api/state", &cookie).contains("Secret song"));
        assert!(server.get("/api/lyrics", &cookie).contains("Secret song"));
        assert!(server.get("/assets/index.js", &cookie).contains("file /assets/index.js"));
        assert!(server.control(&cookie).starts_with("HTTP/1.1 200 "));
        assert_eq!(server.controls.load(Ordering::SeqCst), 1);
        // Opening a page starts the cookie's year again
        assert_eq!(cookie_from(&server.get("/", &cookie)), cookie);
        assert!(server.get("/obs", &cookie).contains("Glint OBS Overlay"));
        // Websites are still kept out
        assert!(server.control(&format!("{cookie}Origin: http://example.com\r\n")).starts_with("HTTP/1.1 403 "));

        assert!(server.pair(serde_json::json!({ "link": link })).starts_with("HTTP/1.1 403 "));
        server.pairing.0.remove(None).unwrap();
        assert!(server.get("/api/state", &cookie).starts_with("HTTP/1.1 401 "));
        assert!(server.control(&cookie).starts_with("HTTP/1.1 401 "));
        assert_eq!(server.controls.load(Ordering::SeqCst), 1);
    }

    #[test]
    fn wrong_codes_are_limited_over_http() {
        let server = start("http-guess", true);
        server.pairing.0.info(Instant::now()).unwrap();
        let statuses: Vec<_> = (0..7)
            .map(|_| server.pair(serde_json::json!({ "code": "12345" }))["HTTP/1.1 ".len()..][..3].to_string())
            .collect();
        assert_eq!(statuses, ["403", "403", "403", "403", "403", "429", "429"]);
        assert!(server.ask("POST", "/api/pair", "", "not json").starts_with("HTTP/1.1 429 "));
        // The link still works
        let link = server.pairing.0.new_link(Instant::now()).unwrap();
        assert!(server.pair(serde_json::json!({ "link": link })).starts_with("HTTP/1.1 200 "));
    }

    #[test]
    fn this_computer_and_everyone_allowed_need_no_pairing() {
        let local = start("http-local", false);
        assert!(local.get("/api/state", "").contains("Secret song"));
        assert!(local.get("/obs", "").contains("Glint OBS Overlay"));
        for path in ["/deskthing", "/deskthing/", "/deskthing/index.html"] {
            let answer = local.get(path, "");
            assert!(answer.starts_with("HTTP/1.1 302 ") && answer.contains("Location: /?mode=deskthing\r\n"), "{path}");
        }
        assert!(local.control("").starts_with("HTTP/1.1 200 "));

        let server = start("http-all", true);
        server.pairing.0.set_allow_all(true).unwrap();
        assert!(server.get("/api/state", "").contains("Secret song"));
        server.pairing.0.set_allow_all(false).unwrap();
        assert!(server.get("/api/state", "").starts_with("HTTP/1.1 401 "));
    }

    #[test]
    fn says_when_lyrics_change() {
        let mut state = OverlayState::default();
        state.set_lyrics(serde_json::json!({ "title": "A" }));
        let first = state.lyrics_version;
        state.set_lyrics(serde_json::json!({ "title": "A" }));
        assert_eq!(state.lyrics_version, first);
        state.set_lyrics(serde_json::json!({ "title": "B" }));
        assert!(state.lyrics_version > first);
        // They're only sent when they're asked for
        let sent = serde_json::to_value(&state).unwrap();
        assert!(sent.get("lyrics").is_none() && sent["lyricsVersion"].is_u64());
    }

    #[test]
    fn lets_in_glints_pages_and_other_programs() {
        for host in ["127.0.0.1:4190", "192.168.1.20:4190", "localhost:4190", "my-pc:4190", "my-pc.local:4190", "[::1]:4190"] {
            assert!(is_trusted(host, None), "{host}");
            assert!(is_trusted(host, Some(&format!("http://{host}"))), "{host}");
        }
    }

    #[test]
    fn keeps_websites_out() {
        let host = "127.0.0.1:4190";
        for origin in ["https://example.com", "http://example.com:4190", "null", "http://127.0.0.1:8080", "https://127.0.0.1:4190"] {
            assert!(!is_trusted(host, Some(origin)), "{origin}");
        }
        // A website whose own domain points at this computer
        assert!(!is_trusted("example.com:4190", Some("http://example.com:4190")));
        assert!(!is_trusted("example.com:4190", None));
        assert!(!is_trusted("127.0.0.1.example.com:4190", None));
        assert!(!is_trusted("", None));
    }
}
