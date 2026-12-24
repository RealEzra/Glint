//! What the stream overlay, phones and other screens show, and which lyric line is playing.

use crate::media::NativeMediaState;
use serde::{Deserialize, Serialize};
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
    pub ui_style: String,
    /// Changes when `lyrics` does, so screens only fetch them again when they have to.
    pub lyrics_version: u64,
    /// The playing song's own lyrics, for /api/lyrics.
    #[serde(skip)]
    pub lyrics: serde_json::Value,
    /// Where the song was at a moment. Players only report their position now and then.
    #[serde(skip)]
    position: Option<(u64, Instant)>,
    #[serde(skip)]
    timed: TimedLyrics,
    /// When an overlay with lyrics last asked for them.
    #[serde(skip)]
    lyrics_asked_at: Option<Instant>,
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
