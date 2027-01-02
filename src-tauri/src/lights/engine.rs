//! One thread that drives every light, at most 30 times a second and only while there's something to show.
//! Anything that can take long, like connecting, happens on other threads.
use super::bow::Bow;
use super::kept::{Kept, Saved};
use super::limiter::Limiter;
use super::show::{paint, sound_now, turned, Mode, Scene};
use super::tension::{Phase, Tension};
use super::{give_back, Device, Idle, Output, Rgb, Settings};
use std::collections::HashMap;
use std::panic::{catch_unwind, AssertUnwindSafe};
use std::sync::mpsc::{Receiver, RecvTimeoutError, Sender};
use std::sync::{Arc, Mutex};
use std::thread::JoinHandle;
use std::time::{Duration, Instant};

const TICK: Duration = Duration::from_millis(33);
/// While the lights only stay as they are.
const RESTING_TICK: Duration = Duration::from_millis(250);
/// Players stop for a moment between songs.
const PAUSED_AFTER: Duration = Duration::from_secs(2);
/// How long the lights burn down after the last song.
const SINK: Duration = Duration::from_secs(10);
const TEST: Duration = Duration::from_secs(4);
/// Bulbs need seconds for each change.
const SLOW_TEST: Duration = Duration::from_secs(12);
const TEST_COLORS: [Rgb; 2] = [[1.0, 0.4, 0.05], [0.05, 0.2, 1.0]];
/// How long quitting may take, for the lights to return to normal.
const GOODBYE: Duration = Duration::from_secs(4);
const PREVIEW_LEDS: usize = 24;
/// After a crash or a lost connection, lights that can't be reached yet are tried for this long. They stay saved for
/// the next start.
const GIVE_BACK_FOR: Duration = Duration::from_secs(5 * 60);
const GIVE_BACK_EVERY: Duration = Duration::from_millis(if cfg!(test) { 300 } else { 10_000 });

pub type Opened = Result<Box<dyn Output>, String>;
pub type Open = fn(&Device, &Saved) -> Opened;

pub enum Msg {
    Settings(Box<Settings>),
    Song { colors: Option<[Rgb; 3]>, playing: bool, gentle: bool },
    /// The lights start dark and are as bright as usual after this long.
    Rise(Option<Duration>),
    /// The music is over, and the lights burn down like a candle.
    Sink,
    /// Gold passes once along the lights, or stops doing that.
    Bow(bool),
    /// A build-up that someone holds, and how long it takes to the top.
    Build(Phase, Duration),
    /// How fast someone turns the record by hand.
    Hand(Option<f32>),
    Preview(bool),
    Test(String),
    Opened(String, u32, Opened),
    Quit(Sender<()>),
}

/// What the settings page shows for each device.
#[derive(Clone, Debug, Default, PartialEq, serde::Serialize)]
pub struct Status {
    pub state: &'static str,
    pub message: Option<String>,
}

pub type SharedStatus = Arc<Mutex<HashMap<String, Status>>>;

#[derive(Default)]
struct Slot {
    out: Option<Box<dyn Output>>,
    /// Goes up when the device's settings change, so an older connection isn't used.
    turn: u32,
    opening: bool,
    retry_at: Option<Instant>,
    fails: u32,
    problem: Option<String>,
    /// Stays over reconnects, so those can't cause flashes.
    limiter: Limiter,
    closing: Option<JoinHandle<()>>,
    give_back_at: Option<Instant>,
    /// Set by use, for a light that was lost just before a pause and still shows Glint's color.
    give_back_until: Option<Instant>,
    test: Option<Instant>,
    /// How bright it was when the candle began to burn down, compared to calm colors.
    sinks_from: Option<f32>,
    sent: Vec<Rgb>,
    sent_at: Option<Instant>,
}

impl Slot {
    fn release(&mut self) {
        if let Some(out) = self.out.take() {
            self.closing = out.release();
            // Switching on and off quickly shouldn't flash either
            self.retry_at = Some(Instant::now() + Duration::from_secs(1));
        }
        self.sent.clear();
    }

    fn fail(&mut self, problem: String) {
        self.out = None;
        self.sent.clear();
        self.problem = Some(problem);
        self.retry_at = Some(Instant::now() + Duration::from_secs(1 << self.fails.min(6)));
        self.fails += 1;
    }
}

pub struct Engine {
    settings: Settings,
    open: Open,
    wanted_colors: [Rgb; 3],
    colors: [Rgb; 3],
    playing: bool,
    paused_at: Option<Instant>,
    gentle: bool,
    rise: Option<(Instant, Duration)>,
    sink: Option<Instant>,
    bow: Option<Bow>,
    tension: Option<Tension>,
    hand: Option<f32>,
    /// How far the colors have gone around.
    turn: f32,
    preview: Option<Limiter>,
    show_preview: Box<dyn Fn(Vec<[u8; 3]>) + Send>,
    preview_at: Option<Instant>,
    slots: HashMap<String, Slot>,
    start: Instant,
    last: Instant,
    status: SharedStatus,
    messages: Sender<Msg>,
    kept: Kept,
    /// Set once the lights are known.
    give_back_until: Option<Instant>,
}

/// Glint's green, blue and purple, until there's a cover.
const USUAL: [Rgb; 3] = [[0.012, 0.485, 0.089], [0.044, 0.223, 0.922], [0.392, 0.09, 0.93]];

fn scale(colors: Vec<Rgb>, by: f32) -> Vec<Rgb> {
    colors.into_iter().map(|c| c.map(|v| v * by)).collect()
}

/// How bright it is after `passed`, from 0 to 1. Eyes see an even rise when it starts slowly.
fn rise(passed: Duration, long: Duration) -> f32 {
    let part = (passed.as_secs_f32() / long.as_secs_f32().max(0.001)).min(1.0);
    (part * part).max(0.004)
}

/// How much of a candle is left, with a little flicker that's too small to be a flash.
fn candle(passed: Duration) -> f32 {
    let (left, time) = ((1.0 - passed.as_secs_f32() / SINK.as_secs_f32()).max(0.0), passed.as_secs_f32() * std::f32::consts::TAU);
    let flicker = 0.025 * (time * 0.9).sin() + 0.02 * (time * 1.7).sin();
    left.powf(1.5) * (1.0 + flicker)
}

fn differ(a: &[Rgb], b: &[Rgb]) -> bool {
    a.len() != b.len() || a.iter().flatten().zip(b.iter().flatten()).any(|(a, b)| (a - b).abs() > 0.002)
}

fn total(colors: &[Rgb]) -> f32 {
    colors.iter().flatten().sum()
}

impl Engine {
    pub fn new(settings: Settings, open: Open, status: SharedStatus, messages: Sender<Msg>, show_preview: impl Fn(Vec<[u8; 3]>) + Send + 'static) -> Self {
        let now = Instant::now();
        Self {
            settings, open, status, messages,
            wanted_colors: USUAL,
            colors: USUAL,
            playing: false,
            paused_at: None,
            gentle: false,
            rise: None,
            sink: None,
            bow: None,
            tension: None,
            hand: None,
            turn: 0.0,
            preview: None,
            show_preview: Box::new(show_preview),
            preview_at: None,
            slots: HashMap::new(),
            start: now,
            last: now,
            kept: Kept::default(),
            give_back_until: None,
        }
    }

    /// Uses what was saved before a crash, if there was one.
    pub fn remember(mut self, kept: Kept) -> Self {
        kept.song(self.wanted_colors);
        self.kept = kept;
        self
    }

    pub fn run(mut self, messages: Receiver<Msg>) {
        let mut next: Option<Instant> = None;
        loop {
            let message = match next {
                Some(at) => messages.recv_timeout(at.saturating_duration_since(Instant::now())),
                None => messages.recv().map_err(|_| RecvTimeoutError::Disconnected),
            };
            match message {
                Ok(Msg::Quit(done)) => {
                    self.quit(&messages);
                    let _ = done.send(());
                    return;
                }
                Ok(message) => self.take(message, Instant::now()),
                Err(RecvTimeoutError::Disconnected) => return,
                Err(RecvTimeoutError::Timeout) => {}
            }
            // Many messages at once don't make the lights any faster
            if next.is_none_or(|at| Instant::now() >= at) {
                next = self.tick(Instant::now()).map(|wait| self.last + wait);
            }
        }
    }

    fn take(&mut self, message: Msg, now: Instant) {
        match message {
            Msg::Settings(new) => {
                for old in &self.settings.devices {
                    let same = new.devices.iter().any(|d| d.id == old.id && d.connects_like(old));
                    let slot = self.slots.entry(old.id.clone()).or_default();
                    if !same {
                        slot.release();
                        slot.turn += 1;
                        slot.opening = false;
                        slot.problem = None;
                        slot.fails = 0;
                    }
                }
                self.settings = *new;
                if !self.settings.enabled {
                    (self.bow, self.tension) = (None, None);
                }
                if self.give_back_until.is_none() {
                    self.kept.only(&self.settings.devices);
                    self.give_back_until = Some(now + GIVE_BACK_FOR);
                }
            }
            Msg::Song { colors, playing, gentle } => {
                let colors = colors.unwrap_or(USUAL);
                let new_colors = colors != self.wanted_colors;
                if new_colors {
                    self.kept.song(colors);
                }
                self.wanted_colors = colors;
                if self.playing && !playing {
                    self.paused_at = Some(now);
                }
                if let Some(bow) = self.bow.as_mut().filter(|_| !playing || gentle || new_colors) {
                    bow.end(now);
                }
                if let Some(tension) = self.tension.as_mut().filter(|_| !playing || gentle) {
                    tension.end(now, false);
                }
                if playing {
                    self.sink = None;
                }
                (self.playing, self.gentle) = (playing, gentle);
            }
            Msg::Rise(long) => self.rise = long.map(|long| (now, long)),
            // The song may end a moment later, because that's said on another way
            Msg::Sink => self.sink = (self.settings.enabled && !self.gentle).then_some(now),
            Msg::Bow(true) if self.settings.enabled && self.playing && !self.gentle => self.bow = Some(Bow::new(now)),
            Msg::Bow(true) => {}
            Msg::Bow(false) => {
                if let Some(bow) = &mut self.bow {
                    bow.end(now);
                }
            }
            Msg::Build(Phase::Up, long) => {
                if self.settings.enabled && self.playing && !self.gentle {
                    self.tension = Some(Tension::new(now, long));
                }
            }
            Msg::Build(phase, _) => {
                if let Some(tension) = &mut self.tension {
                    tension.end(now, phase == Phase::Drop);
                }
            }
            Msg::Hand(speed) => self.hand = speed,
            Msg::Preview(on) => {
                if on != self.preview.is_some() {
                    self.preview = on.then(Limiter::default);
                }
            }
            Msg::Test(id) => {
                let slot = self.slots.entry(id).or_default();
                slot.test = Some(now);
                if slot.out.is_none() && slot.closing.is_none() {
                    slot.retry_at = None;
                }
            }
            Msg::Opened(id, turn, result) => {
                let slot = self.slots.entry(id).or_default();
                if slot.turn != turn {
                    if let Ok(out) = result {
                        slot.closing = out.release();
                    }
                    return;
                }
                slot.opening = false;
                match result {
                    Ok(out) => {
                        slot.out = Some(out);
                        (slot.fails, slot.problem) = (0, None);
                        // Time spent connecting doesn't count
                        slot.test = slot.test.map(|_| now);
                    }
                    Err(problem) => {
                        slot.test = None;
                        slot.fail(problem);
                    }
                }
            }
            Msg::Quit(_) => {}
        }
    }

    /// Returns how long to wait, or None when there's nothing to do.
    fn tick(&mut self, now: Instant) -> Option<Duration> {
        let passed = now.duration_since(self.last).as_secs_f32();
        self.last = now;
        let part = 1.0 - (-passed / 1.2).exp();
        for (color, wanted) in self.colors.iter_mut().flatten().zip(self.wanted_colors.iter().flatten()) {
            *color += (wanted - *color) * part;
        }
        let time = now.duration_since(self.start).as_secs_f64();
        self.turn = (self.turn + turned(passed, self.hand)).rem_euclid(1.0);
        let sound = sound_now();
        let mut scene = Scene { mode: self.settings.mode, colors: &self.colors, sound: &sound, still: self.gentle, turn: self.turn, now };
        let playing = self.playing || self.paused_at.is_some_and(|at| now.duration_since(at) < PAUSED_AFTER);
        self.sink.take_if(|at| now.duration_since(*at) >= SINK);
        let sink = self.sink.filter(|_| !self.playing);
        let playing = playing || sink.is_some();
        let risen = self.rise.map_or(1.0, |(since, long)| rise(now.duration_since(since), long));
        self.bow.take_if(|bow| bow.is_over(now));
        self.tension.take_if(|tension| tension.is_over(now));
        let mut wait = None;
        let mut statuses = HashMap::new();

        for device in &self.settings.devices {
            let slot = self.slots.entry(device.id.clone()).or_default();
            let slow = slot.out.as_ref().is_some_and(|o| o.is_slow());
            let test = slot.test.map(|at| now.duration_since(at)).filter(|t| slot.opening || *t < if slow { SLOW_TEST } else { TEST });
            if test.is_none() {
                slot.test = None;
            }
            let on = self.settings.enabled && device.on;
            let wanted = test.is_some() || on && (playing || self.settings.idle != Idle::Normal);
            let mut status = Status { state: if on { "waiting" } else { "off" }, message: slot.problem.clone().filter(|_| wanted || on) };
            if slot.closing.as_ref().is_some_and(JoinHandle::is_finished) {
                slot.closing = None;
            }
            if !wanted {
                slot.release();
                self.kept.uses(&device.id, false);
                let saved = self.kept.of(device);
                if slot.give_back_until.or(self.give_back_until).is_some_and(|until| now < until) && !saved.is_empty() {
                    wait = wait.or(Some(RESTING_TICK));
                    if slot.closing.is_none() && slot.give_back_at.is_none_or(|at| now >= at) {
                        slot.give_back_at = Some(now + GIVE_BACK_EVERY);
                        let device = device.clone();
                        // When a song starts, it waits for this
                        slot.closing = Some(std::thread::spawn(move || drop(give_back(&device, &saved))));
                    }
                }
                statuses.insert(device.id.clone(), status);
                continue;
            }
            slot.give_back_until = Some(now + GIVE_BACK_FOR);
            wait = wait.or(Some(RESTING_TICK));
            if slot.out.is_none() {
                if slot.closing.is_none() && !slot.opening && slot.retry_at.is_none_or(|at| now >= at) {
                    slot.opening = true;
                    self.kept.uses(&device.id, true);
                    let (open, saved, device, turn, messages) = (self.open, self.kept.of(device), device.clone(), slot.turn, self.messages.clone());
                    std::thread::spawn(move || {
                        // Without an answer, the light would stay on "connecting" until Glint starts again
                        let opened = catch_unwind(AssertUnwindSafe(|| open(&device, &saved)))
                            .unwrap_or_else(|_| Err("Something went wrong with this light. Glint tries it again.".into()));
                        let _ = messages.send(Msg::Opened(device.id, turn, opened));
                    });
                }
                status.state = if status.message.is_some() { "problem" } else { "connecting" };
                statuses.insert(device.id.clone(), status);
                continue;
            }
            let Some(out) = &mut slot.out else { continue };
            if sink.is_none() {
                slot.sinks_from = None;
            }
            let strips = out.strips();
            let count = strips.iter().sum();
            scene.mode = if out.is_slow() { Mode::Calm } else { device.mode.unwrap_or(self.settings.mode) };
            let target = match test {
                Some(t) if out.is_slow() => vec![TEST_COLORS[(t > SLOW_TEST / 2) as usize]; count],
                Some(t) => {
                    let wave = 0.5 - 0.5 * (t.as_secs_f32() * std::f32::consts::PI).cos();
                    vec![TEST_COLORS[(t > TEST / 2) as usize].map(|v| v * wave); count]
                }
                None if sink.is_some() => {
                    let colors = paint(&Scene { mode: Mode::Calm, ..scene }, &strips);
                    let level = self.settings.brightness * device.brightness;
                    let from = *slot.sinks_from.get_or_insert_with(|| (total(&slot.sent) / (total(&colors) * level).max(0.001)).min(1.0));
                    scale(colors, from * sink.map_or(0.0, |since| candle(now.duration_since(since))))
                }
                None if playing => {
                    let colors = paint(&scene, &strips);
                    // Bulbs need seconds for each color, so they'd only get there after the drop
                    let colors = if let Some(tension) = self.tension.as_ref().filter(|_| !out.is_slow()) { tension.over(colors, now) } else { colors };
                    let colors = if let Some(bow) = &self.bow { bow.over(colors, out.is_slow(), now) } else { colors };
                    scale(colors, risen)
                }
                None if self.settings.idle == Idle::Dim => scale(paint(&Scene { mode: Mode::Calm, still: true, ..scene }, &strips), 0.15),
                None => vec![[0.0; 3]; count],
            };
            let target = scale(target, self.settings.brightness * device.brightness);
            let shown = slot.limiter.step(&target, time, self.gentle);
            if playing || test.is_some() || differ(&shown, &target) {
                wait = Some(TICK);
            }
            let since = slot.sent_at.map_or(Duration::MAX, |at| now.duration_since(at));
            // Bulbs only take a color every few seconds, so they'd stay dark that long with the start of a fade
            let on_its_way = out.is_slow() && total(&shown) < 0.8 * total(&target);
            if !on_its_way && since >= out.gap() && differ(&shown, &slot.sent) || out.keep_alive().is_some_and(|k| since >= k) {
                (slot.sent, slot.sent_at) = (shown.clone(), Some(now));
                if let Err(problem) = out.show(&shown) {
                    slot.fail(problem);
                }
            }
            status.message = slot.problem.clone().or_else(|| slot.out.as_ref().and_then(|o| o.problem()));
            status.state = if status.message.is_some() { "problem" } else { "on" };
            statuses.insert(device.id.clone(), status);
        }

        // Gone from the settings
        let kept = &self.settings.devices;
        self.slots.retain(|id, slot| {
            let known = kept.iter().any(|d| d.id == *id);
            if !known {
                slot.release();
            }
            let stays = known || slot.closing.as_ref().is_some_and(|c| !c.is_finished());
            if !stays {
                self.kept.forget(id);
            }
            stays
        });
        if let Ok(mut shared) = self.status.lock() {
            *shared = statuses;
        }

        if let Some(limiter) = &mut self.preview {
            wait = Some(TICK);
            scene.mode = self.settings.mode;
            let colors = paint(&scene, &[PREVIEW_LEDS]);
            let colors = if let Some(tension) = &self.tension { tension.over(colors, now) } else { colors };
            let shown = limiter.step(&scale(colors, self.settings.brightness), time, self.gentle);
            if self.preview_at.is_none_or(|at| now.duration_since(at) >= TICK * 2 - TICK / 2) {
                self.preview_at = Some(now);
                (self.show_preview)(shown.into_iter().map(|c| c.map(|v| (v.powf(1.0 / 2.2) * 255.0).round() as u8)).collect());
            }
        }
        wait
    }

    /// Returns every light to normal.
    fn quit(&mut self, messages: &Receiver<Msg>) {
        let deadline = Instant::now() + GOODBYE;
        self.slots.values_mut().for_each(Slot::release);
        while self.slots.values().any(|s| s.opening) {
            // One that is just connecting may already have changed something
            match messages.recv_timeout(deadline.saturating_duration_since(Instant::now())) {
                Ok(Msg::Opened(id, _, result)) => {
                    let slot = self.slots.entry(id).or_default();
                    slot.opening = false;
                    slot.out = result.ok();
                    slot.release();
                }
                Ok(_) => {}
                Err(_) => break,
            }
        }
        for slot in self.slots.values_mut() {
            while slot.closing.as_ref().is_some_and(|c| !c.is_finished()) && Instant::now() < deadline {
                std::thread::sleep(Duration::from_millis(20));
            }
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::lights::Kind;
    use std::sync::mpsc::channel;

    type Log = Arc<Mutex<Vec<(Instant, Option<Vec<Rgb>>)>>>;
    static LOGS: Mutex<Option<HashMap<String, Log>>> = Mutex::new(None);

    fn log(id: &str) -> Log {
        LOGS.lock().unwrap().get_or_insert_default().entry(id.into()).or_default().clone()
    }

    struct Fake(Log);
    impl Output for Fake {
        fn strips(&self) -> Vec<usize> {
            vec![2]
        }
        fn gap(&self) -> Duration {
            Duration::from_millis(40)
        }
        fn show(&mut self, colors: &[Rgb]) -> Result<(), String> {
            self.0.lock().unwrap().push((Instant::now(), Some(colors.to_vec())));
            Ok(())
        }
        fn release(self: Box<Self>) -> Option<JoinHandle<()>> {
            self.0.lock().unwrap().push((Instant::now(), None));
            None
        }
    }

    fn open(device: &Device, _: &Saved) -> Opened {
        if device.address == "gone" { Err("Not there.".into()) } else { Ok(Box::new(Fake(log(&device.id)))) }
    }

    fn device(id: &str, address: &str) -> Device {
        Device { id: id.into(), kind: Kind::Wled, address: address.into(), on: true, brightness: 0.5, ..Default::default() }
    }

    fn start(settings: Settings) -> (Sender<Msg>, SharedStatus, Receiver<Vec<[u8; 3]>>) {
        let (messages, inbox) = channel();
        let (previews, seen) = channel();
        let status = SharedStatus::default();
        let engine = Engine::new(settings, open, status.clone(), messages.clone(), move |p| drop(previews.send(p)));
        std::thread::spawn(move || engine.run(inbox));
        (messages, status, seen)
    }

    fn song(playing: bool) -> Msg {
        Msg::Song { colors: Some([[1.0; 3]; 3]), playing, gentle: false }
    }

    fn quit(messages: &Sender<Msg>) {
        let (done, wait) = channel();
        messages.send(Msg::Quit(done)).unwrap();
        wait.recv_timeout(Duration::from_secs(6)).unwrap();
    }

    fn pause(ms: u64) {
        std::thread::sleep(Duration::from_millis(ms));
    }

    #[test]
    fn plays_within_limits_and_returns_to_normal_when_paused() {
        let settings = Settings { enabled: true, brightness: 0.8, devices: vec![device("a", "x"), device("lost", "gone")], ..Default::default() };
        let (messages, status, _) = start(settings);
        messages.send(song(true)).unwrap();
        pause(1500);
        {
            let log = log("a");
            let log = log.lock().unwrap();
            assert!((10..=38).contains(&log.len()), "{}", log.len());
            for pair in log.windows(2) {
                assert!(pair[1].0 - pair[0].0 >= Duration::from_millis(38));
            }
            // Half of 0.8 of the calm level
            assert!(log.iter().flat_map(|l| l.1.iter().flatten().flatten()).all(|v| *v <= 0.8 * 0.5 * 0.8 + 1e-4));
            let now = status.lock().unwrap().clone();
            assert_eq!((now["a"].state, now["lost"].state), ("on", "problem"));
            assert_eq!(now["lost"].message.as_deref(), Some("Not there."));
        }
        messages.send(song(false)).unwrap();
        pause(2600);
        let count = log("a").lock().unwrap().len();
        assert!(log("a").lock().unwrap().last().unwrap().1.is_none());
        pause(400);
        assert_eq!(log("a").lock().unwrap().len(), count);
        quit(&messages);
    }

    /// A real LIFX connection that is lost after some colors, and can't be made again while the song plays.
    struct Lost(Box<dyn Output>, u32);
    impl Output for Lost {
        fn strips(&self) -> Vec<usize> {
            self.0.strips()
        }
        fn gap(&self) -> Duration {
            self.0.gap()
        }
        fn show(&mut self, colors: &[Rgb]) -> Result<(), String> {
            self.1 += 1;
            if self.1 > 8 { Err("Lost.".into()) } else { self.0.show(colors) }
        }
        fn release(self: Box<Self>) -> Option<JoinHandle<()>> {
            unreachable!()
        }
    }

    #[test]
    fn a_light_that_was_lost_before_a_pause_still_goes_back() {
        fn open(device: &Device, saved: &Saved) -> Opened {
            if !saved.is_empty() {
                return Err("Still lost.".into());
            }
            Ok(Box::new(Lost(Box::new(crate::lights::lifx::open(&device.address, saved)?), 0)))
        }
        let (at, seen) = crate::lights::lifx::tests::bulb();
        let light = Device { kind: Kind::Lifx, ..device("e", &at.to_string()) };
        let settings = Settings { enabled: true, brightness: 1.0, devices: vec![light], ..Default::default() };
        let (messages, inbox) = channel();
        let engine = Engine::new(settings, open, SharedStatus::default(), messages.clone(), |_| {});
        std::thread::spawn(move || engine.run(inbox));
        messages.send(song(true)).unwrap();
        pause(3000);
        let is_back = |body: &[u8]| body[1..9] == crate::lights::lifx::tests::BEFORE;
        let sent = |()| seen.try_iter().filter(|(kind, _)| *kind == 102).map(|(_, body)| body).collect::<Vec<_>>();
        let playing = sent(());
        assert!(playing.len() > 2 && !playing.iter().any(|b| is_back(b)));
        messages.send(song(false)).unwrap();
        pause(4500);
        let paused = sent(());
        assert!(!paused.is_empty() && paused.iter().all(|b| is_back(b)));
        quit(&messages);
    }

    #[test]
    fn a_crash_while_connecting_is_a_problem_and_is_tried_again() {
        static TRIES: std::sync::atomic::AtomicU32 = std::sync::atomic::AtomicU32::new(0);
        fn open(device: &Device, _: &Saved) -> Opened {
            match TRIES.fetch_add(1, std::sync::atomic::Ordering::SeqCst) {
                0 => panic!("made up by a test"),
                _ => Ok(Box::new(Fake(log(&device.id)))),
            }
        }
        let settings = Settings { enabled: true, devices: vec![device("crash", "x")], ..Default::default() };
        let (messages, inbox) = channel();
        let status = SharedStatus::default();
        let engine = Engine::new(settings, open, status.clone(), messages.clone(), |_| {});
        std::thread::spawn(move || engine.run(inbox));
        messages.send(song(true)).unwrap();
        pause(500);
        assert_eq!(status.lock().unwrap()["crash"].state, "problem");
        pause(1500);
        assert_eq!(status.lock().unwrap()["crash"].state, "on");
        quit(&messages);
    }

    #[test]
    fn off_by_default_and_tests_one_device() {
        let (messages, _, _) = start(Settings { devices: vec![device("b", "x"), device("c", "x")], ..Default::default() });
        messages.send(song(true)).unwrap();
        messages.send(Msg::Test("b".into())).unwrap();
        pause(4700);
        let shown = log("b");
        let shown = shown.lock().unwrap();
        assert!(shown.len() > 20 && shown.last().unwrap().1.is_none());
        assert!(log("c").lock().unwrap().is_empty());
        quit(&messages);
    }

    #[test]
    fn rests_when_idle_and_lets_go_on_quit() {
        let settings = Settings { enabled: true, idle: Idle::Dim, devices: vec![device("d", "x")], ..Default::default() };
        // With a clock of its own, because the last bit of the fade comes at a slightly different time on every computer
        let begin = Instant::now();
        let mut engine = Engine::new(settings.clone(), open, SharedStatus::default(), channel().0, |_| {});
        (engine.start, engine.last) = (begin, begin);
        engine.take(song(false), begin);
        let shown = Log::default();
        engine.slots.entry("d".into()).or_default().out = Some(Box::new(Fake(shown.clone())));
        let mut run_until = |from: u64, to: u64| {
            let mut at = Duration::from_millis(from);
            while at < Duration::from_millis(to) {
                at += engine.tick(begin + at).unwrap();
            }
            shown.lock().unwrap().len()
        };
        let count = run_until(0, 8000);
        assert!(count > 2);
        assert_eq!(run_until(8000, 60_000), count);

        let (messages, _, _) = start(settings.clone());
        messages.send(song(false)).unwrap();
        pause(1500);
        assert!(!log("d").lock().unwrap().is_empty());
        // A name isn't a reason to connect again
        let mut renamed = settings.clone();
        renamed.devices[0].name = "New".into();
        messages.send(Msg::Settings(Box::new(renamed))).unwrap();
        pause(100);
        assert!(log("d").lock().unwrap().iter().all(|l| l.1.is_some()));
        quit(&messages);
        assert!(log("d").lock().unwrap().last().unwrap().1.is_none());
    }

    /// Has a clock of its own, so a slow computer doesn't matter.
    #[test]
    fn gets_brighter_with_the_alarm() {
        let settings = Settings { enabled: true, brightness: 1.0, devices: vec![device("rise", "x")], ..Default::default() };
        let start = Instant::now();
        let at = |ms: u64| start + Duration::from_millis(ms);
        let mut engine = Engine::new(settings, open, SharedStatus::default(), channel().0, |_| {});
        (engine.start, engine.last) = (start, start);
        engine.take(Msg::Rise(Some(Duration::from_millis(2400))), start);
        engine.take(song(true), start);
        let shown = Log::default();
        engine.slots.entry("rise".into()).or_default().out = Some(Box::new(Fake(shown.clone())));
        let mut levels = vec![];
        for ms in (0..3400).step_by(33) {
            engine.tick(at(ms));
            let level = shown.lock().unwrap().last().and_then(|l| l.1.as_ref()).map_or(0.0, |c| c.iter().flatten().fold(0.0f32, |a, b| a.max(*b)));
            levels.push(level);
        }
        let brightest = |from: usize, to: usize| levels[from / 33..to / 33].iter().fold(0.0f32, |a, b| a.max(*b));
        let (first, middle, last) = (brightest(0, 600), brightest(900, 1300), brightest(2900, 3400));
        assert!(first < 0.05 && middle > first && middle < last * 0.6 && last > 0.2, "{first} {middle} {last}");
        assert_eq!([rise(Duration::ZERO, Duration::from_secs(1)), rise(Duration::from_secs(9), Duration::from_secs(1))], [0.004, 1.0]);
    }

    /// Drives the engine by hand, with a clock of its own.
    #[test]
    fn bows_once_and_ends_with_the_song() {
        let settings = Settings { enabled: true, brightness: 1.0, devices: vec![Device { brightness: 1.0, ..device("bow", "x") }], ..Default::default() };
        let blue = |playing, gentle, shade| Msg::Song { colors: Some([[0.0, 0.0, shade]; 3]), playing, gentle };
        let start = Instant::now();
        let at = |ms: u64| start + Duration::from_millis(ms);
        // Plays for three seconds, then sends the messages at their times. Returns the red of the first light.
        let run = |settings: &Settings, first: Msg, messages: Vec<(u64, Msg)>| {
            let (sender, _inbox) = channel();
            let mut engine = Engine::new(settings.clone(), open, SharedStatus::default(), sender, |_| {});
            (engine.start, engine.last) = (start, start);
            engine.take(first, start);
            let shown = Log::default();
            let slot = engine.slots.entry("bow".into()).or_default();
            slot.out = Some(Box::new(Fake(shown.clone())));
            let mut messages = messages.into_iter().peekable();
            let mut red = vec![];
            for ms in (0..9000).step_by(33) {
                while let Some((_, message)) = messages.next_if(|(when, _)| *when <= ms) {
                    engine.take(message, at(ms));
                }
                engine.tick(at(ms));
                red.push(shown.lock().unwrap().last().and_then(|l| l.1.as_ref()).map_or(0.0, |colors| colors[0][0]));
            }
            red
        };
        let most = |red: &[f32], from: usize, to: usize| red[from / 33..to / 33].iter().fold(0.0f32, |a, b| a.max(*b));

        let whole = run(&settings, blue(true, false, 1.0), vec![(3000, Msg::Bow(true))]);
        assert!(most(&whole, 0, 3000) < 0.01 && most(&whole, 3000, 7000) > 0.75 && most(&whole, 7200, 9000) < 0.01, "{whole:?}");
        assert!(whole.windows(2).all(|w| (w[1] - w[0]).abs() < 0.1));

        // At a pause, a new song or when it's told to, it goes within a second, without a jump. With reduced motion
        // everything fades slowly, this too
        for (end, gone) in [(blue(false, false, 1.0), 5400), (blue(true, false, 0.5), 5400), (Msg::Bow(false), 5400), (blue(true, true, 1.0), 8000)] {
            let red = run(&settings, blue(true, false, 1.0), vec![(3000, Msg::Bow(true)), (4500, end)]);
            assert!(most(&red, 4000, 4500) > 0.75 && red.windows(2).all(|w| (w[1] - w[0]).abs() < 0.15), "{red:?}");
            assert!(most(&red, gone, 9000) < 0.01, "{red:?}");
        }

        // Never by itself later: not while paused, with reduced motion or with the lights off
        for first in [blue(false, false, 1.0), blue(true, true, 1.0)] {
            assert!(most(&run(&settings, first, vec![(1000, Msg::Bow(true)), (1500, blue(true, false, 1.0))]), 0, 9000) < 0.01);
        }
        let off = || Msg::Settings(Box::new(Settings { enabled: false, ..settings.clone() }));
        let on = Msg::Settings(Box::new(settings.clone()));
        let mut engine = Engine::new(settings.clone(), open, SharedStatus::default(), channel().0, |_| {});
        engine.take(blue(true, false, 1.0), start);
        engine.take(Msg::Bow(true), start);
        assert!(engine.bow.is_some());
        engine.take(off(), at(100));
        engine.take(on, at(200));
        assert!(engine.bow.is_none());
    }

    #[test]
    fn a_build_up_draws_the_lights_in_and_the_drop_opens_them() {
        let settings = Settings { enabled: true, brightness: 1.0, devices: vec![Device { brightness: 1.0, ..device("tension", "x") }], ..Default::default() };
        let start = Instant::now();
        let at = |ms: u64| start + Duration::from_millis(ms);
        // The last light of the two, and whether it's with the colors standing still
        let run = |gentle: bool, messages: Vec<(u64, Msg)>| {
            let mut engine = Engine::new(settings.clone(), open, SharedStatus::default(), channel().0, |_| {});
            (engine.start, engine.last) = (start, start);
            engine.take(Msg::Song { colors: Some([[0.0, 0.0, 1.0]; 3]), playing: true, gentle }, start);
            let shown = Log::default();
            engine.slots.entry("tension".into()).or_default().out = Some(Box::new(Fake(shown.clone())));
            let mut messages = messages.into_iter().peekable();
            (0..12_000).step_by(33).map(|ms| {
                while let Some((_, message)) = messages.next_if(|(when, _)| *when <= ms) {
                    engine.take(message, at(ms));
                }
                engine.tick(at(ms));
                shown.lock().unwrap().last().and_then(|l| l.1.as_ref()).map_or(0.0, |colors| colors[1][2])
            }).collect::<Vec<f32>>()
        };
        let up = || (6000, Msg::Build(Phase::Up, Duration::from_secs(2)));
        let blue = run(false, vec![up(), (8450, Msg::Build(Phase::Drop, Duration::ZERO))]);
        let now = |ms: usize| blue[ms / 33];
        assert!((now(5900) - 0.8).abs() < 0.02 && now(8400) < 0.05 && now(9300) > 0.85 && (now(11_500) - 0.8).abs() < 0.03, "{blue:?}");
        // With reduced motion, and while it's paused, nothing of it is seen
        assert!(run(true, vec![up()])[7000 / 33..].iter().all(|v| (v - 0.8).abs() < 0.02));
        let paused = Msg::Song { colors: Some([[0.0, 0.0, 1.0]; 3]), playing: false, gentle: false };
        let stopped = run(false, vec![up(), (8000, paused)]);
        assert!(stopped[9400 / 33] > 0.7, "{stopped:?}");
    }

    #[test]
    fn burns_down_like_a_candle_after_the_last_song() {
        let settings = Settings { enabled: true, brightness: 1.0, devices: vec![Device { brightness: 1.0, ..device("candle", "x") }], ..Default::default() };
        let start = Instant::now();
        let run = |messages: Vec<(u64, Msg)>| {
            let mut engine = Engine::new(settings.clone(), open, SharedStatus::default(), channel().0, |_| {});
            (engine.start, engine.last) = (start, start);
            engine.take(song(true), start);
            let shown = Log::default();
            engine.slots.entry("candle".into()).or_default().out = Some(Box::new(Fake(shown.clone())));
            let mut messages = messages.into_iter().peekable();
            (0..15_000).step_by(33).map(|ms| {
                let now = start + Duration::from_millis(ms);
                while let Some((_, message)) = messages.next_if(|(when, _)| *when <= ms) {
                    engine.take(message, now);
                }
                engine.tick(now);
                // Less than nothing once the light is back to how it was before
                shown.lock().unwrap().last().map_or(0.0, |l| l.1.as_ref().map_or(-1.0, |colors| colors[0][0]))
            }).collect::<Vec<f32>>()
        };
        let red = run(vec![(3000, song(false)), (3050, Msg::Sink)]);
        let at = |ms: usize| red[ms / 33];
        assert!(at(3000) > 0.7 && at(6000) < at(3500) && (0.2..0.4).contains(&at(8000)) && (0.0..0.03).contains(&at(12_500)) && at(13_300) == -1.0, "{red:?}");
        assert!(red[3000 / 33..13_000 / 33].windows(2).all(|w| (w[1] - w[0]).abs() < 0.05), "{red:?}");
        // Another song lights them again, and a pause after that is only a pause
        let red = run(vec![(3000, song(false)), (3050, Msg::Sink), (7000, song(true)), (9000, song(false))]);
        assert!(red[8900 / 33] > 0.7 && red[11_200 / 33] == -1.0, "{red:?}");
    }

    #[test]
    fn each_device_can_have_a_style_of_its_own() {
        let bright = |id, mode| Device { brightness: 1.0, mode, ..device(id, "x") };
        let settings = Settings { enabled: true, brightness: 1.0, devices: vec![bright("shared", None), bright("own", Some(Mode::Spectrum))], ..Default::default() };
        let start = Instant::now();
        let mut engine = Engine::new(settings, open, SharedStatus::default(), channel().0, |_| {});
        (engine.start, engine.last) = (start, start);
        engine.take(song(true), start);
        let logs = ["shared", "own"].map(|id| {
            let shown = Log::default();
            engine.slots.entry(id.into()).or_default().out = Some(Box::new(Fake(shown.clone())));
            shown
        });
        // Only bass
        crate::lights::show::hear(&[1.0, 1.0, 0.0, 0.0]);
        for ms in (0..800).step_by(33) {
            engine.tick(start + Duration::from_millis(ms));
        }
        let [shared, own] = logs.map(|log| log.lock().unwrap().last().unwrap().1.clone().unwrap());
        assert!(total(&own[..1]) > 1.2 * total(&shared[..1]) && total(&own[1..]) < 0.2 * total(&shared[1..]), "{shared:?} {own:?}");
    }

    #[test]
    fn previews_without_any_lights() {
        let (messages, _, previews) = start(Settings { brightness: 1.0, ..Default::default() });
        messages.send(Msg::Preview(true)).unwrap();
        pause(700);
        messages.send(Msg::Preview(false)).unwrap();
        let seen: Vec<_> = previews.try_iter().collect();
        assert!((5..=15).contains(&seen.len()), "{}", seen.len());
        assert_eq!(seen[0].len(), PREVIEW_LEDS);
        assert!(seen.last().unwrap()[0].iter().any(|v| *v > 40));
        quit(&messages);
    }
}
