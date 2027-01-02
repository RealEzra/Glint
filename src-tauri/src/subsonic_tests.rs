use super::*;
use std::{
    collections::HashMap,
    io::{BufRead, BufReader, Write},
    net::{TcpListener, TcpStream},
};

const USER: &str = "mia";
const PASSWORD: &str = "sésame & co";
const API_KEY: &str = "key-1234567890";

/// Repeats with a period that doesn't fit the parts, so a wrong part is noticed.
fn song() -> Vec<u8> {
    (0..2_500_000u32).map(|i| (i % 251) as u8).collect()
}

/// A small Subsonic server. The first folder of the address picks how it behaves.
struct Mock {
    port: u16,
    seen: Arc<Mutex<Vec<Asked>>>,
}

#[derive(Clone, Debug)]
struct Asked {
    mode: String,
    method: String,
    query: HashMap<String, String>,
    headers: HashMap<String, String>,
}

impl Asked {
    fn get(&self, name: &str) -> &str {
        self.query.get(name).map(String::as_str).unwrap_or_default()
    }

    fn signed_in(&self) -> bool {
        if self.mode == "keys" && self.query.contains_key("apiKey") {
            return self.get("apiKey") == API_KEY && !["u", "t", "s", "p"].iter().any(|k| self.query.contains_key(*k));
        }
        self.get("u") == USER && self.get("s").len() >= 6 && self.get("t") == md5(format!("{PASSWORD}{}", self.get("s")).as_bytes())
    }
}

impl Mock {
    fn start() -> Self {
        let listener = TcpListener::bind("127.0.0.1:0").unwrap();
        let port = listener.local_addr().unwrap().port();
        let seen = Arc::new(Mutex::new(Vec::new()));
        let log = Arc::clone(&seen);
        std::thread::spawn(move || {
            for stream in listener.incoming().flatten() {
                let log = Arc::clone(&log);
                std::thread::spawn(move || answer(stream, port, &log));
            }
        });
        Self { port, seen }
    }

    fn typed(&self, mode: &str) -> Typed {
        let address = format!("http://127.0.0.1:{}/{mode}/", self.port);
        Typed { address, username: format!(" {USER} "), secret: PASSWORD.into(), api_key: false }
    }

    fn with_key(&self, mode: &str) -> Typed {
        Typed { username: String::new(), secret: API_KEY.into(), api_key: true, ..self.typed(mode) }
    }

    fn server(&self, mode: &str) -> Server {
        let mut server = run(sign_in(&self.typed("ok"))).unwrap_or_else(|p| panic!("{p:?}"));
        server.base.set_path(&format!("/{mode}"));
        server
    }

    fn asked(&self, method: &str) -> Vec<Asked> {
        self.seen.lock().unwrap().iter().filter(|a| a.method == method).cloned().collect()
    }
}

fn run<T>(work: impl Future<Output = T>) -> T {
    async_runtime::block_on(work)
}

fn answer(stream: TcpStream, port: u16, log: &Mutex<Vec<Asked>>) {
    let mut reader = BufReader::new(stream.try_clone().unwrap());
    let mut lines = Vec::new();
    loop {
        let mut line = String::new();
        if reader.read_line(&mut line).unwrap_or(0) == 0 {
            return;
        }
        if line.trim().is_empty() {
            break;
        }
        lines.push(line.trim().to_string());
    }
    let url = Url::parse(&format!("http://mock{}", lines[0].split(' ').nth(1).unwrap())).unwrap();
    let mut path = url.path().trim_start_matches('/').splitn(2, '/');
    let asked = Asked {
        mode: path.next().unwrap().into(),
        method: path.next().unwrap_or_default().trim_start_matches("rest/").trim_end_matches(".view").into(),
        query: url.query_pairs().into_owned().collect(),
        headers: lines[1..].iter().filter_map(|l| l.split_once(": ")).map(|(k, v)| (k.to_lowercase(), v.into())).collect(),
    };
    log.lock().unwrap().push(asked.clone());
    respond(stream, port, &asked);
}

fn respond(mut stream: TcpStream, port: u16, asked: &Asked) {
    let mut send = |status: &str, headers: &str, body: &[u8]| {
        let head = format!("HTTP/1.1 {status}\r\n{headers}Content-Length: {}\r\nConnection: close\r\n\r\n", body.len());
        let _ = stream.write_all(head.as_bytes()).and_then(|()| stream.write_all(body));
    };
    let json = "Content-Type: application/json; charset=utf-8\r\n";
    let kind = if asked.mode == "downtify" { "downtify" } else { "navidrome" };
    let wrap = |status: &str, inside: Value| {
        let mut body = serde_json::json!({ "status": status, "version": "1.16.1", "type": kind, "openSubsonic": true });
        body.as_object_mut().unwrap().extend(inside.as_object().unwrap().clone());
        serde_json::json!({ "subsonic-response": body }).to_string().into_bytes()
    };
    let error = |code: i32, message: &str| wrap("failed", serde_json::json!({ "error": { "code": code, "message": message } }));

    match asked.mode.as_str() {
        "elsewhere" => return send("302 Found", "Location: http://localhost:1/rest/ping.view\r\n", b""),
        "moved" => {
            let to = format!("Location: http://127.0.0.1:{port}/ok/rest/{}.view?{}\r\n", asked.method, encode(&asked.query));
            return send("301 Moved Permanently", &to, b"");
        }
        "website" => return send("200 OK", "Content-Type: text/html\r\n", b"<html>Hello</html>"),
        "nothing" => return send("404 Not Found", "Content-Type: text/html\r\n", b"Not found"),
        "login-page" => return send("401 Unauthorized", "Content-Type: text/html\r\n", b"Sign in"),
        "behind-proxy" => return send("502 Bad Gateway", "Content-Type: text/html\r\n", b"Bad gateway"),
        "echo" => return send("200 OK", json, &error(0, &format!("Bad request: t={}", asked.get("t")))),
        "ldap" => return send("200 OK", json, &error(41, "Token authentication not supported")),
        _ => {}
    }
    if asked.method == "getOpenSubsonicExtensions" {
        let mut extensions = vec![serde_json::json!({ "name": "songLyrics", "versions": [1] })];
        if asked.mode == "keys" {
            extensions.push(serde_json::json!({ "name": "apiKeyAuthentication", "versions": [1] }));
        }
        return send("200 OK", json, &wrap("ok", serde_json::json!({ "openSubsonicExtensions": extensions })));
    }
    if !asked.signed_in() {
        return send("200 OK", json, &error(if asked.query.contains_key("apiKey") { 44 } else { 40 }, "Wrong username or password"));
    }
    match asked.method.as_str() {
        "getAlbumList2" => {
            let (from, size): (usize, usize) = (asked.get("offset").parse().unwrap_or(0), asked.get("size").parse().unwrap());
            let first = if asked.mode == "other" { 1000 } else { 0 };
            let albums: Vec<Value> = (from..(from + size).min(120)).map(|i| serde_json::json!({ "id": format!("al-{}", i + first), "name": format!("Album {i}") })).collect();
            send("200 OK", json, &wrap("ok", serde_json::json!({ "albumList2": { "album": albums } })));
        }
        "getAlbum" if asked.get("id") == "al-0" && asked.mode != "other" => {
            send("200 OK", json, &wrap("ok", serde_json::json!({ "album": { "id": "al-0", "name": "Album 0" } })));
        }
        "getAlbum" => send("200 OK", json, &error(70, "Album not found")),
        "tokenInfo" => send("200 OK", json, &wrap("ok", serde_json::json!({ "tokenInfo": { "username": USER } }))),
        "getCoverArt" if asked.get("id") == "page" => send("200 OK", "Content-Type: image/svg+xml\r\n", b"<svg/>"),
        "getCoverArt" if asked.get("id") == "none" => send("200 OK", json, &error(70, "Cover not found")),
        "getCoverArt" => send("200 OK", "Content-Type: image/png\r\n", b"\x89PNG"),
        "stream" if asked.get("id") != "s/1 é" => send("200 OK", json, &error(70, "Song not found")),
        "stream" => {
            let all = song();
            let range = asked.headers.get("range").and_then(|r| r.strip_prefix("bytes=")).and_then(|r| r.split_once('-'));
            let converted = asked.get("format") == "mp3";
            let audio = if converted { "Content-Type: audio/mpeg\r\n" } else { "Content-Type: audio/flac\r\n" };
            match range {
                Some((from, to)) if !converted && asked.mode != "whole" => {
                    let (from, to) = if from.is_empty() {
                        (all.len() - to.parse::<usize>().unwrap(), all.len() - 1)
                    } else {
                        (from.parse().unwrap(), to.parse().unwrap_or(usize::MAX).min(all.len() - 1))
                    };
                    if from >= all.len() {
                        return send("416 Range Not Satisfiable", &format!("Content-Range: bytes */{}\r\n", all.len()), b"");
                    }
                    let total = if asked.mode == "no-total" { "*".into() } else { all.len().to_string() };
                    send("206 Partial Content", &format!("{audio}Content-Range: bytes {from}-{to}/{total}\r\n"), &all[from..=to]);
                }
                _ => send("200 OK", audio, &all),
            }
        }
        _ => send("200 OK", json, &wrap("ok", serde_json::json!({}))),
    }
}

fn encode(query: &HashMap<String, String>) -> String {
    let mut url = Url::parse("http://mock/").unwrap();
    url.query_pairs_mut().extend_pairs(query);
    url.query().unwrap().into()
}

/// A folder that's gone after the test.
struct Folder(PathBuf);

impl Folder {
    fn new(name: &str) -> Self {
        let dir = std::env::temp_dir().join(format!("glint-subsonic-{name}-{}", std::process::id()));
        std::fs::create_dir_all(&dir).unwrap();
        Self(dir)
    }

    fn file(&self) -> PathBuf {
        self.0.join("music-server.json")
    }
}

impl Drop for Folder {
    fn drop(&mut self) {
        let _ = std::fs::remove_dir_all(&self.0);
    }
}

fn problem<T>(result: Result<T, Problem>) -> Problem {
    result.err().expect("should have failed")
}

#[test]
fn reads_addresses_and_keeps_plain_http_at_home() {
    for (typed, read) in [
        (" http://192.168.1.10:8000 ", "http://192.168.1.10:8000/"),
        ("https://music.example.com/navidrome/rest/", "https://music.example.com/navidrome"),
        ("http://[fd00::1]:4533/?a=b#c", "http://[fd00::1]:4533/"),
        ("192.168.1.10:4533", "http://192.168.1.10:4533/"),
        ("nas:4533/rest", "http://nas:4533/"),
        ("http://navidrome.local:4533", "http://navidrome.local:4533/"),
    ] {
        assert_eq!(read_address(typed).unwrap().as_str(), read);
    }
    for bad in ["music.example.com:4533", "8.8.8.8:4533", "me:pass@192.168.1.10", "http://music.example.com", "http://8.8.8.8", "ftp://192.168.1.2", "https://me:pass@example.com", "https://", ""] {
        let message = problem(read_address(bad)).message;
        assert!(!message.contains("pass@"), "{message}");
    }
}

#[test]
fn signs_in_with_a_token_and_never_sends_the_password() {
    let mock = Mock::start();
    let server = run(sign_in(&mock.typed("ok"))).unwrap_or_else(|p| panic!("{p:?}"));
    let info = server.info();
    assert_eq!((info.name.as_str(), info.username.as_str(), info.lyrics), ("Navidrome", USER, true));
    let again = run(sign_in(&mock.typed("ok"))).unwrap_or_else(|p| panic!("{p:?}"));
    assert_eq!(info.key, again.info().key);
    let pings = mock.asked("ping");
    assert_ne!(pings[0].get("s"), pings[1].get("s"), "each sign-in has its own salt");
    assert!(!format!("{pings:?}").contains(PASSWORD));

    let wrong = Typed { secret: "nope".into(), ..mock.typed("ok") };
    let denied = problem(run(sign_in(&wrong)));
    assert_eq!((denied.kind, denied.message.as_str()), (Kind::Denied, "The username or password is wrong."));
    assert!(problem(run(sign_in(&Typed { secret: "nope".into(), ..mock.typed("downtify") }))).message.contains("app password"));
    assert!(problem(run(sign_in(&mock.typed("ldap")))).message.contains("API key"));
    assert!(problem(run(sign_in(&Typed { username: " ".into(), ..mock.typed("ok") }))).message.contains("username"));
}

#[test]
fn api_keys_only_go_to_servers_that_have_them() {
    let mock = Mock::start();
    let server = run(sign_in(&mock.with_key("keys"))).unwrap_or_else(|p| panic!("{p:?}"));
    assert_eq!(server.info().username, USER);
    assert!(problem(run(sign_in(&mock.with_key("ok")))).message.contains("doesn't support API keys"));
    let seen = mock.seen.lock().unwrap();
    assert!(seen.iter().filter(|a| a.mode == "ok").all(|a| !a.query.contains_key("apiKey")), "{seen:?}");
}

#[test]
fn says_what_is_wrong_with_the_address() {
    let mock = Mock::start();
    let failing = |mode: &str| problem(run(sign_in(&mock.typed(mode))));
    assert!(failing("website").message.contains("doesn't answer like a Subsonic server"));
    assert!(failing("nothing").message.contains("no Subsonic server"));
    assert_eq!(failing("login-page").kind, Kind::Denied);
    assert_eq!(failing("behind-proxy").kind, Kind::Offline);
    let free = TcpListener::bind("127.0.0.1:0").unwrap().local_addr().unwrap().port();
    let offline = problem(run(sign_in(&Typed { address: format!("http://127.0.0.1:{free}"), ..mock.typed("ok") })));
    assert_eq!(offline.kind, Kind::Offline);
    assert!(offline.message.contains(&format!("127.0.0.1:{free}")));
}

#[test]
fn names_are_looked_up_at_home() {
    let mock = Mock::start();
    let address = format!("localhost:{}/ok", mock.port);
    let server = run(sign_in(&Typed { address, ..mock.typed("ok") })).unwrap_or_else(|p| panic!("{p:?}"));
    assert_eq!(server.login.address, format!("http://localhost:{}/ok", mock.port));
}

#[test]
fn only_follows_redirects_on_the_same_server() {
    let mock = Mock::start();
    assert!(problem(run(sign_in(&mock.typed("elsewhere")))).message.contains("sends Glint on to localhost"));
    assert!(run(sign_in(&mock.typed("moved"))).is_ok());
    assert!(mock.seen.lock().unwrap().iter().all(|a| !a.headers.contains_key("referer")));
}

#[test]
fn errors_never_repeat_the_sign_in() {
    let mock = Mock::start();
    let echoed = problem(run(sign_in(&mock.typed("echo"))));
    assert_eq!(echoed.message, "The server couldn't do that.");
    let server = mock.server("ok");
    let SignIn::Token { salt, token } = &server.login.sign_in else { panic!() };
    let shown = serde_json::to_string(&server.info()).unwrap();
    assert!(!shown.contains(salt) && !shown.contains(token));
}

#[test]
fn the_page_can_only_ask_for_lists() {
    let mock = Mock::start();
    let dir = Folder::new("ask");
    let state = MusicServer::default();
    let info = run(state.connect(&dir.file(), &mock.typed("ok"))).unwrap();
    let ask = |key: &str, method: &str, params: &[(&str, &str)]| {
        let params = params.iter().map(|(k, v)| (k.to_string(), v.to_string())).collect();
        run(state.ask(&dir.file(), key, method, &params))
    };
    let page = ask(&info.key, "getAlbumList2", &[("type", "newest"), ("size", "50"), ("offset", "100")]).unwrap();
    let albums = page["albumList2"]["album"].as_array().unwrap();
    assert_eq!((albums.len(), albums[0]["id"].as_str()), (20, Some("al-100")));
    for (method, params) in [("deletePlaylist", vec![]), ("getUser", vec![]), ("../ping", vec![]), ("ping", vec![("u", "admin")]), ("ping", vec![("f", "xml")])] {
        assert!(ask(&info.key, method, &params).is_err(), "{method}");
    }
    assert_eq!(problem(ask("another", "ping", &[])).kind, Kind::Disconnected);
    assert_eq!(problem(ask(&info.key, "getAlbum", &[("id", "gone")])).kind, Kind::Missing);
}

#[test]
fn songs_arrive_in_parts() {
    let mock = Mock::start();
    let server = mock.server("ok");
    let all = song();
    let part = |range: &str| run(server.sound("s/1 é", false, Some(range))).unwrap();

    let first = part("bytes=0-1");
    assert_eq!((first.status, first.kind.as_str(), first.range.as_deref()), (206, "audio/flac", Some("bytes 0-1/2500000")));
    assert_eq!(first.bytes, all[..2]);

    // As a player reads it: from where it is to the end, again and again
    let mut heard = Vec::new();
    while heard.len() < all.len() {
        let next = part(&format!("bytes={}-", heard.len()));
        assert!(next.bytes.len() as u64 <= MAX_PART);
        heard.extend(next.bytes);
    }
    assert!(heard == all);
    assert!(mock.asked("stream").iter().all(|a| a.get("format") == "raw"));

    assert_eq!(part("bytes=2000000-2000099").bytes, all[2_000_000..2_000_100]);
    assert_eq!(part("bytes=-10").bytes, all[all.len() - 10..]);
    assert_eq!(part("bytes=9000000-").status, 416);
    let whole = run(server.sound("s/1 é", false, None)).unwrap();
    assert!(whole.status == 200 && whole.bytes == all);
    assert_eq!(problem(run(server.sound("gone", false, Some("bytes=0-")))).kind, Kind::Missing);
}

#[test]
fn converted_songs_can_seek_and_load_once() {
    let mock = Mock::start();
    let server = mock.server("ok");
    let all = song();
    for range in ["bytes=0-1", "bytes=2400000-", "bytes=100-199"] {
        let sound = run(server.sound("s/1 é", true, Some(range))).unwrap();
        assert_eq!((sound.status, sound.kind.as_str()), (206, "audio/mpeg"));
        let start: usize = range[6..].split('-').next().unwrap().parse().unwrap();
        assert!(sound.bytes == all[start..start + sound.bytes.len()]);
    }
    assert_eq!(run(server.sound("s/1 é", true, Some("bytes=2500000-"))).unwrap().status, 416);
    assert_eq!(mock.asked("stream").len(), 1);

    // The same for servers that ignore ranges
    let server = mock.server("whole");
    assert_eq!(run(server.sound("s/1 é", false, Some("bytes=5-6"))).unwrap().bytes, all[5..7]);
    assert_eq!(run(server.sound("s/1 é", false, Some("bytes=7-"))).unwrap().kind, "audio/flac");
    assert_eq!(mock.asked("stream").len(), 2);

    // And for those that don't say how long the song is: once for the part, then once for everything
    let server = mock.server("no-total");
    assert_eq!(run(server.sound("s/1 é", false, Some("bytes=5-6"))).unwrap().range, Some(format!("bytes 5-6/{}", all.len())));
    assert_eq!(run(server.sound("s/1 é", false, Some("bytes=7-"))).unwrap().bytes[0], all[7]);
    assert_eq!(mock.asked("stream").len(), 4);
}

#[test]
fn tells_how_long_a_song_is_without_sending_it() {
    let mock = Mock::start();
    let (sound, length) = head(run(mock.server("ok").sound("s/1 é", false, Some("bytes=0-0"))).unwrap());
    assert_eq!((sound.status, sound.kind.as_str(), sound.range, sound.bytes.len()), (200, "audio/flac", None, 0));
    assert_eq!(length, song().len() as u64);
}

#[test]
fn covers_are_pictures_or_nothing() {
    let mock = Mock::start();
    let server = mock.server("ok");
    assert_eq!(run(server.cover("al-1")).unwrap().as_deref(), Some("data:image/png;base64,iVBORw=="));
    assert_eq!(run(server.cover("page")).unwrap(), None);
    assert_eq!(run(server.cover("none")).unwrap(), None);
    assert_eq!(problem(run(mock.server("behind-proxy").cover("al-1"))).kind, Kind::Offline);
}

#[test]
fn plays_only_from_the_connected_server() {
    let mock = Mock::start();
    let dir = Folder::new("play");
    let state = MusicServer::default();
    let key = run(state.connect(&dir.file(), &mock.typed("ok"))).unwrap().key;
    let play = |address: String| run(state.play(&dir.file(), &address, Some("bytes=0-3")));
    assert_eq!(play(format!("glint-music://localhost/song?server={key}&id=s%2F1+%C3%A9")).unwrap().bytes, [0, 1, 2, 3]);
    // As Windows writes it
    assert!(play(format!("http://glint-music.localhost/song?server={key}&id=s%2F1%20%C3%A9&as=mp3")).is_ok());
    for bad in [format!("song?server={key}"), format!("other?server={key}&id=1"), "song?server=x&id=1".into()] {
        assert!(play(format!("glint-music://localhost/{bad}")).is_err(), "{bad}");
    }
    state.disconnect(&dir.file()).unwrap();
    assert_eq!(problem(play(format!("glint-music://localhost/song?server={key}&id=1"))).kind, Kind::Disconnected);
}

#[test]
fn a_friends_server_is_only_there_for_the_jam() {
    let mock = Mock::start();
    let dir = Folder::new("guest");
    let state = MusicServer::default();
    let guest = run(state.connect_guest(&mock.typed("ok"))).unwrap();
    let play = |key: &str| run(state.play(&dir.file(), &format!("glint-music://localhost/song?server={key}&id=s%2F1+%C3%A9"), Some("bytes=0-3")));
    let ask = |key: &str, method: &str, params: &[(&str, &str)]| {
        let params = params.iter().map(|(k, v)| (k.to_string(), v.to_string())).collect();
        run(state.ask(&dir.file(), key, method, &params))
    };
    assert!(play(&guest.key).is_ok());
    assert!(ask(&guest.key, "ping", &[]).is_ok());
    assert!(ask(&guest.key, "scrobble", &[("id", "1")]).is_err());
    assert!(mock.asked("scrobble").is_empty());
    assert!(!dir.file().exists());
    assert!(MusicServer::default().guest().is_none());

    // Beside the person's own
    let own = run(state.connect(&dir.file(), &mock.typed("other"))).unwrap();
    assert_ne!(own.key, guest.key);
    assert!(ask(&own.key, "ping", &[]).is_ok() && ask(&guest.key, "ping", &[]).is_ok());
    assert!(!std::fs::read_to_string(dir.file()).unwrap().contains(&guest.key));

    // A wrong password changes nothing
    assert!(run(state.connect_guest(&Typed { secret: "wrong".into(), ..mock.typed("ok") })).is_err());
    assert!(play(&guest.key).is_ok());

    state.set_guest(None);
    assert_eq!(problem(play(&guest.key)).kind, Kind::Disconnected);
    assert!(ask(&own.key, "ping", &[]).is_ok());
}

#[test]
fn remembers_the_server_without_the_password() {
    let mock = Mock::start();
    let dir = Folder::new("saved");
    let info = run(MusicServer::default().connect(&dir.file(), &mock.typed("ok"))).unwrap();
    let saved = std::fs::read_to_string(dir.file()).unwrap();
    assert!(!saved.contains(PASSWORD) && !saved.contains("sésame"));
    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;
        assert_eq!(std::fs::metadata(dir.file()).unwrap().permissions().mode() & 0o777, 0o600);
    }

    // After a restart
    let state = MusicServer::default();
    let server = state.server(&dir.file()).unwrap().unwrap();
    assert_eq!(server.info(), info);
    assert!(run(server.ask("ping", true, [])).is_ok());

    state.disconnect(&dir.file()).unwrap();
    let left = std::fs::read_to_string(dir.file()).unwrap();
    assert!(!left.contains("token") && !left.contains("salt"), "{left}");
    assert!(MusicServer::default().server(&dir.file()).unwrap().is_none());
}

#[test]
fn a_server_with_a_new_address_keeps_its_songs() {
    let mock = Mock::start();
    let dir = Folder::new("moved");
    let state = MusicServer::default();
    let connect = |mode: &str| run(state.connect(&dir.file(), &mock.typed(mode))).unwrap().key;
    let first = connect("ok");
    assert_eq!(connect("new-address"), first);
    state.disconnect(&dir.file()).unwrap();
    assert_eq!(connect("ok"), first);
    // Another library with the same username
    assert_ne!(connect("other"), first);
}
