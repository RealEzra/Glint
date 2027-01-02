//! Plays music from one server with the Subsonic API, such as Downtify or Navidrome.
//!
//! The page never sees how Glint signs in. It asks for lists with `ask_music_server`, and plays songs from
//! `glint-music://`, which only exists inside Glint's main window. This adds the sign-in and passes the sound on.
use crate::{home_network::{self, HomeOnly, OUTSIDE, is_safe}, md5::md5, storage};
use base64::{Engine, engine::general_purpose::STANDARD};
use reqwest::{Client, Response, StatusCode, Url, header, redirect::Policy};
use ring::rand::{SecureRandom, SystemRandom};
use serde::{Deserialize, Serialize};
use serde_json::Value;
use std::{
    collections::{BTreeMap, VecDeque},
    error::Error,
    path::{Path, PathBuf},
    sync::{Arc, Mutex},
    time::Duration,
};
use tauri::{AppHandle, Manager, State, UriSchemeContext, UriSchemeResponder, async_runtime, http};

pub const SCHEME: &str = "glint-music";

const CONNECT_WAIT: Duration = Duration::from_secs(8);
const ANSWER_WAIT: Duration = Duration::from_secs(30);
/// Lists of artists are the longest, and stay far below this even in huge libraries.
const MAX_ANSWER: usize = 32_000_000;
const MAX_COVER: usize = 10_000_000;
/// As much as Tauri sends at once for files on this computer.
const MAX_PART: u64 = 1_000 * 1024;
const MAX_SONG: usize = 500_000_000;
/// Songs kept in memory because the server can't send parts of them: the one that plays and the next one.
const KEPT_SONGS: usize = 2;
const COVER_SIZE: &str = "600";

/// All the page may ask for. None of these change anything on the server, apart from reporting a play.
const METHODS: &[&str] = &[
    "ping", "getArtists", "getArtist", "getAlbum", "getAlbumList2", "getSong", "getRandomSongs", "getPlaylists",
    "getPlaylist", "search3", "getLyrics", "getLyricsBySongId", "scrobble",
];
const PARAMS: &[&str] = &[
    "id", "type", "size", "offset", "query", "artistCount", "artistOffset", "albumCount", "albumOffset", "songCount",
    "songOffset", "artist", "title", "time", "submission", "fromYear", "toYear",
];

#[derive(Serialize, Clone, Copy, Debug, PartialEq)]
#[serde(rename_all = "lowercase")]
pub enum Kind {
    /// The server can't be reached right now, so trying later can help.
    Offline,
    /// The server doesn't accept the sign-in.
    Denied,
    /// The server doesn't have this.
    Missing,
    /// Glint isn't connected to this server.
    Disconnected,
    Other,
}

/// Its message can be shown as it is. It never has an address with the sign-in in it.
#[derive(Serialize, Clone, Debug)]
pub struct Problem {
    kind: Kind,
    message: String,
}

impl Problem {
    fn new(kind: Kind, message: impl Into<String>) -> Self {
        Self { kind, message: message.into() }
    }

    fn other(message: impl Into<String>) -> Self {
        Self::new(Kind::Other, message)
    }
}

impl From<String> for Problem {
    fn from(message: String) -> Self {
        Self::other(message)
    }
}

/// What someone typed in Settings.
#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Typed {
    address: String,
    username: String,
    secret: String,
    /// `secret` is an API key, which works without a username.
    api_key: bool,
}

// No Debug for these two, so they can't end up in a log

#[derive(Serialize, Deserialize, Clone, PartialEq)]
#[serde(rename_all = "camelCase")]
enum SignIn {
    /// Made from the password, which Glint doesn't keep.
    Token { salt: String, token: String },
    ApiKey { key: String },
}

#[derive(Serialize, Deserialize, Clone)]
#[serde(rename_all = "camelCase")]
struct Login {
    /// Part of every song's ID, so songs from another server are never mixed up with these.
    key: String,
    address: String,
    username: String,
    sign_in: SignIn,
    name: String,
    /// The server has lyrics by song ID.
    #[serde(default)]
    lyrics: bool,
}

/// How to notice that a server is the same one as before when its address is new.
#[derive(Serialize, Deserialize, Clone)]
struct Known {
    key: String,
    username: String,
    album_id: String,
    album: String,
}

#[derive(Serialize, Deserialize, Default)]
#[serde(default)]
struct Saved {
    login: Option<Login>,
    known: Option<Known>,
}

/// What the page may know about the server.
#[derive(Serialize, Debug, PartialEq)]
pub struct ServerInfo {
    key: String,
    name: String,
    address: String,
    username: String,
    lyrics: bool,
}

/// One song in full with its type, once it has arrived.
type Whole = Arc<async_runtime::Mutex<Option<(String, Vec<u8>)>>>;

pub struct Server {
    login: Login,
    base: Url,
    client: Client,
    kept: Mutex<VecDeque<(String, Whole)>>,
}

/// Part of a song, or all of it.
#[derive(Debug, PartialEq)]
struct Sound {
    status: u16,
    kind: String,
    range: Option<String>,
    bytes: Vec<u8>,
}

/// Reads "192.168.1.10:8000/rest/" as people type it.
fn read_address(typed: &str) -> Result<Url, Problem> {
    let typed = typed.trim();
    let not_one = || Problem::other("That isn't a web address.");
    let mut url = if typed.contains("://") {
        Url::parse(typed).map_err(|_| not_one())?
    } else {
        // At home servers rarely have https. Any other address could mean both.
        Url::parse(&format!("http://{typed}"))
            .ok()
            .filter(|url| url.host_str().is_some_and(|host| home_network::is_private(host) || home_network::is_home_name(host)))
            .ok_or_else(|| Problem::other("Start the address with http:// or https://"))?
    };
    if !url.username().is_empty() || url.password().is_some() {
        return Err(Problem::other("Leave the username and password out of the address."));
    }
    if !matches!(url.scheme(), "http" | "https") || url.host_str().is_none() {
        return Err(not_one());
    }
    if !is_safe(&url) {
        return Err(Problem::other(
            "Without https, Glint only connects to servers on your own network, such as http://192.168.1.10:4533 or http://nas.local:4533.",
        ));
    }
    let path = url.path().trim_end_matches('/');
    let path = path.strip_suffix("/rest").unwrap_or(path).trim_end_matches('/').to_string();
    url.set_path(&path);
    url.set_query(None);
    url.set_fragment(None);
    Ok(url)
}

/// Stays on the server that was entered. Another one could be outside this network, or get the sign-in.
fn stay_on(first: Url) -> Policy {
    Policy::custom(move |attempt| {
        let next = attempt.url();
        let same_place = next.scheme() == first.scheme() && next.port_or_known_default() == first.port_or_known_default();
        let safer = first.scheme() == "http" && next.scheme() == "https";
        if next.host_str() == first.host_str() && (same_place || safer) && attempt.previous().len() < 5 {
            attempt.follow()
        } else {
            attempt.stop()
        }
    })
}

fn client(base: &Url) -> Result<Client, Problem> {
    if rustls::crypto::CryptoProvider::get_default().is_none() {
        // The same one as the updater, see lights/net.rs
        #[allow(deprecated)]
        let _ = rustls::crypto::ring::default_provider().install_default();
    }
    let mut client = Client::builder()
        .redirect(stay_on(base.clone()))
        // It would repeat the address with the sign-in
        .referer(false)
        .connect_timeout(CONNECT_WAIT)
        .read_timeout(ANSWER_WAIT);
    if base.scheme() == "http" {
        // A proxy is outside this network
        client = client.no_proxy().dns_resolver(HomeOnly);
    }
    client.build().map_err(|e| Problem::other(e.without_url().to_string()))
}

fn hex(bytes: &[u8]) -> String {
    bytes.iter().map(|b| format!("{b:02x}")).collect()
}

fn token(password: &str) -> Result<SignIn, Problem> {
    let mut salt = [0; 12];
    SystemRandom::new().fill(&mut salt).map_err(|_| Problem::other("Glint couldn't make a secure sign-in."))?;
    let salt = hex(&salt);
    Ok(SignIn::Token { token: md5(format!("{password}{salt}").as_bytes()), salt })
}

/// The same for the same account, also on another computer. That way favorites in a backup still work.
fn new_key(address: &str, username: &str) -> String {
    let digest = ring::digest::digest(&ring::digest::SHA256, format!("{address}\n{username}").as_bytes());
    hex(&digest.as_ref()[..6])
}

fn text(value: &Value) -> Option<String> {
    match value {
        Value::String(text) => Some(text.clone()),
        Value::Number(number) => Some(number.to_string()),
        _ => None,
    }
}

async fn read_all(response: &mut Response, limit: usize) -> Result<Vec<u8>, reqwest::Error> {
    let mut bytes = Vec::new();
    while bytes.len() <= limit {
        let Some(chunk) = response.chunk().await? else { break };
        bytes.extend_from_slice(&chunk);
    }
    Ok(bytes)
}

fn content_type(response: &Response) -> String {
    let kind = response.headers().get(header::CONTENT_TYPE).and_then(|v| v.to_str().ok()).unwrap_or_default();
    kind.split(';').next().unwrap_or_default().trim().to_ascii_lowercase()
}

/// The part of a file that a player asks for. Everything after `start` when there's no end.
#[derive(Clone, Copy, Debug, PartialEq)]
enum Part {
    From { start: u64, end: Option<u64> },
    Last(u64),
}

fn read_part(range: &str) -> Option<Part> {
    let (start, end) = range.trim().strip_prefix("bytes=")?.split(',').next()?.trim().split_once('-')?;
    if start.is_empty() {
        return end.parse().ok().filter(|n| *n > 0).map(Part::Last);
    }
    let start = start.parse().ok()?;
    let end = if end.is_empty() { None } else { Some(end.parse().ok().filter(|end| *end >= start)?) };
    Some(Part::From { start, end })
}

impl Part {
    /// Players ask again for what comes after, so songs arrive bit by bit.
    fn header(self) -> String {
        match self {
            Part::From { start, end } => {
                let last = start.saturating_add(MAX_PART - 1);
                format!("bytes={start}-{}", end.map_or(last, |end| end.min(last)))
            }
            Part::Last(count) => format!("bytes=-{}", count.min(MAX_PART)),
        }
    }

    fn cut(self, whole: &[u8], kind: String) -> Sound {
        let total = whole.len() as u64;
        let (start, end) = match self {
            Part::From { start, end } => (start, end.unwrap_or(u64::MAX).min(total.saturating_sub(1))),
            Part::Last(count) => (total.saturating_sub(count), total.saturating_sub(1)),
        };
        if start >= total {
            return Sound { status: 416, kind, range: Some(format!("bytes */{total}")), bytes: Vec::new() };
        }
        let end = end.min(start + MAX_PART - 1);
        let bytes = whole[start as usize..=end as usize].to_vec();
        Sound { status: 206, kind, range: Some(format!("bytes {start}-{end}/{total}")), bytes }
    }
}

/// Reads "bytes 0-99/1234" as the first byte and the size of the file. Servers that don't know the size send a "*".
fn read_content_range(value: &str) -> Option<(u64, Option<u64>)> {
    let (range, total) = value.trim().strip_prefix("bytes ")?.split_once('/')?;
    let total = if total.trim() == "*" { None } else { Some(total.trim().parse().ok()?) };
    Some((range.split_once('-')?.0.trim().parse().ok()?, total))
}

impl Server {
    fn new(login: Login) -> Result<Self, Problem> {
        // Checked again, because the file could have been changed
        let base = read_address(&login.address)?;
        Ok(Self { client: client(&base)?, base, login, kept: Mutex::default() })
    }

    fn info(&self) -> ServerInfo {
        let Login { key, name, address, username, lyrics, .. } = self.login.clone();
        ServerInfo { key, name, address, username, lyrics }
    }

    fn host(&self) -> String {
        let host = self.base.host_str().unwrap_or_default();
        self.base.port().map_or_else(|| host.to_string(), |port| format!("{host}:{port}"))
    }

    fn url<'a>(&self, method: &str, signed_in: bool, params: impl IntoIterator<Item = (&'a str, &'a str)>) -> Url {
        let mut url = self.base.clone();
        url.set_path(&format!("{}/rest/{method}.view", self.base.path().trim_end_matches('/')));
        let mut query = url.query_pairs_mut();
        query.extend_pairs(params);
        if signed_in {
            match &self.login.sign_in {
                SignIn::Token { salt, token } => {
                    query.append_pair("u", &self.login.username).append_pair("t", token).append_pair("s", salt)
                }
                SignIn::ApiKey { key } => query.append_pair("apiKey", key),
            };
        }
        query.append_pair("v", "1.16.1").append_pair("c", "Glint").append_pair("f", "json");
        drop(query);
        url
    }

    fn failed(&self, error: reqwest::Error) -> Problem {
        let error = error.without_url();
        let mut reasons = error.to_string();
        let mut source = error.source();
        while let Some(reason) = source {
            reasons.push_str(&format!(": {reason}"));
            source = reason.source();
        }
        // The address can be private, so it stays out of the log
        crate::problems::warn("Music server", reasons.replace(self.base.host_str().unwrap_or("\0"), "(server)"));
        let host = self.host();
        if reasons.contains(OUTSIDE) {
            return Problem::new(Kind::Offline, format!("{host} leads outside your network, where Glint needs https. Try the server's IP address instead."));
        }
        if reasons.contains("certificate") || reasons.contains("Certificate") {
            return Problem::new(Kind::Offline, format!("This computer doesn't trust the security certificate of {host}."));
        }
        if error.is_timeout() {
            return Problem::new(Kind::Offline, format!("{host} took too long to answer. Try again in a moment."));
        }
        Problem::new(Kind::Offline, format!("Glint can't reach {host}. Check the address and that the server is running."))
    }

    /// Repeats what the server says, unless that has the sign-in in it.
    fn quote(&self, message: &str) -> String {
        let secrets = match &self.login.sign_in {
            SignIn::Token { salt, token } => [salt.as_str(), token.as_str()],
            SignIn::ApiKey { key } => [key.as_str(), key.as_str()],
        };
        let message = message.trim();
        if message.is_empty() || secrets.iter().any(|s| message.contains(s)) {
            return "The server couldn't do that.".into();
        }
        format!("The server says: “{}”", message.chars().take(200).collect::<String>())
    }

    /// Turns an answer into what's inside it, or into what went wrong.
    fn read_answer(&self, bytes: &[u8]) -> Result<Value, Problem> {
        let mut answer: Value = serde_json::from_slice(bytes).unwrap_or_default();
        let Some(inside) = answer.get_mut("subsonic-response").map(Value::take).filter(Value::is_object) else {
            return Err(Problem::other(format!("{} doesn't answer like a Subsonic server. Check the address and the port.", self.host())));
        };
        if inside["status"] == "ok" {
            return Ok(inside);
        }
        let message = inside["error"]["message"].as_str().unwrap_or_default();
        let downtify = inside["type"] == "downtify";
        Err(match inside["error"]["code"].as_i64() {
            // Glint may have tried too often, and then only waiting helps
            Some(40) if message.contains("Too many") => Problem::new(Kind::Denied, self.quote(message)),
            Some(40 | 44) if downtify => Problem::new(
                Kind::Denied,
                "Downtify doesn't accept this sign-in. It needs an app password, which you make in Downtify under Settings > Apps > Subsonic apps.",
            ),
            Some(40) => Problem::new(Kind::Denied, "The username or password is wrong."),
            Some(44) => Problem::new(Kind::Denied, "The server doesn't accept this API key."),
            Some(41 | 42) => Problem::new(Kind::Denied, "This account can't sign in this way. Try an API key if the server has them."),
            Some(50) => Problem::new(Kind::Other, "Your account on this server isn't allowed to do that."),
            Some(70) => Problem::new(Kind::Missing, "The server doesn't have this anymore."),
            _ => Problem::other(self.quote(message)),
        })
    }

    /// Statuses that aren't about the music, such as those from something in front of the server.
    fn check_status(&self, response: &Response) -> Result<(), Problem> {
        let host = self.host();
        let status = response.status();
        if status.is_redirection() {
            let to = response.headers().get(header::LOCATION).and_then(|v| v.to_str().ok());
            let to = to.and_then(|to| self.base.join(to).ok()).and_then(|url| url.host_str().map(String::from));
            return Err(Problem::other(match to {
                Some(to) if Some(to.as_str()) != self.base.host_str() => format!("{host} sends Glint on to {to}. If that's right, enter that address instead."),
                _ => format!("{host} sends Glint on to another address. Enter the one your browser ends up at."),
            }));
        }
        match status.as_u16() {
            401 | 403 | 407 => Err(Problem::new(Kind::Denied, format!("Something in front of {host} asks for a sign-in of its own, which Glint can't do."))),
            404 | 405 => Err(Problem::other(format!("There's no Subsonic server at {host}. Check the address and the port."))),
            502..=504 => Err(Problem::new(Kind::Offline, format!("{host} answers, but the music server behind it doesn't."))),
            _ => Ok(()),
        }
    }

    async fn ask<'a>(&self, method: &str, signed_in: bool, params: impl IntoIterator<Item = (&'a str, &'a str)>) -> Result<Value, Problem> {
        let request = self.client.get(self.url(method, signed_in, params)).timeout(ANSWER_WAIT);
        let mut response = request.send().await.map_err(|e| self.failed(e))?;
        // Some servers send errors with a status, and those say more
        if content_type(&response) != "application/json" {
            self.check_status(&response)?;
        }
        let bytes = read_all(&mut response, MAX_ANSWER).await.map_err(|e| self.failed(e))?;
        if bytes.len() > MAX_ANSWER {
            return Err(Problem::other("The server's answer is too long."));
        }
        self.read_answer(&bytes)
    }

    /// None when there's no usable picture.
    async fn cover(&self, id: &str) -> Result<Option<String>, Problem> {
        let request = self.client.get(self.url("getCoverArt", true, [("id", id), ("size", COVER_SIZE)])).timeout(ANSWER_WAIT);
        let mut response = request.send().await.map_err(|e| self.failed(e))?;
        let kind = content_type(&response);
        if !matches!(kind.as_str(), "image/jpeg" | "image/png" | "image/webp" | "image/gif") {
            return match self.sound_problem(&mut response, &kind).await {
                problem if matches!(problem.kind, Kind::Offline | Kind::Denied) => Err(problem),
                _ => Ok(None),
            };
        }
        let bytes = read_all(&mut response, MAX_COVER).await.map_err(|e| self.failed(e))?;
        Ok((bytes.len() <= MAX_COVER).then(|| format!("data:{kind};base64,{}", STANDARD.encode(bytes))))
    }

    /// Why there's no song or picture in an answer.
    async fn sound_problem(&self, response: &mut Response, kind: &str) -> Problem {
        if kind != "application/json" {
            if let Err(problem) = self.check_status(response) {
                return problem;
            }
        }
        match read_all(response, 100_000).await {
            Ok(bytes) => self.read_answer(&bytes).err().unwrap_or_else(|| Problem::other("The server sent no music.")),
            Err(e) => self.failed(e),
        }
    }

    fn whole(&self, key: &str) -> Whole {
        let mut kept = self.kept.lock().unwrap_or_else(|e| e.into_inner());
        if let Some((_, whole)) = kept.iter().find(|(k, _)| k == key) {
            return Arc::clone(whole);
        }
        let whole = Whole::default();
        kept.push_back((key.into(), Arc::clone(&whole)));
        while kept.len() > KEPT_SONGS {
            kept.pop_front();
        }
        whole
    }

    fn is_kept(&self, key: &str) -> bool {
        self.kept.lock().unwrap_or_else(|e| e.into_inner()).iter().any(|(k, _)| k == key)
    }

    /// Part of a song when the player asks for one, or else all of it. `mp3` is for files the webview can't play.
    async fn sound(&self, id: &str, mp3: bool, range: Option<&str>) -> Result<Sound, Problem> {
        let part = range.and_then(read_part);
        let key = format!("{mp3} {id}");
        if let Some(part) = part.filter(|_| self.is_kept(&key)) {
            if let Some((kind, whole)) = self.whole(&key).lock().await.as_ref() {
                return Ok(part.cut(whole, kind.clone()));
            }
        }

        let quality: &[(&str, &str)] = if mp3 { &[("format", "mp3"), ("maxBitRate", "320")] } else { &[("format", "raw")] };
        let song = || self.client.get(self.url("stream", true, quality.iter().copied().chain([("id", id)])));
        let content_range = |response: &Response| response.headers().get(header::CONTENT_RANGE).and_then(|v| v.to_str().ok()).map(String::from);
        let request = match part {
            Some(part) => song().header(header::RANGE, part.header()),
            None => song(),
        };
        let mut response = request.send().await.map_err(|e| self.failed(e))?;
        if response.status() == StatusCode::PARTIAL_CONTENT && matches!(content_range(&response).as_deref().and_then(read_content_range), Some((_, None))) {
            // The player would take the end of this part for the end of the song, so get all of it
            response = song().send().await.map_err(|e| self.failed(e))?;
        }
        let kind = content_type(&response);
        let content_range = content_range(&response);
        let status = response.status();
        if status == StatusCode::RANGE_NOT_SATISFIABLE {
            return Ok(Sound { status: 416, kind, range: content_range, bytes: Vec::new() });
        }
        let is_sound = ["audio/", "video/", "application/ogg", "application/octet-stream"].iter().any(|k| kind.starts_with(k));
        if !status.is_success() || !is_sound {
            return Err(self.sound_problem(&mut response, &kind).await);
        }

        if status == StatusCode::PARTIAL_CONTENT {
            let (start, total) = content_range
                .as_deref()
                .and_then(read_content_range)
                .and_then(|(start, total)| Some((start, total?)))
                .filter(|(start, _)| !matches!(part, Some(Part::From { start: wanted, .. }) if wanted != *start))
                .ok_or_else(|| Problem::other("The server sent another part of the song than Glint asked for."))?;
            let mut bytes = read_all(&mut response, MAX_PART as usize).await.map_err(|e| self.failed(e))?;
            bytes.truncate(MAX_PART as usize);
            if bytes.is_empty() {
                return Err(Problem::other("The server sent no music."));
            }
            let range = Some(format!("bytes {start}-{}/{total}", start + bytes.len() as u64 - 1));
            return Ok(Sound { status: 206, kind, range, bytes });
        }

        let too_long = || Problem::other("This song is too large to play from the server.");
        let Some(part) = part else {
            let bytes = read_all(&mut response, MAX_SONG).await.map_err(|e| self.failed(e))?;
            return if bytes.len() > MAX_SONG { Err(too_long()) } else { Ok(Sound { status: 200, kind, range: None, bytes }) };
        };
        // The server can only send songs in full, mostly ones it converts. Seeking needs parts, so keep it here.
        let whole = self.whole(&key);
        let mut whole = whole.lock().await;
        if whole.is_none() {
            let bytes = read_all(&mut response, MAX_SONG).await.map_err(|e| self.failed(e))?;
            if bytes.len() > MAX_SONG {
                return Err(too_long());
            }
            *whole = Some((kind.clone(), bytes));
        }
        Ok(part.cut(whole.as_ref().map_or(&[], |(_, bytes)| bytes.as_slice()), kind))
    }
}

/// The first album by name, to know this library again.
async fn first_album(server: &Server) -> Option<(String, String)> {
    let params = [("type", "alphabeticalByName"), ("size", "1")];
    let answer = server.ask("getAlbumList2", true, params).await.ok()?;
    let album = &answer["albumList2"]["album"][0];
    Some((text(&album["id"])?, text(&album["name"])?))
}

async fn is_known(server: &Server, known: &Known) -> bool {
    let answer = server.ask("getAlbum", true, [("id", known.album_id.as_str())]).await;
    answer.is_ok_and(|a| text(&a["album"]["name"]).as_deref() == Some(known.album.as_str()))
}

/// "navidrome" as "Navidrome". Not the address, because this also shows on stream overlays.
fn server_name(answer: &Value) -> String {
    let name: String = answer["type"].as_str().unwrap_or_default().chars().filter(|c| !c.is_control()).take(40).collect();
    let mut letters = name.trim().chars();
    match letters.next() {
        Some(first) => first.to_uppercase().chain(letters).collect(),
        None => "Music server".into(),
    }
}

/// Signs in with what someone typed.
async fn sign_in(typed: &Typed) -> Result<Server, Problem> {
    let address = read_address(&typed.address)?.to_string().trim_end_matches('/').to_string();
    let username = typed.username.trim().to_string();
    let secret = if typed.api_key { typed.secret.trim() } else { typed.secret.as_str() };
    if secret.is_empty() || (username.is_empty() && !typed.api_key) {
        return Err(Problem::other(if typed.api_key { "Enter the API key." } else { "Enter your username and password." }));
    }
    let sign_in = if typed.api_key { SignIn::ApiKey { key: secret.into() } } else { token(secret)? };
    let login = Login { key: String::new(), address, username, sign_in, name: String::new(), lyrics: false };
    let mut server = Server::new(login)?;

    let has = |answer: &Value, name: &str| {
        answer["openSubsonicExtensions"].as_array().is_some_and(|all| all.iter().any(|e| e["name"] == name))
    };
    if typed.api_key {
        // Servers without API keys must not get one, so this is asked before signing in
        let extensions = server.ask("getOpenSubsonicExtensions", false, []).await;
        match extensions {
            Err(problem) if problem.kind == Kind::Offline => return Err(problem),
            Ok(answer) if has(&answer, "apiKeyAuthentication") => {}
            _ => return Err(Problem::other("This server doesn't support API keys. Use your username and password.")),
        }
    }
    let answer = server.ask("ping", true, []).await?;
    server.login.name = server_name(&answer);
    if answer["openSubsonic"] == true {
        // Without this list Glint still works, only without synced lyrics from the server
        server.login.lyrics = server.ask("getOpenSubsonicExtensions", true, []).await.is_ok_and(|a| has(&a, "songLyrics"));
        if typed.api_key {
            let account = server.ask("tokenInfo", true, []).await.ok();
            server.login.username = account.and_then(|a| text(&a["tokenInfo"]["username"])).unwrap_or_default();
        }
    }
    server.login.key = new_key(&server.login.address, &server.login.username);
    Ok(server)
}

#[derive(Default)]
struct Loaded {
    server: Option<Arc<Server>>,
    known: Option<Known>,
}

/// The servers that Glint plays from.
#[derive(Default)]
pub struct MusicServer {
    /// The one someone connected. `None` until the saved file has been read.
    own: Mutex<Option<Loaded>>,
    /// A friend's, for as long as a Jam goes on. It's never saved.
    guest: Mutex<Option<Arc<Server>>>,
}

impl MusicServer {
    fn with<T>(&self, file: &Path, use_it: impl FnOnce(&mut Loaded) -> T) -> Result<T, Problem> {
        let mut loaded = self.own.lock().unwrap_or_else(|e| e.into_inner());
        if loaded.is_none() {
            let saved: Saved = storage::read_json(file)?;
            let server = saved.login.and_then(|login| Server::new(login).ok()).map(Arc::new);
            *loaded = Some(Loaded { server, known: saved.known });
        }
        Ok(use_it(loaded.get_or_insert_default()))
    }

    fn server(&self, file: &Path) -> Result<Option<Arc<Server>>, Problem> {
        self.with(file, |loaded| loaded.server.clone())
    }

    fn guest(&self) -> Option<Arc<Server>> {
        self.guest.lock().unwrap_or_else(|e| e.into_inner()).clone()
    }

    fn set_guest(&self, server: Option<Arc<Server>>) {
        *self.guest.lock().unwrap_or_else(|e| e.into_inner()) = server;
    }

    async fn connect_guest(&self, typed: &Typed) -> Result<ServerInfo, Problem> {
        let server = sign_in(typed).await?;
        let info = server.info();
        self.set_guest(Some(Arc::new(server)));
        Ok(info)
    }

    /// The server with this key, which is part of the song's ID.
    fn get(&self, file: &Path, key: &str) -> Result<Arc<Server>, Problem> {
        let has_key = |server: &Arc<Server>| server.login.key == key;
        self.server(file)?
            .filter(has_key)
            .or_else(|| self.guest().filter(has_key))
            .ok_or_else(|| Problem::new(Kind::Disconnected, "Glint isn't connected to the server this is from. Connect it in Settings > Music server."))
    }

    fn change(&self, file: &Path, server: Option<Arc<Server>>, known: Option<Known>) -> Result<(), Problem> {
        let saved = Saved { login: server.as_ref().map(|s| s.login.clone()), known: known.clone() };
        self.with(file, |loaded| {
            storage::write_private_json(file, &saved)?;
            *loaded = Loaded { server, known };
            Ok(())
        })?
    }

    async fn connect(&self, file: &Path, typed: &Typed) -> Result<ServerInfo, Problem> {
        let mut server = sign_in(typed).await?;
        // At home, servers often get a new IP address. Favorites and playlists should survive that.
        if let Some(known) = self.with(file, |loaded| loaded.known.clone())? {
            if known.username == server.login.username && is_known(&server, &known).await {
                server.login.key = known.key;
            }
        }
        let known = first_album(&server).await.map(|(album_id, album)| {
            let Login { key, username, .. } = server.login.clone();
            Known { key, username, album_id, album }
        });
        let info = server.info();
        self.change(file, Some(Arc::new(server)), known)?;
        Ok(info)
    }

    fn disconnect(&self, file: &Path) -> Result<(), Problem> {
        let known = self.with(file, |loaded| loaded.known.clone())?;
        self.change(file, None, known)
    }

    async fn ask(&self, file: &Path, key: &str, method: &str, params: &BTreeMap<String, String>) -> Result<Value, Problem> {
        if !METHODS.contains(&method) || params.keys().any(|name| !PARAMS.contains(&name.as_str())) {
            return Err(Problem::other("Glint doesn't ask servers for that."));
        }
        // What someone plays is not for a friend's server to know
        if method == "scrobble" && self.server(file)?.is_none_or(|own| own.login.key != key) {
            return Err(Problem::other("Glint only reports plays to your own server."));
        }
        self.get(file, key)?.ask(method, true, params.iter().map(|(k, v)| (k.as_str(), v.as_str()))).await
    }

    /// Answers `glint-music://localhost/song?server=…&id=…`, with `as=mp3` for a converted song.
    async fn play(&self, file: &Path, address: &str, range: Option<&str>) -> Result<Sound, Problem> {
        let url = Url::parse(address).map_err(|_| Problem::new(Kind::Missing, "Not a song."))?;
        let query: BTreeMap<String, String> = url.query_pairs().into_owned().collect();
        let find = |name: &str| query.get(name).map(String::as_str).unwrap_or_default();
        if url.path() != "/song" || find("id").is_empty() {
            return Err(Problem::new(Kind::Missing, "Not a song."));
        }
        self.get(file, find("server"))?.sound(find("id"), find("as") == "mp3", range).await
    }
}

fn file(app: &AppHandle) -> Result<PathBuf, Problem> {
    let dir = crate::devtools::data_dir(app).map_err(|e| Problem::other(e.to_string()))?;
    Ok(dir.join("music-server.json"))
}

#[tauri::command(async)]
pub fn get_music_server(app: AppHandle, state: State<'_, MusicServer>) -> Result<Option<ServerInfo>, Problem> {
    Ok(state.server(&file(&app)?)?.map(|server| server.info()))
}

/// Signs in without saving anything.
#[tauri::command]
pub async fn test_music_server(typed: Typed) -> Result<ServerInfo, Problem> {
    Ok(sign_in(&typed).await?.info())
}

#[tauri::command]
pub async fn connect_music_server(app: AppHandle, state: State<'_, MusicServer>, typed: Typed) -> Result<ServerInfo, Problem> {
    state.connect(&file(&app)?, &typed).await
}

#[tauri::command(async)]
pub fn disconnect_music_server(app: AppHandle, state: State<'_, MusicServer>) -> Result<(), Problem> {
    state.disconnect(&file(&app)?)
}

/// Signs in to a friend's server until the Jam is over.
#[tauri::command]
pub async fn connect_jam_server(state: State<'_, MusicServer>, typed: Typed) -> Result<ServerInfo, Problem> {
    state.connect_guest(&typed).await
}

/// The friend's server that's still connected, such as after the page was reloaded.
#[tauri::command]
pub fn get_jam_server(state: State<'_, MusicServer>) -> Option<ServerInfo> {
    state.guest().map(|server| server.info())
}

#[tauri::command]
pub fn disconnect_jam_server(state: State<'_, MusicServer>) {
    state.set_guest(None);
}

#[tauri::command]
pub async fn ask_music_server(
    app: AppHandle,
    state: State<'_, MusicServer>,
    server: String,
    method: String,
    params: BTreeMap<String, String>,
) -> Result<Value, Problem> {
    state.ask(&file(&app)?, &server, &method, &params).await
}

#[tauri::command]
pub async fn get_server_cover(
    app: AppHandle,
    state: State<'_, MusicServer>,
    server: String,
    id: String,
) -> Result<Option<String>, Problem> {
    state.get(&file(&app)?, &server)?.cover(&id).await
}

/// Where Glint's own page comes from. Only it may read songs, which the equalizer needs.
fn page_origin(app: &AppHandle) -> String {
    match &app.config().build.dev_url {
        Some(url) if tauri::is_dev() => url.origin().ascii_serialization(),
        _ if cfg!(windows) => "http://tauri.localhost".into(),
        _ => "tauri://localhost".into(),
    }
}

/// How long a song is and what type it has, without the song. A small part is enough to know that.
fn head(sound: Sound) -> (Sound, u64) {
    let total = sound.range.as_deref().and_then(read_content_range).and_then(|(_, total)| total);
    let length = total.unwrap_or(sound.bytes.len() as u64);
    let status = if sound.status == 206 { 200 } else { sound.status };
    (Sound { status, range: None, bytes: Vec::new(), ..sound }, length)
}

/// Handles `glint-music://`. Other programs and devices can't open these addresses, so there's no port to protect.
pub fn serve(context: UriSchemeContext<'_, tauri::Wry>, request: http::Request<Vec<u8>>, responder: UriSchemeResponder) {
    let app = context.app_handle().clone();
    let method = request.method().clone();
    let is_head = method == http::Method::HEAD;
    let asks_first = method == http::Method::OPTIONS;
    let allowed = context.webview_label() == "main" && (is_head || asks_first || method == http::Method::GET);
    async_runtime::spawn(async move {
        let range = request.headers().get(http::header::RANGE).and_then(|v| v.to_str().ok());
        let range = if is_head { Some("bytes=0-0") } else { range };
        if allowed && asks_first {
            let reply = http::Response::builder()
                .status(204)
                .header("Access-Control-Allow-Origin", page_origin(&app))
                .header("Access-Control-Allow-Methods", "GET, HEAD, OPTIONS")
                .header("Access-Control-Allow-Headers", "range");
            if let Ok(reply) = reply.body(Vec::new()) {
                responder.respond(reply);
            }
            return;
        }
        let sound = match file(&app) {
            _ if !allowed => Err(Problem::new(Kind::Missing, "Not allowed.")),
            Ok(file) => app.state::<MusicServer>().play(&file, &request.uri().to_string(), range).await,
            Err(problem) => Err(problem),
        };
        let reply = http::Response::builder()
            .header("Access-Control-Allow-Origin", page_origin(&app))
            .header("Access-Control-Expose-Headers", "content-range")
            .header("Cache-Control", "no-store");
        let reply = match sound {
            Ok(sound) => {
                let length = sound.bytes.len() as u64;
                let (Sound { status, kind, range, bytes }, length) = if is_head { head(sound) } else { (sound, length) };
                let mut reply = reply.status(status).header("Accept-Ranges", "bytes").header("Content-Length", length);
                if !kind.is_empty() {
                    reply = reply.header("Content-Type", kind);
                }
                if let Some(range) = range {
                    reply = reply.header("Content-Range", range);
                }
                reply.body(bytes)
            }
            // The player tells these two apart: it waits for a server, but skips a song that's gone
            Err(problem) => {
                let status = if matches!(problem.kind, Kind::Offline | Kind::Denied) { 503 } else { 404 };
                reply.status(status).header("Content-Type", "text/plain; charset=utf-8").body(problem.message.into_bytes())
            }
        };
        if let Ok(reply) = reply {
            responder.respond(reply);
        }
    });
}

#[cfg(test)]
#[path = "subsonic_tests.rs"]
mod tests;
