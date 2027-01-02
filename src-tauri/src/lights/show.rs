//! Decides what the lights show: slow album colors, a pulse on the beat, or the sound spread along each strip.
use super::Rgb;
use serde::{Deserialize, Serialize};
use std::sync::Mutex;
use std::time::{Duration, Instant};

#[derive(Clone, Copy, Debug, Default, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum Mode {
    #[default]
    Calm,
    Beat,
    Spectrum,
}

/// Without sound for this long, the lights go back to calm colors.
const QUIET_AFTER: Duration = Duration::from_secs(1);
const BEAT_GAP: Duration = Duration::from_millis(340);
/// Once around the album colors, in seconds.
const ROUND: f32 = 48.0;
/// A hand on the record turns the colors much faster, so it can be seen.
const BY_HAND: f32 = 9.0;
const FASTEST_HAND: f32 = 4.0;

#[derive(Clone, Default)]
pub struct Sound {
    heard: Option<Instant>,
    bands: Vec<f32>,
    /// How suddenly the bass usually rises.
    usual_jump: f32,
    beat: Option<Instant>,
}

static SOUND: Mutex<Sound> = Mutex::new(Sound { heard: None, bands: Vec::new(), usual_jump: 0.0, beat: None });

/// Takes each frame from the audio thread, whether or not a window is open.
pub fn hear(bands: &[f32]) {
    if let Ok(mut sound) = SOUND.lock() {
        sound.hear(bands, Instant::now());
    }
}

pub fn sound_now() -> Sound {
    SOUND.lock().map(|s| s.clone()).unwrap_or_default()
}

impl Sound {
    fn hear(&mut self, bands: &[f32], now: Instant) {
        if bands.iter().any(|v| *v > 0.01) {
            self.heard = Some(now);
        }
        let jump = bands.iter().zip(&self.bands).take(4).map(|(new, old)| (new - old).max(0.0)).sum::<f32>() / 4.0;
        let ready = self.beat.is_none_or(|at| now.duration_since(at) >= BEAT_GAP);
        if ready && jump > 0.03 && jump > self.usual_jump * 2.2 {
            self.beat = Some(now);
        }
        self.usual_jump = self.usual_jump * 0.95 + jump * 0.05;
        self.bands.clear();
        self.bands.extend_from_slice(bands);
    }

    pub fn is_heard(&self, now: Instant) -> bool {
        self.heard.is_some_and(|at| now.duration_since(at) < QUIET_AFTER) && !self.bands.is_empty()
    }

    /// 1 on the beat, then down to 0.
    fn pulse(&self, now: Instant) -> f32 {
        self.beat.map_or(0.0, |at| (-now.duration_since(at).as_secs_f32() / 0.28).exp())
    }

    /// The level at a place from 0 (bass) to 1 (treble).
    fn level(&self, place: f32) -> f32 {
        let at = place.clamp(0.0, 1.0) * (self.bands.len() - 1) as f32;
        let (low, part) = (at as usize, at.fract());
        let high = (low + 1).min(self.bands.len() - 1);
        self.bands[low] * (1.0 - part) + self.bands[high] * part
    }
}

/// How far the colors go around in this many seconds. With a hand on the record they follow it, also backwards.
pub fn turned(seconds: f32, hand: Option<f32>) -> f32 {
    hand.map_or(1.0, |speed| speed.clamp(-FASTEST_HAND, FASTEST_HAND) * BY_HAND) * seconds / ROUND
}

/// The album colors in a circle, so there's no edge between the last and the first.
fn around(colors: &[Rgb; 3], place: f32) -> Rgb {
    let at = place.rem_euclid(1.0) * 3.0;
    let (from, to) = (colors[at as usize % 3], colors[(at as usize + 1) % 3]);
    let part = at.fract();
    let part = part * part * (3.0 - 2.0 * part);
    std::array::from_fn(|i| from[i] + (to[i] - from[i]) * part)
}

pub struct Scene<'a> {
    pub mode: Mode,
    pub colors: &'a [Rgb; 3],
    pub sound: &'a Sound,
    /// Colors stay in place.
    pub still: bool,
    /// How far the colors have gone around since the lights came on.
    pub turn: f32,
    pub now: Instant,
}

/// Colors for strips of these lengths, one after the other.
pub fn paint(scene: &Scene, strips: &[usize]) -> Vec<Rgb> {
    let turn = if scene.still { 0.0 } else { scene.turn.fract() };
    let mode = if scene.still || !scene.sound.is_heard(scene.now) { Mode::Calm } else { scene.mode };
    let pulse = scene.sound.pulse(scene.now);
    let mut out = Vec::with_capacity(strips.iter().sum());
    for &count in strips {
        for i in 0..count {
            // A single light shows the bass
            let place = if count > 1 { i as f32 / (count - 1) as f32 } else { 0.0 };
            let level = match mode {
                Mode::Calm => 0.8,
                Mode::Beat => 0.4 + 0.6 * pulse,
                Mode::Spectrum => 0.1 + 0.9 * (scene.sound.level(place) * 1.25).min(1.0),
            };
            out.push(around(scene.colors, turn + place * 0.6).map(|v| v * level));
        }
    }
    out
}

#[cfg(test)]
mod tests {
    use super::*;

    const COLORS: [Rgb; 3] = [[1.0, 0.0, 0.0], [0.0, 1.0, 0.0], [0.0, 0.0, 1.0]];

    fn scene<'a>(mode: Mode, sound: &'a Sound, now: Instant) -> Scene<'a> {
        Scene { mode, colors: &COLORS, sound, still: false, turn: 0.0, now }
    }

    #[test]
    fn finds_beats_and_shows_the_spectrum() {
        let start = Instant::now();
        let mut sound = Sound::default();
        let mut beats = vec![];
        // A kick twice a second for four seconds
        for i in 0..133u64 {
            let at = start + Duration::from_millis(i * 30);
            let since = (i * 30) % 500;
            let kick = (1.0 - since as f32 / 200.0).max(0.1);
            let before = sound.beat;
            sound.hear(&[[kick; 4], [0.1; 4], [0.1; 4], [0.0; 4]].concat(), at);
            if sound.beat != before {
                beats.push(at);
            }
        }
        assert!((7..=8).contains(&beats.len()), "{}", beats.len());

        let now = start + Duration::from_millis(3990);
        assert!(sound.is_heard(now));
        let shown = paint(&scene(Mode::Spectrum, &sound, now), &[16]);
        let sum = |c: Rgb| c.iter().sum::<f32>();
        assert!(sum(shown[15]) < 0.2 && sum(shown[0]) > sum(shown[15]));
    }

    #[test]
    fn calm_without_sound_or_motion() {
        let (sound, now) = (Sound::default(), Instant::now());
        for mode in [Mode::Beat, Mode::Spectrum] {
            assert_eq!(paint(&scene(mode, &sound, now), &[3, 1]), paint(&scene(Mode::Calm, &sound, now), &[3, 1]));
        }
        let still = |turn| paint(&Scene { still: true, turn, ..scene(Mode::Calm, &sound, now) }, &[5]);
        assert_eq!(still(0.0), still(0.4));
        let moved = |turn| paint(&Scene { turn, ..scene(Mode::Calm, &sound, now) }, &[5]);
        assert_ne!(moved(0.0), moved(0.4));
        assert!(moved(0.25).iter().flatten().zip(moved(1.25).iter().flatten()).all(|(a, b)| (a - b).abs() < 1e-5));
        assert!(paint(&scene(Mode::Calm, &sound, now), &[]).is_empty());
    }

    #[test]
    fn colors_follow_the_hand_on_the_record() {
        assert_eq!(turned(12.0, None), 0.25);
        assert_eq!(turned(1.0, Some(0.0)), 0.0);
        assert!(turned(1.0, Some(-1.0)) < 0.0 && turned(1.0, Some(1.0)) > turned(1.0, None) * 5.0);
        // However hard someone pulls, they don't spin
        assert!(turned(1.0, Some(f32::MAX)) < 1.0);
    }
}
