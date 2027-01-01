//! What the stream overlay, phones and other screens show, and which lyric line is playing.

use crate::media::NativeMediaState;
use serde::{Deserialize, Serialize};
use std::collections::HashMap;
use std::time::{Duration, Instant};

/// How long after its last visit an overlay still counts as open.
const OPEN_FOR: Duration = Duration::from_secs(10);

#[derive(Clone, Debug, Default, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct OverlayState {
    media: NativeMediaState,
    pub current_lyric: String,
    pub next_lyric: String,
    pub accent_hex: String,
    /// Party mode. The page can't go on with the rainbow while its window is hidden, so this does.
    #[serde(skip)]
    pub rainbow: Option<Rainbow>,
    pub ui_style: String,
    /// How loud the player in control is. None until Glint knows.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub volume: Option<u8>,
    /// None when the player in control can't do it.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub shuffle: Option<bool>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub repeat: Option<String>,
    /// Whether screens can have snow in December too.
    pub surprises: bool,
    /// Changes when `lyrics` does, so screens only fetch them again when they have to.
    pub lyrics_version: u64,
    /// The playing song's own lyrics, for /api/lyrics.
    #[serde(skip)]
    pub lyrics: serde_json::Value,
    /// The overlay's designs by the name in its link, as the page reads them.
    #[serde(skip)]
    pub looks: HashMap<String, String>,
    /// Where the song was at a moment. Players only report their position now and then.
    #[serde(skip)]
    position: Option<(u64, Instant)>,
    #[serde(skip)]
    timed: TimedLyrics,
    /// When an overlay with lyrics last asked for them.
    #[serde(skip)]
    lyrics_asked_at: Option<Instant>,
}

/// How light and how strong the colors of the rainbow are.
#[derive(Clone, Copy, Debug, Deserialize)]
pub struct Rainbow {
    l: f64,
    c: f64,
}

impl Rainbow {
    /// The same color as the middle of Glint's window at this moment, like src/lib/party/rainbow.ts. In steps of
    /// three seconds, because the overlay fades to each one.
    fn at(self, unix_ms: u64) -> String {
        const TURN_MS: u64 = 50_000;
        let turn = ((unix_ms - unix_ms % 3000) % TURN_MS) as f64 / TURN_MS as f64;
        let wave = 16.0 * (std::f64::consts::TAU * (0.7 - turn)).sin();
        let hue = (turn * 360.0 + 100.0 + wave).to_radians();
        let (a, b) = (self.c * hue.cos(), self.c * hue.sin());
        let l = (self.l + 0.3963377774 * a + 0.2158037573 * b).powi(3);
        let m = (self.l - 0.1055613458 * a - 0.0638541728 * b).powi(3);
        let s = (self.l - 0.0894841775 * a - 1.291485548 * b).powi(3);
        let [r, g, b] = [
            4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s,
            -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s,
            -0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s,
        ]
        .map(|v| if v <= 0.0031308 { v * 12.92 } else { 1.055 * v.powf(1.0 / 2.4) - 0.055 })
        .map(|v| (v.clamp(0.0, 1.0) * 255.0).round() as u8);
        format!("#{r:02x}{g:02x}{b:02x}")
    }
}

/// The lines shown for one song. No lines means it has no timed lyrics.
#[derive(Clone, Debug, Default, Deserialize)]
pub struct TimedLyrics {
    title: String,
    artist: String,
    lines: Vec<TimedLine>,
}

#[derive(Clone, Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
struct TimedLine {
    /// Can be below zero after the timing was changed.
    time_ms: f64,
    text: String,
}

impl OverlayState {
    pub fn new(accent_hex: &str, ui_style: &str) -> Self {
        Self { accent_hex: accent_hex.into(), ui_style: ui_style.into(), ..Default::default() }
    }

    /// The accent color of this moment.
    pub fn accent(&self) -> String {
        let now = std::time::UNIX_EPOCH.elapsed().map_or(0, |d| d.as_millis() as u64);
        self.rainbow.map_or_else(|| self.accent_hex.clone(), |rainbow| rainbow.at(now))
    }

    /// Everything as it is, with the accent color of this moment.
    pub fn for_screens(&self) -> std::borrow::Cow<'_, Self> {
        match self.rainbow {
            None => std::borrow::Cow::Borrowed(self),
            Some(_) => std::borrow::Cow::Owned(Self { accent_hex: self.accent(), ..self.clone() }),
        }
    }

    pub fn set_lyrics(&mut self, lyrics: serde_json::Value) {
        if self.lyrics == lyrics {
            return;
        }
        // Starting from the time keeps it different after Glint restarts
        let now = std::time::UNIX_EPOCH.elapsed().map_or(0, |d| d.as_millis() as u64);
        self.lyrics_version = now.max(self.lyrics_version + 1);
        self.lyrics = lyrics;
    }

    pub fn set_media(&mut self, media: NativeMediaState, now: Instant) {
        let old = &self.media;
        let same_position = (&old.title, &old.artist, old.position_ms) == (&media.title, &media.artist, media.position_ms);
        if (&old.title, &old.artist) != (&media.title, &media.artist) {
            crate::problems::remember_song([&media.title, &media.artist, &media.album]);
        }
        if !same_position {
            self.position = Some((media.position_ms, now));
        } else if (old.is_playing, old.speed) != (media.is_playing, media.speed) {
            // Many players repeat their last position when they pause, so go on from where the song really is
            self.position = Some((self.position_at(now), now));
        }
        self.media = media;
    }

    fn position_at(&self, now: Instant) -> u64 {
        let Some((from, at)) = self.position else { return self.media.position_ms };
        if !self.media.is_playing {
            return from;
        }
        let speed = self.media.speed.unwrap_or(1.0);
        let position = from + (now.saturating_duration_since(at).as_millis() as f64 * speed) as u64;
        if self.media.duration_ms > 0 { position.min(self.media.duration_ms) } else { position }
    }

    pub fn set_timed_lyrics(&mut self, timed: TimedLyrics) {
        self.timed = timed;
    }

    fn has_timed_lyrics(&self) -> bool {
        // Glint fills in an artist when a player doesn't name one
        self.timed.title == self.media.title && (self.media.artist.is_empty() || self.timed.artist == self.media.artist)
    }

    /// Notes that an overlay shows lyrics. True when Glint still has to look them up.
    pub fn ask_for_lyrics(&mut self, now: Instant) -> bool {
        self.lyrics_asked_at = Some(now);
        !self.media.title.is_empty() && !self.has_timed_lyrics()
    }

    pub fn wants_lyrics(&self, now: Instant) -> bool {
        self.lyrics_asked_at.is_some_and(|at| now.saturating_duration_since(at) < OPEN_FOR)
    }

    /// The state for the stream overlay, with the position and lyric line of this moment.
    pub fn for_overlay(&self, now: Instant) -> Self {
        let mut state = self.clone();
        state.media.position_ms = self.position_at(now);
        state.accent_hex = self.accent();
        // Lines of another song are worse than none
        let lines = if self.has_timed_lyrics() { self.timed.lines.as_slice() } else { &[] };
        let next = lines.partition_point(|line| line.time_ms <= state.media.position_ms as f64);
        let text = |at: Option<usize>| at.and_then(|i| lines.get(i)).map(|l| l.text.clone()).unwrap_or_default();
        state.current_lyric = text(next.checked_sub(1));
        state.next_lyric = text(Some(next));
        state
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn song(title: &str, position_ms: u64, is_playing: bool) -> NativeMediaState {
        NativeMediaState { active: true, title: title.into(), artist: "Artist".into(), position_ms, is_playing, duration_ms: 60_000, ..Default::default() }
    }

    fn lyrics(title: &str) -> TimedLyrics {
        serde_json::from_value(serde_json::json!({
            "title": title,
            "artist": "Artist",
            "lines": [{ "timeMs": 1000, "text": "One" }, { "timeMs": 5000.5, "text": "Two" }],
        }))
        .unwrap()
    }

    /// The colors come from src/lib/party/rainbow.ts, so both stay the same.
    #[test]
    fn the_rainbow_goes_on_by_itself() {
        let (dark, light) = (Rainbow { l: 0.79, c: 0.145 }, Rainbow { l: 0.46, c: 0.16 });
        assert_eq!([dark.at(0), dark.at(12_000), dark.at(14_999), light.at(33_000)], ["#e5b237", "#00d7d0", "#00d7d0", "#8f2771"]);
        let mut state = OverlayState::new("#123456", "");
        assert_eq!((state.for_overlay(Instant::now()).accent_hex, state.for_screens().accent_hex.as_str()), ("#123456".into(), "#123456"));
        state.rainbow = Some(dark);
        assert_ne!(state.for_overlay(Instant::now()).accent_hex, "#123456");
        assert_ne!(state.for_screens().accent_hex, "#123456");
    }

    #[test]
    fn follows_the_lyrics_between_reports() {
        let start = Instant::now();
        let after = |ms| start + Duration::from_millis(ms);
        let mut state = OverlayState::default();
        state.set_media(song("Song", 0, true), start);
        state.set_timed_lyrics(lyrics("Song"));
        let shown = |state: &OverlayState, ms| {
            let s = state.for_overlay(after(ms));
            (s.media.position_ms, s.current_lyric, s.next_lyric)
        };
        assert_eq!(shown(&state, 500), (500, "".into(), "One".into()));
        assert_eq!(shown(&state, 2000), (2000, "One".into(), "Two".into()));
        // Windows often repeats the old position while a song plays, and after it pauses
        state.set_media(song("Song", 0, true), after(3000));
        assert_eq!(shown(&state, 6000), (6000, "Two".into(), "".into()));
        state.set_media(song("Song", 0, false), after(6000));
        assert_eq!(shown(&state, 9000).0, 6000);
        state.set_media(song("Song", 0, true), after(9000));
        assert_eq!(shown(&state, 10_000).0, 7000);
        // Seeking back, and the end of the song
        state.set_media(song("Song", 1500, true), after(10_000));
        assert_eq!(shown(&state, 10_000).1, "One");
        assert_eq!(shown(&state, 200_000).0, 60_000);
    }

    #[test]
    fn never_shows_lines_of_another_song() {
        let now = Instant::now();
        let mut state = OverlayState { current_lyric: "Old".into(), ..Default::default() };
        state.set_media(song("Song", 2000, true), now);
        state.set_timed_lyrics(lyrics("Song"));
        assert_eq!(state.for_overlay(now).current_lyric, "One");
        state.set_media(song("Next song", 2000, true), now);
        let shown = state.for_overlay(now);
        assert_eq!((shown.current_lyric, shown.next_lyric), ("".into(), "".into()));
    }

    #[test]
    fn asks_for_lyrics_only_while_an_overlay_is_open() {
        let now = Instant::now();
        let mut state = OverlayState::default();
        assert!(!state.wants_lyrics(now) && !state.ask_for_lyrics(now));
        state.set_media(song("Song", 0, true), now);
        assert!(state.ask_for_lyrics(now) && state.wants_lyrics(now));
        state.set_timed_lyrics(lyrics("Song"));
        assert!(!state.ask_for_lyrics(now));
        assert!(!state.wants_lyrics(now + OPEN_FOR));
    }
}
