//! One thread that drives every light, at most 30 times a second and only while there's something to show.
//! Anything that can take long, like connecting, happens on other threads.
use super::kept::{Kept, Saved};
use super::limiter::Limiter;
use super::show::{paint, sound_now, Mode, Scene};
use super::{give_back, Device, Idle, Output, Rgb, Settings};
use std::collections::HashMap;
use std::sync::mpsc::{Receiver, RecvTimeoutError, Sender};
use std::sync::{Arc, Mutex};
use std::thread::JoinHandle;
use std::time::{Duration, Instant};

const TICK: Duration = Duration::from_millis(33);
/// While the lights only stay as they are.
const RESTING_TICK: Duration = Duration::from_millis(250);
/// Players stop for a moment between songs.
const PAUSED_AFTER: Duration = Duration::from_secs(2);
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
                Ok(message) => self.take(message),
                Err(RecvTimeoutError::Disconnected) => return,
                Err(RecvTimeoutError::Timeout) => {}
            }
            // Many messages at once don't make the lights any faster
            if next.is_none_or(|at| Instant::now() >= at) {
                next = self.tick().map(|wait| self.last + wait);
            }
        }
    }

    fn take(&mut self, message: Msg) {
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
                if self.give_back_until.is_none() {
                    self.kept.only(&self.settings.devices);
                    self.give_back_until = Some(Instant::now() + GIVE_BACK_FOR);
                }
            }
            Msg::Song { colors, playing, gentle } => {
                let colors = colors.unwrap_or(USUAL);
                if colors != self.wanted_colors {
                    self.kept.song(colors);
                }
                self.wanted_colors = colors;
                if self.playing && !playing {
                    self.paused_at = Some(Instant::now());
                }
                (self.playing, self.gentle) = (playing, gentle);
            }
            Msg::Preview(on) => {
                if on != self.preview.is_some() {
                    self.preview = on.then(Limiter::default);
                }
            }
            Msg::Test(id) => {
                let slot = self.slots.entry(id).or_default();
                slot.test = Some(Instant::now());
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
                        slot.test = slot.test.map(|_| Instant::now());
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
    fn tick(&mut self) -> Option<Duration> {
        let now = Instant::now();
        let passed = now.duration_since(self.last).as_secs_f32();
        self.last = now;
        let part = 1.0 - (-passed / 1.2).exp();
        for (color, wanted) in self.colors.iter_mut().flatten().zip(self.wanted_colors.iter().flatten()) {
            *color += (wanted - *color) * part;
        }
        let time = now.duration_since(self.start).as_secs_f64();
        let sound = sound_now();
        let mut scene = Scene { mode: self.settings.mode, colors: &self.colors, sound: &sound, still: self.gentle, time, now };
        let playing = self.playing || self.paused_at.is_some_and(|at| now.duration_since(at) < PAUSED_AFTER);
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
                        let opened = open(&device, &saved);
                        let _ = messages.send(Msg::Opened(device.id, turn, opened));
                    });
                }
                status.state = if status.message.is_some() { "problem" } else { "connecting" };
                statuses.insert(device.id.clone(), status);
                continue;
            }
            let Some(out) = &mut slot.out else { continue };
            let strips = out.strips();
            let count = strips.iter().sum();
            scene.mode = if out.is_slow() { Mode::Calm } else { self.settings.mode };
            let target = match test {
                Some(t) if out.is_slow() => vec![TEST_COLORS[(t > SLOW_TEST / 2) as usize]; count],
                Some(t) => {
                    let wave = 0.5 - 0.5 * (t.as_secs_f32() * std::f32::consts::PI).cos();
                    vec![TEST_COLORS[(t > TEST / 2) as usize].map(|v| v * wave); count]
                }
                None if playing => paint(&scene, &strips),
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
            let shown = limiter.step(&scale(paint(&scene, &[PREVIEW_LEDS]), self.settings.brightness), time, self.gentle);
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
        let (messages, _, _) = start(settings.clone());
        messages.send(song(false)).unwrap();
        pause(4800);
        let count = log("d").lock().unwrap().len();
        pause(600);
        assert_eq!(log("d").lock().unwrap().len(), count);
        // A name isn't a reason to connect again
        let mut renamed = settings.clone();
        renamed.devices[0].name = "New".into();
        messages.send(Msg::Settings(Box::new(renamed))).unwrap();
        pause(100);
        assert!(log("d").lock().unwrap().iter().all(|l| l.1.is_some()));
        quit(&messages);
        assert!(log("d").lock().unwrap().last().unwrap().1.is_none());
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
