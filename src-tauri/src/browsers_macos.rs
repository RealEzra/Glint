//! Follows music sites in browsers on macOS. A browser's tabs are only read while it plays sound, and
//! only tabs on the sites below are kept. All there is to go on is the title of the tab, so there's
//! no length, no album and no way to control the music.

use crate::core_audio::{self, PlayingProcess};
use serde::Deserialize;
use std::io::{BufRead, BufReader, Write};
use std::process::{Child, ChildStdin, ChildStdout, Command, Stdio};
use std::sync::{Mutex, Once};
use std::time::{Duration, Instant};

const BROWSERS_SCRIPT: &str = include_str!("mac_browsers.js");
const SAFARI: &str = "com.apple.Safari";
const WEBKIT_SOUND: &str = "com.apple.WebKit.GPU";

const BROWSERS: [&str; 11] = [
    SAFARI,
    "com.google.Chrome",
    "com.google.Chrome.beta",
    "com.google.Chrome.canary",
    "org.chromium.Chromium",
    "com.brave.Browser",
    "com.microsoft.edgemac",
    "com.vivaldi.Vivaldi",
    "com.operasoftware.Opera",
    "com.operasoftware.OperaGX",
    "company.thebrowser.Browser",
];

/// How long a song stays, paused, after its browser goes silent.
const KEEP_PAUSED: Duration = Duration::from_secs(300);

/// Gets the title of the tab and the first part of its path, and gives the title and artist.
type Parse = fn(&str, &str) -> Option<(String, Option<String>)>;

/// The first one that fits is used, so YouTube Music comes before YouTube.
const SITES: [(&str, &str, Parse); 8] = [
    ("music.youtube.com", "YouTube Music", youtube_music),
    ("youtube.com", "YouTube", youtube),
    ("open.spotify.com", "Spotify", spotify),
    ("soundcloud.com", "SoundCloud", soundcloud),
    ("tidal.com", "TIDAL", tidal),
    ("deezer.com", "Deezer", deezer),
    ("bandcamp.com", "Bandcamp", bandcamp),
    ("music.apple.com", "Apple Music", apple_music),
];

#[derive(Clone, Debug, PartialEq)]
pub struct Song {
    browser: String,
    pub site: &'static str,
    pub title: String,
    pub artist: Option<String>,
}

#[derive(Clone, Debug)]
pub struct Heard {
    pub song: Song,
    pub is_playing: bool,
    /// How long Glint has heard this song. Its real position isn't known.
    pub position: Duration,
    pub read_at: Instant,
}

static HEARD: Mutex<Option<Heard>> = Mutex::new(None);

pub fn heard() -> Option<Heard> {
    HEARD.lock().unwrap_or_else(|e| e.into_inner()).clone()
}

pub fn follow() {
    static STARTED: Once = Once::new();
    STARTED.call_once(|| {
        std::thread::spawn(|| {
            let mut script = None;
            let mut tabs = OpenSongs::default();
            loop {
                let heard = next(heard(), &mut tabs, &mut script);
                if heard.is_none() {
                    tabs = OpenSongs::default();
                }
                *HEARD.lock().unwrap_or_else(|e| e.into_inner()) = heard;
                std::thread::sleep(Duration::from_secs(1));
            }
        });
    });
}

fn next(before: Option<Heard>, open: &mut OpenSongs, script: &mut Option<Script>) -> Option<Heard> {
    let playing = playing_browsers(&core_audio::playing_processes(), core_audio::process_name);
    if playing.is_empty() {
        let paused = before.filter(|h| h.is_playing || h.read_at.elapsed() < KEEP_PAUSED);
        if paused.is_none() {
            // Ends the script
            *script = None;
        }
        return paused.map(|h| if h.is_playing { h.paused() } else { h });
    }

    if script.is_none() {
        *script = Script::start();
    }
    let Some(tabs) = script.as_mut().and_then(|s| s.ask(&playing)) else {
        *script = None;
        return None;
    };
    let started = !before.as_ref().is_some_and(|h| h.is_playing);
    open.update(tabs.iter().filter_map(|tab| Some((tab.song()?, tab.in_front))).collect(), started);
    let song = open.0.last()?.clone();
    let position = match before {
        Some(h) if h.song == song => h.position_now(),
        _ => Duration::ZERO,
    };
    Some(Heard { song, is_playing: true, position, read_at: Instant::now() })
}

impl Heard {
    pub fn position_now(&self) -> Duration {
        if self.is_playing { self.position + self.read_at.elapsed() } else { self.position }
    }

    fn paused(self) -> Self {
        Self { position: self.position_now(), is_playing: false, read_at: Instant::now(), ..self }
    }
}

/// The songs in open tabs, the one most likely to be playing last.
#[derive(Default)]
struct OpenSongs(Vec<Song>);

impl OpenSongs {
    /// Browsers don't tell which tab plays, but a title that just changed is a good sign. So is the tab
    /// in front when the sound starts.
    fn update(&mut self, mut found: Vec<(Song, bool)>, started: bool) {
        self.0.retain(|song| found.iter().any(|(other, _)| other == song));
        if started {
            self.0.sort_by_key(|song| found.iter().any(|(other, in_front)| *in_front && other == song));
        }
        found.sort_by_key(|(_, in_front)| *in_front);
        for (song, _) in found {
            if !self.0.contains(&song) {
                self.0.push(song);
            }
        }
    }
}

/// Browsers often play from a helper with another ID. Safari's belongs to every app that shows web pages,
/// Glint included, so its name has to say it's Safari's: "Safari Graphics and Media".
fn playing_browsers(playing: &[PlayingProcess], name_of: impl Fn(i32) -> Option<String>) -> Vec<&'static str> {
    BROWSERS
        .into_iter()
        .filter(|browser| {
            playing.iter().any(|process| {
                let id = process.bundle_id.to_lowercase();
                let browser_id = browser.to_lowercase();
                let helper = id.strip_prefix(&browser_id).is_some_and(|rest| {
                    rest.is_empty() || rest == ".helper" || rest.starts_with(".helper.")
                });
                helper
                    || (*browser == SAFARI
                        && process.bundle_id == WEBKIT_SOUND
                        && name_of(process.pid)
                            .is_some_and(|name| name.contains("Safari") && !name.contains("Technology Preview")))
            })
        })
        .collect()
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
struct Tab {
    browser: String,
    site: String,
    page: String,
    title: String,
    in_front: bool,
}

impl Tab {
    fn song(&self) -> Option<Song> {
        let (_, site, parse) = SITES.iter().find(|(host, ..)| *host == self.site)?;
        let (title, artist) = parse(&clean(&self.title), &self.page)?;
        let title = title.trim().to_string();
        let artist = artist.map(|a| a.trim().to_string()).filter(|a| !a.is_empty());
        (!title.is_empty()).then(|| Song { browser: self.browser.clone(), site, title, artist })
    }
}

/// `osascript`, waiting to be asked. It ends by itself when Glint does.
struct Script {
    child: Child,
    input: ChildStdin,
    output: BufReader<ChildStdout>,
}

impl Script {
    fn start() -> Option<Self> {
        let mut child = Command::new("/usr/bin/osascript")
            .args(["-l", "JavaScript", "-e", BROWSERS_SCRIPT])
            .args(SITES.map(|(host, ..)| host))
            .stdin(Stdio::piped())
            .stdout(Stdio::piped())
            .stderr(Stdio::null())
            .spawn()
            .ok()?;
        let (input, output) = (child.stdin.take()?, BufReader::new(child.stdout.take()?));
        Some(Self { child, input, output })
    }

    fn ask(&mut self, browsers: &[&str]) -> Option<Vec<Tab>> {
        let question = serde_json::to_string(browsers).ok()?;
        self.input.write_all(format!("{question}\n").as_bytes()).ok()?;
        let mut answer = String::new();
        self.output.read_line(&mut answer).ok()?;
        serde_json::from_str(&answer).ok()
    }
}

impl Drop for Script {
    fn drop(&mut self) {
        let _ = self.child.kill();
        let _ = self.child.wait();
    }
}

/// Removes invisible marks and a number of notifications, like in "(3) Song - YouTube".
fn clean(title: &str) -> String {
    let title = title.replace(['\u{200e}', '\u{200f}', '\u{fe0e}', '\u{fe0f}'], "").replace('\u{a0}', " ");
    let title = title.trim();
    let counted = title.strip_prefix('(').and_then(|rest| rest.split_once(") "));
    match counted {
        Some((count, rest)) if !count.is_empty() && count.chars().all(|c| c.is_ascii_digit() || c == '+') => rest.trim().into(),
        _ => title.into(),
    }
}

fn song(title: &str, artist: &str) -> Option<(String, Option<String>)> {
    Some((title.into(), Some(artist.into())))
}

fn strip_any<'a>(title: &'a str, endings: &[&str]) -> Option<&'a str> {
    endings.iter().find_map(|ending| title.strip_suffix(ending))
}

/// "Song | YouTube Music", and only "YouTube Music" when nothing plays. The artist isn't there.
fn youtube_music(title: &str, page: &str) -> Option<(String, Option<String>)> {
    let song = strip_any(title, &[" | YouTube Music", " - YouTube Music"]).or_else(|| (page == "watch").then_some(title))?;
    (song != "YouTube Music").then(|| (song.into(), None))
}

/// "Artist - Song (Official Video) - YouTube" for most music, or only the name of the video.
fn youtube(title: &str, page: &str) -> Option<(String, Option<String>)> {
    if page != "watch" {
        return None;
    }
    let video = without_video_notes(title.strip_suffix(" - YouTube")?);
    match video.split_once(" - ").or_else(|| video.split_once(" – ")) {
        Some((artist, name)) => song(name, artist),
        None => Some((video.into(), None)),
    }
}

/// Lyrics are found by title, so "(Official Video)" and the like have to go.
fn without_video_notes(mut title: &str) -> &str {
    const NOTES: [&str; 7] = ["official", "video", "audio", "lyric", "visuali", "4k", "hd"];
    loop {
        title = title.trim_end();
        let open = match title.chars().last() {
            Some(')') => '(',
            Some(']') => '[',
            _ => return title,
        };
        match title.rfind(open) {
            Some(at) if at > 0 && NOTES.iter().any(|note| title[at..].to_lowercase().contains(note)) => title = &title[..at],
            _ => return title,
        }
    }
}

/// "Song • Artist" while playing. Other titles are about the page.
fn spotify(title: &str, _page: &str) -> Option<(String, Option<String>)> {
    if title.ends_with("| Spotify") {
        return None;
    }
    let (name, artist) = title.rsplit_once(" • ").or_else(|| title.rsplit_once(" · "))?;
    song(name, artist)
}

/// "Song by Artist" or "Song in Playlist" while playing, after a "▶" in some browsers. Titles about the
/// page name SoundCloud.
fn soundcloud(title: &str, _page: &str) -> Option<(String, Option<String>)> {
    if title.starts_with("SoundCloud") || title.ends_with("SoundCloud") {
        return None;
    }
    let playing = title.trim_start_matches(['▶', ' ']);
    match playing.rsplit_once(" by ") {
        Some((name, artist)) => song(name, artist),
        None => playing.rsplit_once(" in ").map(|(name, _)| (name.into(), None)),
    }
}

/// "Song - Artist" while playing. Pages say "Song by Artist on TIDAL".
fn tidal(title: &str, _page: &str) -> Option<(String, Option<String>)> {
    if title.ends_with(" on TIDAL") {
        return None;
    }
    let (name, artist) = strip_any(title, &[" - TIDAL", " | TIDAL"]).unwrap_or(title).rsplit_once(" - ")?;
    song(name, artist)
}

/// "Song - Artist - Deezer" while playing. Pages end with "| Deezer".
fn deezer(title: &str, _page: &str) -> Option<(String, Option<String>)> {
    let (name, artist) = title.strip_suffix(" - Deezer")?.rsplit_once(" - ")?;
    song(name, artist)
}

/// "▶ Song | Artist" while playing. On the page of an album, that's the name of the album.
fn bandcamp(title: &str, page: &str) -> Option<(String, Option<String>)> {
    if page != "track" {
        return None;
    }
    let (name, artist) = title.strip_prefix('▶')?.rsplit_once(" | ")?;
    song(name, artist)
}

/// Always about the page, so this only knows songs whose own page is open:
/// "Song - Song by Artist - Apple Music" or "Song - Song with Lyrics by Artist - Apple Music".
fn apple_music(title: &str, _page: &str) -> Option<(String, Option<String>)> {
    let page = title.strip_suffix(" - Apple Music")?;
    let (name, artist) =
        page.rsplit_once(" - Song by ").or_else(|| page.rsplit_once(" - Song with Lyrics by "))?;
    song(name, artist)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn parsed(site: &str, page: &str, title: &str) -> Option<(String, String)> {
        let tab = Tab { browser: SAFARI.into(), site: site.into(), page: page.into(), title: title.into(), in_front: false };
        tab.song().map(|s| (s.title, s.artist.unwrap_or_default()))
    }

    #[track_caller]
    fn reads(site: &str, page: &str, title: &str, name: &str, artist: &str) {
        assert_eq!(parsed(site, page, title), Some((name.into(), artist.into())), "{title}");
    }

    #[test]
    fn reads_songs_from_titles() {
        reads("youtube.com", "watch", "Rick Astley - Never Gonna Give You Up (Official Video) (4K Remaster) - YouTube", "Never Gonna Give You Up", "Rick Astley");
        reads("youtube.com", "watch", "(12) Artist – Song [Lyrics] - YouTube", "Song", "Artist");
        reads("youtube.com", "watch", "Artist - Song (Live) - YouTube", "Song (Live)", "Artist");
        reads("youtube.com", "watch", "Some talk - YouTube", "Some talk", "");
        reads("music.youtube.com", "watch", "Never Gonna Give You Up", "Never Gonna Give You Up", "");
        reads("music.youtube.com", "library", "Song - Remix | YouTube Music", "Song - Remix", "");
        reads("open.spotify.com", "playlist", "Blinding Lights • The Weeknd", "Blinding Lights", "The Weeknd");
        reads("soundcloud.com", "forss", "▶ Flickermood by Forss", "Flickermood", "Forss");
        reads("soundcloud.com", "forss", "Stand by Me by Someone", "Stand by Me", "Someone");
        reads("soundcloud.com", "forss", "▶ Flickermood in Soulhack", "Flickermood", "");
        reads("tidal.com", "album", "Song - Remix - Artist", "Song - Remix", "Artist");
        reads("deezer.com", "en", "Song - Artist - Deezer", "Song", "Artist");
        reads("bandcamp.com", "track", "▶\u{fe0e} Sweden | C418", "Sweden", "C418");
        reads("music.apple.com", "us", "\u{200e}Blinding Lights - Song with Lyrics by The Weeknd - Apple Music", "Blinding Lights", "The Weeknd");
    }

    #[test]
    fn ignores_titles_about_the_page() {
        for (site, page, title) in [
            ("youtube.com", "", "YouTube"),
            ("youtube.com", "results", "song - YouTube"),
            ("music.youtube.com", "watch", "YouTube Music"),
            ("music.youtube.com", "library", "Library"),
            ("open.spotify.com", "", "Spotify – Web Player: Music for everyone"),
            ("open.spotify.com", "album", "After Hours - Album by The Weeknd | Spotify"),
            ("soundcloud.com", "forss", "Stream Flickermood by Forss | Listen online for free on SoundCloud"),
            ("soundcloud.com", "discover", "SoundCloud – Hear the world’s sounds"),
            ("tidal.com", "track", "Blinding Lights by The Weeknd on TIDAL"),
            ("deezer.com", "en", "The Weeknd - Blinding Lights\u{a0}| Deezer"),
            ("bandcamp.com", "track", "Sweden | C418"),
            ("bandcamp.com", "album", "▶\u{fe0e} Volume Alpha | C418"),
            ("music.apple.com", "us", "\u{200e}After Hours - Album by The Weeknd - Apple Music"),
            ("example.com", "watch", "Artist - Song - YouTube"),
        ] {
            assert_eq!(parsed(site, page, title), None, "{title}");
        }
    }

    fn named(title: &str) -> Song {
        Song { browser: SAFARI.into(), site: "YouTube", title: title.into(), artist: None }
    }

    #[test]
    fn picks_the_tab_that_likely_plays() {
        let mut open = OpenSongs::default();
        let mut next = |found: &[(&str, bool)], started| {
            open.update(found.iter().map(|(title, front)| (named(title), *front)).collect(), started);
            open.0.last().map(|s| s.title.clone()).unwrap_or_default()
        };
        assert_eq!(next(&[("a", true), ("b", false)], true), "a");
        // Going to another tab doesn't change what plays
        assert_eq!(next(&[("a", false), ("b", true)], false), "a");
        // The next song in a tab behind it
        assert_eq!(next(&[("a", true), ("c", false)], false), "c");
        // Paused, then played in the other tab
        assert_eq!(next(&[("a", true), ("c", false)], true), "a");
        assert_eq!(next(&[], false), "");
    }

    #[test]
    fn only_asks_browsers_that_play() {
        let process = |id: &str, pid| PlayingProcess { bundle_id: id.into(), pid };
        let name = |pid| Some(if pid == 1 { "Safari Graphics and Media" } else { "Glint Graphics and Media" }.to_string());
        let found = |id, pid| playing_browsers(&[process(id, pid)], name);
        assert_eq!(found("com.brave.Browser.helper", 5), ["com.brave.Browser"]);
        assert_eq!(found("company.thebrowser.browser.helper", 5), ["company.thebrowser.Browser"]);
        assert_eq!(found("com.google.Chrome.canary.helper", 5), ["com.google.Chrome.canary"]);
        assert_eq!(found(WEBKIT_SOUND, 1), [SAFARI]);
        assert!(found(WEBKIT_SOUND, 2).is_empty());
        assert!(found("com.spotify.client.helper", 5).is_empty());
    }

    #[test]
    fn keeps_time_only_while_playing() {
        let heard = Heard { song: named("a"), is_playing: false, position: Duration::from_secs(9), read_at: Instant::now() };
        assert_eq!(heard.position_now(), Duration::from_secs(9));
        let playing = Heard { is_playing: true, ..heard };
        assert!(playing.position_now() >= Duration::from_secs(9));
        assert!(!playing.paused().is_playing);
    }

    /// Asks about no browser, so it needs no permission.
    #[test]
    fn the_script_answers() {
        let mut script = Script::start().unwrap();
        for _ in 0..2 {
            assert!(script.ask(&["com.example.not-installed"]).unwrap().is_empty());
        }
    }
}
