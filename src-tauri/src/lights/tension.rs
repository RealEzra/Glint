//! A build-up that someone holds: the lights draw in to one end of each device, and open up again on the drop. Like
//! the gold in bow.rs it's laid over the colors, and the limiter still has the last word.
use super::Rgb;
use serde::Deserialize;
use std::time::{Duration, Instant};

#[derive(Clone, Copy, Debug, PartialEq, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum Phase {
    Up,
    Drop,
    /// Let go before anything was built.
    Off,
}

/// How much of a device is still lit at the top.
const LEFT: f32 = 0.2;
/// How soft the edge of the dark is.
const SOFT: f32 = 0.3;
/// A light on its own can't draw in, so it gets darker instead.
const DIMMED: f32 = 0.85;
/// In seconds: how long it takes to open on the drop, how long that stays at its brightest, and how long until all is
/// as before.
const OPENS: f32 = 0.2;
const STAYS: f32 = 0.65;
const SETTLES: f32 = 1.4;
const BACK: f32 = 0.6;
/// Nobody holds it this long, so the end must have been lost.
const LONGEST: Duration = Duration::from_secs(90);

pub struct Tension {
    since: Instant,
    long: Duration,
    /// When it was let go, how high it was then, and whether it's a drop.
    ended: Option<(Instant, f32, bool)>,
}

fn smooth(part: f32) -> f32 {
    let part = part.clamp(0.0, 1.0);
    part * part * (3.0 - 2.0 * part)
}

impl Tension {
    pub fn new(now: Instant, long: Duration) -> Self {
        Self { since: now, long, ended: None }
    }

    pub fn end(&mut self, now: Instant, drop: bool) {
        let height = self.height(now);
        self.ended.get_or_insert((now, height, drop));
    }

    pub fn is_over(&self, now: Instant) -> bool {
        match self.ended {
            Some((at, _, drop)) => now.duration_since(at).as_secs_f32() >= if drop { STAYS + SETTLES } else { BACK },
            None => now.duration_since(self.since) >= LONGEST,
        }
    }

    /// How far the lights have drawn in, from 0 to 1.
    fn height(&self, now: Instant) -> f32 {
        match self.ended {
            Some((at, height, drop)) => height * (1.0 - smooth(now.duration_since(at).as_secs_f32() / if drop { OPENS } else { BACK })),
            None => (now.duration_since(self.since).as_secs_f32() / self.long.as_secs_f32().max(0.1)).min(1.0),
        }
    }

    /// How close the lights are to their full color, right after the drop.
    fn glow(&self, now: Instant) -> f32 {
        self.ended.filter(|(.., drop)| *drop).map_or(0.0, |(at, height, _)| {
            let passed = now.duration_since(at).as_secs_f32();
            height * smooth(passed / OPENS) * (1.0 - smooth((passed - STAYS) / SETTLES))
        })
    }

    pub fn over(&self, colors: Vec<Rgb>, now: Instant) -> Vec<Rgb> {
        let (height, glow) = (self.height(now), self.glow(now));
        let last = colors.len().saturating_sub(1) as f32;
        let edge = (1.0 + SOFT) - (1.0 + SOFT - LEFT) * height;
        let draw = |(i, color): (usize, Rgb)| {
            let lit = if last > 0.0 { smooth((edge - i as f32 / last) / SOFT) } else { 1.0 - DIMMED * height };
            let most = color.iter().fold(0.0f32, |a, b| a.max(*b));
            let full = if most > 0.01 { 1.0 / most } else { 1.0 };
            color.map(|v| v * lit * (1.0 + (full - 1.0).max(0.0) * glow))
        };
        colors.into_iter().enumerate().map(draw).collect()
    }
}

#[cfg(test)]
mod tests {
    use super::super::limiter::Limiter;
    use super::*;

    const PLUM: Rgb = [0.5, 0.1, 0.6];
    const LONG: Duration = Duration::from_secs(4);

    fn sum(colors: &[Rgb]) -> f32 {
        colors.iter().flatten().sum()
    }

    fn after(start: Instant, ms: u64) -> Instant {
        start + Duration::from_millis(ms)
    }

    #[test]
    fn draws_in_to_the_first_lights_and_opens_on_the_drop() {
        let start = Instant::now();
        let mut held = Tension::new(start, LONG);
        let shown = |held: &Tension, ms| held.over(vec![PLUM; 10], after(start, ms));
        assert_eq!(shown(&held, 0), vec![PLUM; 10]);
        let steps: Vec<f32> = (0..=40).map(|i| sum(&shown(&held, i * 100))).collect();
        assert!(steps.windows(2).all(|w| w[1] <= w[0] + 1e-5), "{steps:?}");
        let top = shown(&held, 4000);
        assert!(top[0][0] > 0.3 && top[3..].iter().flatten().all(|v| *v < 1e-4), "{top:?}");
        // It waits at the top for as long as someone holds it
        assert_eq!(shown(&held, 9000), top);
        held.end(after(start, 9000), true);
        let open = shown(&held, 9350);
        assert!(open.iter().all(|c| (c[2] - 1.0).abs() < 0.01 && (c[0] / c[2] - 5.0 / 6.0).abs() < 0.01), "{open:?}");
        assert!(!held.is_over(after(start, 11_000)) && held.is_over(after(start, 11_060)));
        assert!(shown(&held, 11_060).iter().flatten().zip([PLUM; 10].iter().flatten()).all(|(a, b)| (a - b).abs() < 1e-4));
    }

    #[test]
    fn a_single_light_gets_darker_and_letting_go_early_takes_it_back() {
        let start = Instant::now();
        let mut held = Tension::new(start, LONG);
        let one = |held: &Tension, ms| held.over(vec![PLUM], after(start, ms))[0][2];
        assert!(one(&held, 4000) < 0.12 && one(&held, 1000) < 0.55);
        held.end(after(start, 1000), false);
        // The player may say it twice
        held.end(after(start, 1100), true);
        let back: Vec<f32> = (0..=6).map(|i| one(&held, 1000 + i * 100)).collect();
        assert!(back.windows(2).all(|w| w[1] >= w[0]) && (back[6] - 0.6).abs() < 1e-4, "{back:?}");
        assert!(held.is_over(after(start, 1601)) && held.over(Vec::new(), start).is_empty());
        // The end got lost
        assert!(Tension::new(start, LONG).is_over(after(start, 90_000)));
    }

    /// Light goes down once and up once, so there's nothing for the limiter to refuse for long.
    #[test]
    fn the_drop_arrives_in_time() {
        for from in [PLUM, [0.8, 0.0, 0.0], [0.0, 0.8, 0.0], [0.8; 3]] {
            let start = Instant::now();
            let mut held = Tension::new(start, LONG);
            let mut limiter = Limiter::default();
            let mut shown = vec![];
            for i in 0..210u64 {
                let now = after(start, i * 1000 / 30);
                if i == 150 {
                    held.end(now, true);
                }
                shown = limiter.step(&held.over(vec![from; 6], now), i as f64 / 30.0, false);
                // Half a second for the limiter, which takes the longest with green and blue
                if i == 150 + 22 {
                    let most = |c: &Rgb| c.iter().fold(0.0f32, |a, b| a.max(*b));
                    assert!(shown.iter().all(|c| most(c) > 0.9), "{shown:?}");
                }
            }
            assert!(shown.iter().flatten().zip([from; 6].iter().flatten()).all(|(a, b)| (a - b).abs() < 0.02));
        }
    }
}
