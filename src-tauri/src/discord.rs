//! Shows the current song as the person's Discord status, through the Discord app on this computer.
use serde::Deserialize;
use serde_json::{json, Value};
use std::{
    io::{self, Read, Write},
    sync::{
        atomic::{AtomicU8, Ordering},
        mpsc::{channel, Receiver, RecvTimeoutError, Sender},
        OnceLock,
    },
    time::{Duration, Instant},
};

/// Glint's application on Discord. It's public, and Discord shows its name.
const CLIENT_ID: &str = "1585454071719006453";
/// For songs whose cover isn't on the web, since Discord can't load it from this computer.
const ICON: &str = "https://glintmedia.app/icon.png";
/// Discord takes 5 updates in 20 seconds.
const MIN_GAP: Duration = Duration::from_secs(4);
/// The status is sent again this often, which notices when Discord was opened or restarted.
const REFRESH: Duration = Duration::from_secs(15);

const HANDSHAKE: u32 = 0;
const FRAME: u32 = 1;
const CLOSE: u32 = 2;
const PING: u32 = 3;
const PONG: u32 = 4;
/// Discord's answers are far smaller. Anything bigger isn't Discord.
const MAX_FRAME: usize = 1 << 20;

#[derive(Deserialize, Clone, PartialEq, Debug)]
#[serde(rename_all = "camelCase")]
pub struct Song {
    title: String,
    artist: String,
    album: String,
    cover_url: Option<String>,
    /// When the song began and ends, in milliseconds since 1970. Live streams have neither.
    started_at: Option<i64>,
    ends_at: Option<i64>,
    /// The link to the Jam that's on, once the person allowed a button for it.
    jam_url: Option<String>,
}

/// Discord refuses texts under 2 or over 128 characters.
fn fit(text: &str) -> Option<String> {
    let text: String = text.trim().chars().take(128).collect();
    match text.chars().count() {
        0 => None,
        // Discord ignores normal spaces at the end
        1 => Some(text + "\u{200b}"),
        _ => Some(text),
    }
}

/// Only links to a Jam, so nothing else can end up on someone's profile.
fn is_jam_link(url: &str) -> bool {
    url.strip_prefix("https://glintmedia.app/jam/")
        .is_some_and(|code| (8..=9).contains(&code.len()) && code.chars().all(|c| c.is_ascii_alphanumeric() || c == '-'))
}

fn activity(song: &Song) -> Value {
    let cover = song.cover_url.as_deref().filter(|url| url.starts_with("https://") && url.len() <= 256);
    let mut activity = json!({
        "type": 2, // "Listening to"
        "status_display_type": 2, // followed by the title in the member list, not "Glint"
        "details": fit(&song.title),
        "assets": { "large_image": cover.unwrap_or(ICON) },
    });
    if let Some(artist) = fit(&song.artist) {
        activity["state"] = artist.into();
    }
    if let Some(album) = fit(&song.album) {
        activity["assets"]["large_text"] = album.into();
    }
    if let (Some(start), Some(end)) = (song.started_at, song.ends_at) {
        activity["timestamps"] = json!({ "start": start, "end": end });
    }
    if let Some(url) = song.jam_url.as_deref().filter(|url| is_jam_link(url)) {
        activity["buttons"] = json!([{ "label": "Join my Jam", "url": url }]);
    }
    activity
}

struct Discord<S> {
    stream: S,
    nonce: u64,
}

impl<S: Read + Write> Discord<S> {
    fn open(stream: S) -> io::Result<Self> {
        let mut discord = Self { stream, nonce: 0 };
        discord.write(HANDSHAKE, &json!({ "v": 1, "client_id": CLIENT_ID }))?;
        let answer = discord.read()?;
        if answer["evt"] != "READY" {
            return Err(io::Error::other(format!("Discord refused: {}", answer["message"])));
        }
        Ok(discord)
    }

    /// Says what Discord did with this song. The connection still works when it was refused.
    fn show(&mut self, song: &Song) -> io::Result<u8> {
        self.nonce += 1;
        let nonce = self.nonce.to_string();
        let activity = activity(song);
        let wants_button = song.jam_url.is_some();
        let args = json!({ "pid": std::process::id(), "activity": activity });
        self.write(FRAME, &json!({ "cmd": "SET_ACTIVITY", "nonce": nonce, "args": args }))?;
        loop {
            let answer = self.read()?;
            if answer["nonce"] != nonce.as_str() {
                continue;
            }
            if answer["evt"] == "ERROR" {
                crate::problems::warn("Discord status", answer["data"]["message"].as_str().unwrap_or("not accepted"));
                return Ok(REFUSED);
            }
            if !wants_button {
                return Ok(SHOWN);
            }
            // The answer repeats what Discord made of it
            let kept = answer["data"]["buttons"].as_array().is_some_and(|buttons| !buttons.is_empty());
            if !kept {
                crate::problems::warn("Discord status", "Discord left out the button to join the Jam");
            }
            return Ok(if kept { WITH_BUTTON } else { WITHOUT_BUTTON });
        }
    }

    fn write(&mut self, op: u32, body: &Value) -> io::Result<()> {
        let body = body.to_string();
        let mut frame = Vec::with_capacity(body.len() + 8);
        frame.extend(op.to_le_bytes());
        frame.extend((body.len() as u32).to_le_bytes());
        frame.extend(body.as_bytes());
        // In one piece, because Discord on Windows reads whole messages
        self.stream.write_all(&frame)
    }

    fn read(&mut self) -> io::Result<Value> {
        loop {
            let mut head = [0; 8];
            self.stream.read_exact(&mut head)?;
            let [op, len] = [0, 4].map(|at| u32::from_le_bytes([head[at], head[at + 1], head[at + 2], head[at + 3]]));
            if len as usize > MAX_FRAME {
                return Err(io::Error::other("That isn't Discord."));
            }
            let mut body = vec![0; len as usize];
            self.stream.read_exact(&mut body)?;
            let body: Value = serde_json::from_slice(&body)?;
            match op {
                PING => self.write(PONG, &body)?,
                CLOSE => return Err(io::Error::other(format!("Discord closed: {}", body["message"]))),
                _ => return Ok(body),
            }
        }
    }
}

/// How long an answer may take. Discord can hang, and then a read would never end.
const PATIENCE: Duration = Duration::from_secs(10);

/// Windows has no timeout for reading from a pipe, so this looks whether there's something before it reads.
#[cfg(windows)]
struct Pipe(std::fs::File, Duration);

#[cfg(windows)]
impl Read for Pipe {
    fn read(&mut self, buf: &mut [u8]) -> io::Result<usize> {
        use std::os::windows::io::AsRawHandle;
        use windows::Win32::{Foundation::HANDLE, System::Pipes::PeekNamedPipe};
        let asked = Instant::now();
        loop {
            let mut waiting = 0;
            // SAFETY: the pipe is open for as long as `self`, and only the number is asked for
            unsafe { PeekNamedPipe(HANDLE(self.0.as_raw_handle()), None, 0, None, Some(&mut waiting), None) }.map_err(io::Error::other)?;
            if waiting > 0 {
                return self.0.read(buf);
            }
            if asked.elapsed() >= self.1 {
                return Err(io::ErrorKind::TimedOut.into());
            }
            std::thread::sleep(Duration::from_millis(20));
        }
    }
}

#[cfg(windows)]
impl Write for Pipe {
    fn write(&mut self, buf: &[u8]) -> io::Result<usize> {
        self.0.write(buf)
    }
    fn flush(&mut self) -> io::Result<()> {
        self.0.flush()
    }
}

#[cfg(windows)]
fn connect() -> io::Result<Pipe> {
    (0..10)
        .find_map(|i| std::fs::OpenOptions::new().read(true).write(true).open(format!(r"\\.\pipe\discord-ipc-{i}")).ok())
        .map(|file| Pipe(file, PATIENCE))
        .ok_or_else(|| io::ErrorKind::NotFound.into())
}

#[cfg(unix)]
fn connect() -> io::Result<std::os::unix::net::UnixStream> {
    use std::{os::unix::net::UnixStream, path::PathBuf};
    let base = ["XDG_RUNTIME_DIR", "TMPDIR", "TMP", "TEMP"]
        .iter()
        .find_map(std::env::var_os)
        .map_or_else(|| PathBuf::from("/tmp"), PathBuf::from);
    // Discord from Flatpak and Snap keeps its socket in a folder of its own
    let stream = ["", "app/com.discordapp.Discord", "snap.discord"]
        .iter()
        .flat_map(|folder| (0..10).map(move |i| (folder, i)))
        .find_map(|(folder, i)| UnixStream::connect(base.join(folder).join(format!("discord-ipc-{i}"))).ok())
        .ok_or(io::ErrorKind::NotFound)?;
    stream.set_read_timeout(Some(PATIENCE))?;
    Ok(stream)
}

const IDLE: u8 = 0;
const SHOWN: u8 = 1;
const MISSING: u8 = 2;
const REFUSED: u8 = 3;
/// The song is there, and so is the button for the Jam.
const WITH_BUTTON: u8 = 4;
/// There should be a button, but Discord dropped it.
const WITHOUT_BUTTON: u8 = 5;
static STATE: AtomicU8 = AtomicU8::new(IDLE);

/// Runs on its own thread, because Discord can take a while to answer.
fn run<S: Read + Write>(songs: Receiver<Option<Song>>, connect: impl Fn() -> io::Result<S>, report: impl Fn(u8)) {
    let mut wanted: Option<Song> = None;
    let mut discord: Option<Discord<S>> = None;
    let mut last_sent: Option<Instant> = None;
    loop {
        let next = if wanted.is_some() { songs.recv_timeout(REFRESH) } else { songs.recv().map_err(|_| RecvTimeoutError::Disconnected) };
        match next {
            Ok(song) => wanted = song,
            Err(RecvTimeoutError::Timeout) => {}
            Err(RecvTimeoutError::Disconnected) => return,
        }
        // While someone skips through songs, only the last one is worth sending
        while let Some(rest) = last_sent.and_then(|at| MIN_GAP.checked_sub(at.elapsed())).filter(|_| wanted.is_some()) {
            match songs.recv_timeout(rest) {
                Ok(song) => wanted = song,
                Err(RecvTimeoutError::Timeout) => break,
                Err(RecvTimeoutError::Disconnected) => return,
            }
        }
        let Some(song) = &wanted else {
            // Discord takes the status down when the connection closes
            discord = None;
            report(IDLE);
            continue;
        };
        last_sent = Some(Instant::now());
        // The second try is for when Discord was restarted
        let shown = (0..2).find_map(|_| {
            let mut open = match discord.take() {
                Some(open) => open,
                None => connect().and_then(Discord::open).ok()?,
            };
            let shown = open.show(song).ok()?;
            discord = Some(open);
            Some(shown)
        });
        report(shown.unwrap_or(MISSING));
    }
}

/// Null takes the status down.
#[tauri::command]
pub fn set_discord_status(song: Option<Song>) {
    static SONGS: OnceLock<Sender<Option<Song>>> = OnceLock::new();
    if song.is_none() && SONGS.get().is_none() {
        return;
    }
    let songs = SONGS.get_or_init(|| {
        let (sender, receiver) = channel();
        std::thread::spawn(move || run(receiver, connect, |state| STATE.store(state, Ordering::Relaxed)));
        sender
    });
    let _ = songs.send(song);
}

#[tauri::command]
pub fn get_discord_state() -> &'static str {
    match STATE.load(Ordering::Relaxed) {
        SHOWN => "shown",
        MISSING => "missing",
        REFUSED => "refused",
        WITH_BUTTON => "with-button",
        WITHOUT_BUTTON => "without-button",
        _ => "idle",
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::io::Cursor;

    fn song() -> Song {
        Song { title: "Song".into(), artist: "A".into(), album: "".into(), cover_url: None, started_at: Some(1000), ends_at: Some(5000), jam_url: None }
    }

    /// Answers from a script, and keeps what was sent.
    struct Fake {
        answers: Cursor<Vec<u8>>,
        sent: Vec<u8>,
    }
    impl Read for Fake {
        fn read(&mut self, buf: &mut [u8]) -> io::Result<usize> {
            self.answers.read(buf)
        }
    }
    impl Write for Fake {
        fn write(&mut self, buf: &[u8]) -> io::Result<usize> {
            self.sent.write(buf)
        }
        fn flush(&mut self) -> io::Result<()> {
            Ok(())
        }
    }
    fn fake(answers: &[(u32, Value)]) -> Fake {
        let mut bytes = Vec::new();
        for (op, body) in answers {
            let body = body.to_string();
            bytes.extend(op.to_le_bytes());
            bytes.extend((body.len() as u32).to_le_bytes());
            bytes.extend(body.as_bytes());
        }
        Fake { answers: Cursor::new(bytes), sent: Vec::new() }
    }
    fn sent(fake: &Fake) -> Vec<(u32, Value)> {
        let mut rest = &fake.sent[..];
        let mut frames = Vec::new();
        while !rest.is_empty() {
            let number = |at: usize| u32::from_le_bytes(rest[at..at + 4].try_into().unwrap());
            let (op, end) = (number(0), 8 + number(4) as usize);
            frames.push((op, serde_json::from_slice(&rest[8..end]).unwrap()));
            rest = &rest[end..];
        }
        frames
    }

    #[cfg(windows)]
    #[test]
    fn a_pipe_without_an_answer_gives_up() {
        let (reader, mut writer) = io::pipe().unwrap();
        let mut pipe = Pipe(std::os::windows::io::OwnedHandle::from(reader).into(), Duration::from_millis(200));
        writer.write_all(b"half").unwrap();
        let mut buf = [0; 8];
        let start = Instant::now();
        assert_eq!(pipe.read_exact(&mut buf).unwrap_err().kind(), io::ErrorKind::TimedOut);
        assert_eq!(&buf[..4], b"half");
        assert!(start.elapsed() < Duration::from_secs(5));
        // Discord closed
        drop(writer);
        assert_ne!(pipe.read(&mut buf).unwrap_err().kind(), io::ErrorKind::TimedOut);
    }

    #[test]
    fn describes_a_song_within_discords_limits() {
        let plain = activity(&song());
        assert_eq!(plain["details"], "Song");
        assert_eq!(plain["state"], "A\u{200b}");
        assert_eq!(plain["assets"], json!({ "large_image": ICON }));
        assert_eq!(plain["timestamps"], json!({ "start": 1000, "end": 5000 }));

        let full = activity(&Song {
            title: "é".repeat(200),
            artist: " ".into(),
            album: "Album".into(),
            cover_url: Some("https://i.scdn.co/image/1".into()),
            ends_at: None,
            ..song()
        });
        assert_eq!(full["details"].as_str().unwrap().chars().count(), 128);
        assert!(full.get("state").is_none() && full.get("timestamps").is_none());
        assert_eq!(full["assets"], json!({ "large_image": "https://i.scdn.co/image/1", "large_text": "Album" }));
        for private in ["data:image/png;base64,AAAA", "http://127.0.0.1/cover", "C:\\cover.png"] {
            assert_eq!(activity(&Song { cover_url: Some(private.into()), ..song() })["assets"]["large_image"], ICON);
        }
    }

    #[test]
    fn offers_to_join_only_a_jam() {
        assert!(activity(&song()).get("buttons").is_none());
        let with = |url: &str| activity(&Song { jam_url: Some(url.into()), ..song() });
        let link = "https://glintmedia.app/jam/ABCD-2345";
        assert_eq!(with(link)["buttons"], json!([{ "label": "Join my Jam", "url": link }]));
        for other in ["https://example.com/jam/ABCD-2345", "https://glintmedia.app/jam/", "https://glintmedia.app/jam/../looks", "https://glintmedia.app/jam/ABCD?a=b"] {
            assert!(with(other).get("buttons").is_none(), "{other}");
        }
    }

    /// Glint leaves the link out when there's no Jam.
    #[test]
    fn reads_a_song_without_a_jam() {
        let read: Song = serde_json::from_value(json!({ "title": "Song", "artist": "A", "album": "", "coverUrl": null, "startedAt": 1000, "endsAt": 5000 })).unwrap();
        assert_eq!(read, song());
    }

    #[test]
    fn talks_the_way_discord_does() {
        let mut discord = Discord::open(fake(&[
            (FRAME, json!({ "evt": "READY" })),
            (PING, json!({ "n": 7 })),
            (FRAME, json!({ "nonce": "other" })),
            (FRAME, json!({ "nonce": "1", "evt": null })),
            (FRAME, json!({ "nonce": "2", "evt": "ERROR", "data": { "message": "bad song" } })),
            (CLOSE, json!({ "message": "bye" })),
        ]))
        .unwrap();
        assert_eq!(discord.show(&song()).unwrap(), SHOWN);
        assert_eq!(discord.show(&song()).unwrap(), REFUSED);
        assert!(discord.show(&song()).is_err());
        let frames = sent(&discord.stream);
        assert_eq!(frames[0], (HANDSHAKE, json!({ "v": 1, "client_id": CLIENT_ID })));
        assert_eq!(frames[1].1["args"]["activity"]["details"], "Song");
        assert_eq!(frames[2], (PONG, json!({ "n": 7 })));
    }

    #[test]
    fn says_whether_discord_kept_the_button() {
        let link = "https://glintmedia.app/jam/ABCD-2345";
        let mut discord = Discord::open(fake(&[
            (FRAME, json!({ "evt": "READY" })),
            (FRAME, json!({ "nonce": "1", "evt": null, "data": { "name": "Glint", "buttons": ["Join my Jam"], "metadata": { "button_urls": [link] } } })),
            (FRAME, json!({ "nonce": "2", "evt": null, "data": { "name": "Glint" } })),
        ]))
        .unwrap();
        let with = Song { jam_url: Some(link.into()), ..song() };
        assert_eq!(discord.show(&with).unwrap(), WITH_BUTTON);
        assert_eq!(discord.show(&with).unwrap(), WITHOUT_BUTTON);
        let sent = &sent(&discord.stream)[1].1["args"]["activity"];
        assert_eq!(sent["type"], 2);
        assert_eq!(sent["buttons"], json!([{ "label": "Join my Jam", "url": link }]));
    }

    #[test]
    fn reports_what_happened_and_reconnects() {
        let ready = (FRAME, json!({ "evt": "READY" }));
        // Each connection answers once, then it's gone
        let answers = [json!({ "nonce": "1", "evt": null }), json!({ "nonce": "1", "evt": "ERROR" })];
        for (answer, expected) in answers.into_iter().zip([SHOWN, REFUSED]) {
            let (songs, receiver) = channel();
            let (states, seen) = channel();
            let frames = [ready.clone(), (FRAME, answer)];
            let thread = std::thread::spawn(move || run(receiver, || Ok(fake(&frames)), |state| states.send(state).unwrap()));
            songs.send(Some(song())).unwrap();
            assert_eq!(seen.recv().unwrap(), expected);
            songs.send(None).unwrap();
            assert_eq!(seen.recv().unwrap(), IDLE);
            drop(songs);
            thread.join().unwrap();
        }
        let (songs, receiver) = channel();
        let (states, seen) = channel();
        std::thread::spawn(move || run::<Fake>(receiver, || Err(io::ErrorKind::NotFound.into()), |state| states.send(state).unwrap()));
        songs.send(Some(song())).unwrap();
        assert_eq!(seen.recv().unwrap(), MISSING);
    }

    #[test]
    fn gives_up_on_anything_else() {
        assert!(Discord::open(fake(&[(CLOSE, json!({ "message": "Invalid Client ID" }))])).is_err());
        assert!(Discord::open(Fake { answers: Cursor::new(vec![0xff; 64]), sent: vec![] }).is_err());
        assert!(Discord::open(fake(&[])).is_err());
    }

    /// Needs Discord to be open. Only says hello, so nothing shows on the profile.
    #[test]
    #[ignore]
    fn discord_knows_glint() {
        Discord::open(connect().unwrap()).unwrap();
    }
}
