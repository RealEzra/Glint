//! Follows Spotify, Apple Music and VLC on macOS. They can be read and controlled with Apple events,
//! which macOS lets people allow or refuse for each app. Music sites in browsers are followed too, but
//! can't be controlled. macOS has no public way to see what other apps play.

use super::{NativeMediaState, COVER_TRIES};
use browsers::Heard;
use base64::{engine::general_purpose::STANDARD as BASE64, Engine};
use serde::Deserialize;
use std::io::{BufRead, BufReader};
use std::process::{Command, Stdio};
use std::sync::{Mutex, MutexGuard, Once};
use std::time::{Duration, Instant};

#[path = "browsers_macos.rs"]
mod browsers;

const PLAYERS_SCRIPT: &str = include_str!("mac_players.js");
const APPLE_MUSIC: &str = "com.apple.Music";
/// Stands for all browsers
const BROWSER: &str = "browser";

/// Saves the cover of the song in Apple Music, which has no address for it.
const COVER_SCRIPT: &str = r#"on run {target}
    tell application id "com.apple.Music" to set cover to raw data of artwork 1 of current track
    set output to open for access (POSIX file target) with write permission
    try
        set eof output to 0
        write cover to output
    end try
    close access output
end run"#;

#[derive(Clone, Debug, Default, Deserialize)]
#[serde(rename_all = "camelCase", default)]
struct Player {
    id: String,
    title: String,
    artist: Option<String>,
    album: Option<String>,
    cover_url: Option<String>,
    is_playing: bool,
    /// Both in seconds
    position: Option<f64>,
    duration: Option<f64>,
    /// Only for browsers
    #[serde(skip)]
    site: Option<&'static str>,
}

impl From<&Heard> for Player {
    fn from(heard: &Heard) -> Self {
        Self {
            id: BROWSER.into(),
            title: heard.song.title.clone(),
            artist: heard.song.artist.clone(),
            is_playing: heard.is_playing,
            position: Some(heard.position.as_secs_f64()),
            site: Some(heard.song.site),
            ..Self::default()
        }
    }
}

struct Players {
    found: Vec<Player>,
    read_at: Option<Instant>,
    /// The app Glint shows and controls
    current: Option<String>,
}

static PLAYERS: Mutex<Players> = Mutex::new(Players { found: Vec::new(), read_at: None, current: None });

fn players() -> MutexGuard<'static, Players> {
    PLAYERS.lock().unwrap_or_else(|e| e.into_inner())
}

fn players_command() -> Command {
    let mut command = Command::new("/usr/bin/osascript");
    command.args(["-l", "JavaScript", "-e", PLAYERS_SCRIPT]).stdin(Stdio::null());
    command
}

fn follow_players() {
    static STARTED: Once = Once::new();
    STARTED.call_once(|| {
        std::thread::spawn(|| loop {
            if let Ok(mut child) = players_command().stdout(Stdio::piped()).stderr(Stdio::null()).spawn() {
                if let Some(stdout) = child.stdout.take() {
                    for line in BufReader::new(stdout).lines().map_while(Result::ok) {
                        if let Ok(found) = serde_json::from_str(&line) {
                            let mut players = players();
                            players.found = found;
                            players.read_at = Some(Instant::now());
                        }
                    }
                }
                let _ = child.kill();
                let _ = child.wait();
            }
            players().found.clear();
            std::thread::sleep(Duration::from_secs(5));
        });
    });
}

/// The app to show: one that plays goes first, and then the one already shown. A browser only wins from
/// apps that don't play, because it tells less.
fn pick<'a>(found: &'a [Player], current: Option<&str>) -> Option<&'a Player> {
    found
        .iter()
        .filter(|p| !p.title.is_empty())
        .min_by_key(|p| (!p.is_playing, p.is_playing && p.id == BROWSER, Some(p.id.as_str()) != current))
}

fn to_ms(seconds: Option<f64>) -> u64 {
    // A cast from a float can't overflow, and turns NaN and negative numbers into 0
    (seconds.unwrap_or(0.0) * 1000.0) as u64
}

fn to_state(player: &Player, age: Duration, cover: Option<String>) -> NativeMediaState {
    let duration_ms = to_ms(player.duration);
    let mut position_ms = to_ms(player.position);
    if player.is_playing {
        position_ms += age.as_millis() as u64;
    }
    if duration_ms > 0 {
        position_ms = position_ms.min(duration_ms);
    }
    NativeMediaState {
        active: true,
        source_app: match (player.site, player.id.as_str()) {
            (Some(site), _) => site,
            (_, "com.spotify.client") => "Spotify",
            (_, APPLE_MUSIC) => "Apple Music",
            _ => "VLC",
        }
        .into(),
        title: player.title.clone(),
        artist: player.artist.clone().unwrap_or_default(),
        album: player.album.clone().unwrap_or_default(),
        cover_data_url: cover,
        is_playing: player.is_playing,
        position_ms,
        duration_ms,
        speed: None,
        own: false,
    }
}

fn read_apple_music_cover() -> Option<String> {
    static ONE_AT_A_TIME: Mutex<()> = Mutex::new(());
    let _guard = ONE_AT_A_TIME.lock().unwrap_or_else(|e| e.into_inner());
    // Only this person can open this folder on macOS
    let path = std::env::temp_dir().join(format!("glint-cover-{}", std::process::id()));
    let saved = Command::new("/usr/bin/osascript")
        .args(["-e", COVER_SCRIPT])
        .arg(&path)
        .output()
        .is_ok_and(|out| out.status.success());
    let bytes = std::fs::read(&path);
    let _ = std::fs::remove_file(&path);
    let bytes = bytes.ok().filter(|b| saved && !b.is_empty())?;
    let mime = if bytes.starts_with(&[0x89, 0x50, 0x4E, 0x47]) { "image/png" } else { "image/jpeg" };
    Some(format!("data:{};base64,{}", mime, BASE64.encode(&bytes)))
}

pub fn read_media_state(last_track_key: &mut String, last_cover: &mut Option<String>) -> NativeMediaState {
    follow_players();
    browsers::follow();
    let heard = browsers::heard();
    let (player, read_at) = {
        let mut players = players();
        let mut found = players.found.clone();
        found.extend(heard.as_ref().map(Player::from));
        let picked = pick(&found, players.current.as_deref()).cloned();
        players.current = picked.as_ref().map(|p| p.id.clone());
        let read_at = match &picked {
            Some(p) if p.id == BROWSER => heard.map(|h| h.read_at),
            _ => players.read_at,
        };
        let (Some(player), Some(read_at)) = (picked, read_at) else {
            return NativeMediaState::default();
        };
        (player, read_at)
    };

    let track_key = format!("{}::{}::{:?}::{:?}", player.id, player.title, player.artist, player.album);
    COVER_TRIES.with_borrow_mut(|tries| {
        let album = player.album.as_deref().unwrap_or_default();
        tries.update((&track_key, album), (&mut *last_track_key, &mut *last_cover), Instant::now(), || {
            if player.id == APPLE_MUSIC {
                read_apple_music_cover()
            } else {
                player.cover_url.clone().filter(|url| url.starts_with("http"))
            }
        })
    });
    to_state(&player, read_at.elapsed(), last_cover.clone())
}

fn control(action: &str, seconds: f64) -> Result<(), String> {
    let id = players().current.clone().ok_or("No active media session")?;
    if id == BROWSER {
        return Err("Glint can't control music in a browser on a Mac. Use the browser instead.".into());
    }
    let out = players_command()
        .args([id.as_str(), action, &seconds.to_string()])
        .output()
        .map_err(|e| e.to_string())?;
    if out.status.success() {
        Ok(())
    } else {
        Err(String::from_utf8_lossy(&out.stderr).trim().to_string())
    }
}

pub fn toggle_play() -> Result<(), String> {
    control("toggle_play", 0.0)
}

pub fn next_track() -> Result<(), String> {
    control("next", 0.0)
}

pub fn previous_track() -> Result<(), String> {
    control("previous", 0.0)
}

pub fn seek_ms(position_ms: u64) -> Result<(), String> {
    control("seek", position_ms as f64 / 1000.0)
}

/// The volume of the speakers or headphones in use, from CoreAudio.
mod volume {
    use crate::core_audio::{address, get, set, Address, DEFAULT_OUTPUT, SYSTEM};

    // Loading AudioToolbox adds the main volume to devices that only have one for each channel
    #[link(name = "AudioToolbox", kind = "framework")]
    unsafe extern "C" {}

    const MAIN_VOLUME: Address = address(b"vmvc", b"outp");
    const MUTE: Address = address(b"mute", b"outp");

    pub fn read() -> Result<u8, String> {
        let device: u32 = get(SYSTEM, &DEFAULT_OUTPUT)?;
        if get::<u32>(device, &MUTE).is_ok_and(|muted| muted != 0) {
            return Ok(0);
        }
        let volume: f32 = get(device, &MAIN_VOLUME)?;
        Ok((volume * 100.0).round().clamp(0.0, 100.0) as u8)
    }

    pub fn write(percent: u8) -> Result<(), String> {
        let device: u32 = get(SYSTEM, &DEFAULT_OUTPUT)?;
        if percent > 0 {
            // Some devices can't be muted
            let _ = set(device, &MUTE, 0u32);
        }
        set(device, &MAIN_VOLUME, f32::from(percent.min(100)) / 100.0)
    }
}

pub fn get_volume() -> Result<u8, String> {
    volume::read()
}

pub fn set_volume(percent: u8) -> Result<(), String> {
    volume::write(percent)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn player(id: &str, is_playing: bool) -> Player {
        Player { id: id.into(), title: "Song".into(), is_playing, ..Default::default() }
    }

    fn picked<'a>(found: &'a [Player], current: Option<&str>) -> Option<&'a str> {
        pick(found, current).map(|p| p.id.as_str())
    }

    #[test]
    fn shows_the_app_that_plays() {
        let found = [player("a", false), player("b", true)];
        assert_eq!(picked(&found, Some("a")), Some("b"));
    }

    #[test]
    fn prefers_an_app_that_plays_over_a_browser() {
        let found = [player(BROWSER, true), player("a", true)];
        assert_eq!(picked(&found, Some(BROWSER)), Some("a"));
        assert_eq!(picked(&[player(BROWSER, true), player("a", false)], Some("a")), Some(BROWSER));
        assert_eq!(picked(&[player("a", false), player(BROWSER, false)], Some(BROWSER)), Some(BROWSER));
    }

    #[test]
    fn stays_with_the_same_app() {
        assert_eq!(picked(&[player("a", true), player("b", true)], Some("b")), Some("b"));
        assert_eq!(picked(&[player("a", false), player("b", false)], Some("b")), Some("b"));
        assert_eq!(picked(&[player("a", false)], Some("b")), Some("a"));
        assert_eq!(picked(&[], Some("b")), None);
    }

    #[test]
    fn reads_a_line_and_counts_on_while_playing() {
        let line = r#"[{"id":"com.spotify.client","title":"Song","artist":"A","album":null,
            "isPlaying":true,"position":10.5,"duration":12}]"#;
        let mut found: Vec<Player> = serde_json::from_str(line).unwrap();
        let state = to_state(&found[0], Duration::from_millis(400), None);
        assert_eq!((state.source_app.as_str(), state.album.as_str()), ("Spotify", ""));
        assert_eq!((state.position_ms, state.duration_ms), (10_900, 12_000));
        assert_eq!(to_state(&found[0], Duration::from_secs(60), None).position_ms, 12_000);

        found[0].is_playing = false;
        assert_eq!(to_state(&found[0], Duration::from_secs(60), None).position_ms, 10_500);
    }

    #[test]
    fn accepts_streams_without_a_length() {
        let found: Vec<Player> =
            serde_json::from_str(r#"[{"id":"org.videolan.vlc","title":"Radio","isPlaying":true,"position":-1}]"#).unwrap();
        let state = to_state(&found[0], Duration::from_secs(2), None);
        assert_eq!((state.position_ms, state.duration_ms), (2000, 0));
    }

    /// Run by hand with a music app open: `cargo test --lib follows_this_mac -- --ignored --nocapture`
    #[test]
    #[ignore]
    fn follows_this_mac() {
        let (mut key, mut cover) = (String::new(), None);
        println!("volume: {:?}", get_volume());
        for _ in 0..10 {
            println!("{:?}", read_media_state(&mut key, &mut cover));
            std::thread::sleep(Duration::from_millis(550));
        }
    }
}
