//! A thank-you at a milestone, like the 1,000th song: warm gold passes once along the lights, and the album's colors
//! come back. It only says how much gold there is. The colors still go through the limiter like all others.
use super::Rgb;
use std::time::{Duration, Instant};

const GOLD: Rgb = [1.0, 0.5, 0.06];
/// As bright as calm colors, so it's a change of color and not a flash.
const LEVEL: f32 = 0.8;
const LONG: Duration = Duration::from_secs(4);
/// When the last light begins to turn gold, and how long each takes for it.
const ARRIVES: f32 = 1.2;
const TURNS: f32 = 0.9;
/// When the first light begins to turn back, how much later the last does, and how long each takes.
const LEAVES: f32 = 1.9;
const FOLLOWS: f32 = 0.6;
const RETURNS: f32 = 1.5;
/// How long it takes to go when the song ends or stops.
const ENDS: f32 = 0.6;

pub struct Bow {
    since: Instant,
    ended: Option<Instant>,
}

/// From 0 to 1 without a sudden start or stop.
fn smooth(part: f32) -> f32 {
    let part = part.clamp(0.0, 1.0);
    part * part * (3.0 - 2.0 * part)
}

impl Bow {
    pub fn new(now: Instant) -> Self {
        Self { since: now, ended: None }
    }

    /// Fades it out from wherever it is.
    pub fn end(&mut self, now: Instant) {
        self.ended.get_or_insert(now);
    }

    pub fn is_over(&self, now: Instant) -> bool {
        now.duration_since(self.since) >= LONG || self.ended.is_some_and(|at| now.duration_since(at).as_secs_f32() >= ENDS)
    }

    /// How gold a light is, from 0 to 1. `place` is 0 for the first one and 1 for the last.
    fn amount(&self, place: f32, now: Instant) -> f32 {
        let passed = now.duration_since(self.since).as_secs_f32();
        let came = smooth((passed - ARRIVES * place) / TURNS);
        let left = smooth((passed - LEAVES - FOLLOWS * place) / RETURNS);
        let ended = self.ended.map_or(0.0, |at| smooth(now.duration_since(at).as_secs_f32() / ENDS));
        came * (1.0 - left) * (1.0 - ended)
    }

    /// Bulbs only take a color every few seconds and fade by themselves, so those just get the gold. All lights of a
    /// device are one row, also when it has many strips.
    pub fn over(&self, colors: Vec<Rgb>, slow: bool, now: Instant) -> Vec<Rgb> {
        let last = colors.len().saturating_sub(1).max(1) as f32;
        let whole = slow && !self.is_over(now) && self.ended.is_none();
        let gild = |(i, color): (usize, Rgb)| {
            let amount = if slow { f32::from(u8::from(whole)) } else { self.amount(i as f32 / last, now) };
            std::array::from_fn(|c| color[c] + (GOLD[c] * LEVEL - color[c]) * amount)
        };
        colors.into_iter().enumerate().map(gild).collect()
    }
}

#[cfg(test)]
mod tests {
    use super::super::limiter::Limiter;
    use super::*;

    const BLUE: Rgb = [0.05, 0.1, 0.8];

    fn after(start: Instant, ms: u64) -> Instant {
        start + Duration::from_millis(ms)
    }

    fn gold(color: Rgb) -> bool {
        (0..3).all(|c| (color[c] - GOLD[c] * LEVEL).abs() < 0.02)
    }

    #[test]
    fn passes_once_along_the_lights_and_leaves_nothing_behind() {
        let start = Instant::now();
        let bow = Bow::new(start);
        assert_eq!(bow.over(vec![BLUE; 5], false, start), vec![BLUE; 5]);
        let early = bow.over(vec![BLUE; 5], false, after(start, 900));
        assert!(gold(early[0]) && !gold(early[2]) && early[4] == BLUE);
        assert!(bow.over(vec![BLUE; 5], false, after(start, 2050)).iter().all(|c| c[0] > 0.7));
        let late = bow.over(vec![BLUE; 5], false, after(start, 3300));
        assert!(late[0][0] < late[4][0]);
        assert!(!bow.is_over(after(start, 3999)) && bow.is_over(after(start, 4000)));
        assert!(bow.over(vec![BLUE; 5], false, after(start, 4000)).iter().flatten().zip([BLUE; 5].iter().flatten()).all(|(a, b)| (a - b).abs() < 1e-5));
        // Each light turns gold once
        for light in 0..5 {
            let shown: Vec<f32> = (0..=40).map(|i| bow.amount(light as f32 / 4.0, after(start, i * 100))).collect();
            let turns = shown.windows(3).filter(|w| w[1] > w[0] + 1e-4 && w[2] < w[1] - 1e-4 || w[1] < w[0] - 1e-4 && w[2] > w[1] + 1e-4).count();
            assert!(turns <= 1 && shown.iter().any(|a| *a > 0.99), "{shown:?}");
        }
        assert!(bow.over(Vec::new(), false, start).is_empty() && gold(bow.over(vec![BLUE], false, after(start, 1000))[0]));
    }

    #[test]
    fn fades_when_it_ends_early() {
        let start = Instant::now();
        let mut bow = Bow::new(start);
        bow.end(after(start, 1500));
        // A second reason to end doesn't start the fade again
        bow.end(after(start, 1900));
        let shown: Vec<f32> = (0..=20).map(|i| bow.amount(0.0, after(start, 1500 + i * 33))).collect();
        assert!(shown[0] > 0.99 && shown.windows(2).all(|w| w[1] <= w[0] && w[0] - w[1] < 0.12) && shown[20] == 0.0, "{shown:?}");
        assert!(!bow.is_over(after(start, 2099)) && bow.is_over(after(start, 2101)));
    }

    #[test]
    fn slow_bulbs_get_one_color_and_go_back() {
        let start = Instant::now();
        let mut bow = Bow::new(start);
        for ms in [0, 1000, 3900] {
            assert!(bow.over(vec![BLUE; 3], true, after(start, ms)).into_iter().all(gold));
        }
        assert_eq!(bow.over(vec![BLUE; 3], true, after(start, 4000)), vec![BLUE; 3]);
        bow.end(after(start, 1000));
        assert_eq!(bow.over(vec![BLUE; 3], true, after(start, 1001)), vec![BLUE; 3]);
    }

    /// The limiter would hold back anything too quick, so what comes out would lag behind what went in.
    #[test]
    fn is_calm_enough_that_the_limiter_has_nothing_to_hold_back() {
        for from in [BLUE, [0.8, 0.0, 0.0], [0.0, 0.8, 0.0], [0.8; 3], [0.0; 3]] {
            let start = Instant::now();
            let bow = Bow::new(start);
            let mut limiter = Limiter::default();
            for i in 0..60 {
                limiter.step(&[from; 4], i as f64 / 30.0, false);
            }
            for i in 0..135u64 {
                let wanted = bow.over(vec![from; 4], false, after(start, i * 1000 / 30));
                let shown = limiter.step(&wanted, 2.0 + i as f64 / 30.0, false);
                let behind = shown.iter().flatten().zip(wanted.iter().flatten()).map(|(a, b)| (a - b).abs()).fold(0.0, f32::max);
                assert!(behind < 0.1, "{behind} at {i} from {from:?}");
            }
        }
    }
}
