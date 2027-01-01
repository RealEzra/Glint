//! Keeps lights safe for people who are sensitive to flashing. Every color passes through here before any
//! device gets it. WCAG calls it a flash when light goes up and down again by a tenth of full brightness, or
//! when a strong red comes and goes, and allows at most three in a second. Glint counts changes half that
//! size too, and stops at two and a half of those, so slower or later devices stay within the limit as well.
use super::Rgb;

/// Smaller changes than these aren't counted. WCAG starts counting at 0.1 of brightness and 0.0625 of red.
const COUNTS: [f32; 2] = [0.05, 0.05];
/// Turns up or down in one second. Two of them make one flash.
const TURNS: usize = 5;
/// A little over a second, because devices don't show each color at exactly the same delay.
const WINDOW: f64 = 1.1;
/// The most that brightness and red may change in a second, upward and downward.
const RISE: [f32; 2] = [3.0, 3.0];
const FALL: [f32; 2] = [2.0, 2.0];
/// The most that one color channel may change in a second. Colors that are equally bright, like green and purple,
/// don't count as a flash, but swapping them at once isn't comfortable either.
const CHANNEL: f32 = 4.0;
/// With reduced motion, everything only fades.
const GENTLE: f32 = 0.2;
/// After a hitch the lights go on from where they were, without a jump.
const LONGEST_STEP: f64 = 0.1;

/// Brightness, and how much red there is over the other colors. Both change evenly between two colors.
fn measure([r, g, b]: Rgb) -> [f32; 2] {
    [0.2126 * r + 0.7152 * g + 0.0722 * b, r - g - b]
}

#[derive(Clone, Copy)]
struct Turns {
    rising: bool,
    /// The highest value since it began to rise, or the lowest since it began to fall.
    peak: f32,
    at: [f64; TURNS],
    next: usize,
}

impl Turns {
    fn new() -> Self {
        Self { rising: false, peak: 0.0, at: [f64::NEG_INFINITY; TURNS], next: 0 }
    }

    /// How low and high the value may be right now.
    fn bounds(&self, counts: f32, now: f64) -> (f32, f32) {
        if now - self.at[self.next] > WINDOW {
            return (f32::NEG_INFINITY, f32::INFINITY);
        }
        // Too many turns, so it can't turn again yet
        let edge = counts * 0.98;
        if self.rising { (self.peak - edge, f32::INFINITY) } else { (f32::NEG_INFINITY, self.peak + edge) }
    }

    fn follow(&mut self, value: f32, counts: f32, now: f64) {
        let turned = if self.rising { self.peak - value >= counts } else { value - self.peak >= counts };
        if turned {
            self.rising = !self.rising;
            self.peak = value;
            self.at[self.next] = now;
            self.next = (self.next + 1) % TURNS;
        } else {
            self.peak = if self.rising { self.peak.max(value) } else { self.peak.min(value) };
        }
    }
}

#[derive(Clone)]
struct Light {
    shown: Rgb,
    turns: [Turns; 2],
}

#[derive(Default)]
pub struct Limiter {
    lights: Vec<Light>,
    last: Option<f64>,
}

impl Limiter {
    /// Moves each light toward its wanted color, as far as is safe. `now` is in seconds.
    pub fn step(&mut self, wanted: &[Rgb], now: f64, gentle: bool) -> Vec<Rgb> {
        // Lights that go away keep their place, so a device that comes back can't start over
        if self.lights.len() < wanted.len() {
            self.lights.resize(wanted.len(), Light { shown: [0.0; 3], turns: [Turns::new(); 2] });
        }
        let passed = self.last.map_or(0.0, |last| (now - last).clamp(0.0, LONGEST_STEP)) as f32;
        self.last = Some(now);
        let speed = if gentle { GENTLE } else { 1.0 };
        self.lights
            .iter_mut()
            .zip(wanted)
            .map(|(light, wanted)| {
                let wanted = wanted.map(|v| if v.is_finite() { v.clamp(0.0, 1.0) } else { 0.0 });
                let (from, to) = (measure(light.shown), measure(wanted));
                // How much of the way to the wanted color is allowed
                let most = light.shown.iter().zip(&wanted).map(|(a, b)| (a - b).abs()).fold(1e-6, f32::max);
                let mut part = (CHANNEL * speed * passed / most).min(1.0);
                for i in 0..2 {
                    let change = to[i] - from[i];
                    if change.abs() < 1e-6 {
                        continue;
                    }
                    let (low, high) = light.turns[i].bounds(COUNTS[i], now);
                    let fastest = if change > 0.0 { RISE[i] } else { FALL[i] } * speed * passed;
                    let room = if change > 0.0 { high - from[i] } else { from[i] - low };
                    part = part.min(fastest.min(room).max(0.0) / change.abs());
                }
                for (shown, wanted) in light.shown.iter_mut().zip(wanted) {
                    *shown += (wanted - *shown) * part;
                }
                let is = measure(light.shown);
                for i in 0..2 {
                    light.turns[i].follow(is[i], COUNTS[i], now);
                }
                light.shown
            })
            .collect()
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    /// Counts flashes the way WCAG does, on its own: pairs of opposite changes of at least `size` in any second.
    fn most_flashes(values: &[(f64, f32)], size: f32) -> usize {
        let (mut turns, mut rising, mut peak) = (vec![], None, values[0].1);
        let mut low = peak;
        for &(at, v) in values {
            match rising {
                None => {
                    (peak, low) = (peak.max(v), low.min(v));
                    if peak - low >= size {
                        rising = Some(v == peak);
                        peak = v;
                        turns.push(at);
                    }
                }
                Some(up) => {
                    if if up { peak - v >= size } else { v - peak >= size } {
                        rising = Some(!up);
                        peak = v;
                        turns.push(at);
                    } else {
                        peak = if up { peak.max(v) } else { peak.min(v) };
                    }
                }
            }
        }
        (0..turns.len()).map(|i| turns[i..].iter().take_while(|at| **at - turns[i] <= 1.0).count() / 2).max().unwrap_or(0)
    }

    fn run(fps: f64, gentle: bool, wanted: impl Fn(f64) -> Rgb) -> Vec<(f64, Rgb)> {
        let mut limiter = Limiter::default();
        (0..(fps * 12.0) as usize)
            .map(|i| {
                let now = 100.0 + i as f64 / fps;
                (now, limiter.step(&[wanted(now)], now, gentle)[0])
            })
            .collect()
    }

    fn check(shown: &[(f64, Rgb)]) {
        for (i, size) in [0.1, 0.0625].into_iter().enumerate() {
            let values: Vec<_> = shown.iter().map(|(at, c)| (*at, measure(*c)[i])).collect();
            let flashes = most_flashes(&values, size);
            assert!(flashes <= 3, "{flashes} flashes");
        }
        for pair in shown.windows(2) {
            let passed = (pair[1].0 - pair[0].0).min(LONGEST_STEP) as f32;
            let (a, b) = (measure(pair[0].1), measure(pair[1].1));
            for i in 0..2 {
                assert!((b[i] - a[i]).abs() <= RISE[i] * passed + 1e-3);
            }
        }
    }

    const COLORS: [Rgb; 6] = [[1.0; 3], [0.0; 3], [1.0, 0.0, 0.0], [0.0, 0.0, 1.0], [0.0, 1.0, 1.0], [0.4, 0.0, 0.0]];

    #[test]
    fn never_flashes_more_than_three_times_a_second() {
        for fps in [10.0, 20.0, 30.0, 60.0] {
            for hertz in [1.0, 2.0, 3.0, 4.0, 5.5, 8.0, 12.0, 15.0] {
                for a in COLORS {
                    for b in COLORS {
                        for size in [1.0, 0.3, 0.12] {
                            check(&run(fps, false, |t| {
                                let color = if (t * hertz).fract() < 0.5 { a } else { b };
                                color.map(|v| v * size)
                            }));
                        }
                    }
                }
            }
        }
    }

    #[test]
    fn noise_and_uneven_timing_stay_safe() {
        let mut seed = 7u32;
        let mut random = move || {
            seed = seed.wrapping_mul(1664525).wrapping_add(1013904223);
            (seed >> 8) as f32 / (1 << 24) as f32
        };
        let mut limiter = Limiter::default();
        let mut now = 0.0;
        let shown: Vec<_> = (0..20_000)
            .map(|_| {
                now += 0.001 + random() as f64 * 0.06;
                (now, limiter.step(&[[random(), random(), random()].map(f32::round)], now, false)[0])
            })
            .collect();
        check(&shown);
    }

    #[test]
    fn slow_changes_arrive_and_reduced_motion_only_fades() {
        let slow = run(30.0, false, |t| if t < 106.0 { [1.0, 0.5, 0.2] } else { [0.1, 0.2, 0.9] });
        assert!((slow.last().unwrap().1[2] - 0.9).abs() < 0.01);
        let gentle = run(30.0, true, |t| if (t * 2.0).fract() < 0.5 { [1.0; 3] } else { [0.0; 3] });
        for pair in gentle.windows(31) {
            assert!((measure(pair[0].1)[0] - measure(pair[30].1)[0]).abs() < 0.65);
        }
    }

    #[test]
    fn equally_bright_colors_fade_into_each_other() {
        // Green and purple with the same brightness and the same red
        let (green, purple) = ([0.05, 0.3, 0.0], [0.45, 0.13, 0.57]);
        assert!((0..2).all(|i| (measure(green)[i] - measure(purple)[i]).abs() < COUNTS[i]));
        for (gentle, most) in [(false, CHANNEL), (true, CHANNEL * GENTLE)] {
            for pair in run(30.0, gentle, |t| if (t * 4.0).fract() < 0.5 { green } else { purple }).windows(2) {
                assert!((0..3).all(|c| (pair[1].1[c] - pair[0].1[c]).abs() <= most / 30.0 + 1e-3));
            }
        }
    }

    #[test]
    fn a_device_that_comes_back_does_not_start_over() {
        let mut limiter = Limiter::default();
        let mut shown = vec![];
        for i in 0..600 {
            let now = i as f64 / 30.0;
            if i % 7 == 3 {
                limiter.step(&[], now, false);
            } else {
                shown.push((now, limiter.step(&[if i % 6 < 3 { [1.0; 3] } else { [0.0; 3] }], now, false)[0]));
            }
        }
        check(&shown);
    }
}
