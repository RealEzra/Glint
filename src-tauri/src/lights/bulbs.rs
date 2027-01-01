//! Smart bulbs behind a hub. Zigbee and Thread carry very little, so bulbs only get slow fades: one command at a
//! time with a pause after each, and always the newest color. A thread of its own waits for the hub.
//! Bulbs that are off stay off.
use super::{Output, Part, Rgb, Saved};
use serde_json::Value;
use std::collections::HashMap;
use std::sync::{Arc, Condvar, Mutex};
use std::thread::JoinHandle;
use std::time::{Duration, Instant};

#[derive(Clone, Debug, Default)]
pub struct Bulb {
    pub id: String,
    pub name: String,
    pub on: bool,
    /// Bulbs that can only be on or off aren't used.
    pub dims: bool,
    pub color: bool,
    /// The warmest and coolest white, in kelvin.
    pub whites: Option<(u32, u32)>,
    /// Commands that bring back how it is now.
    pub back: Vec<Value>,
    /// The hub can't reach it.
    pub lost: bool,
    pub shows: Shows,
}

#[derive(Clone, Copy, Debug, Default, PartialEq)]
pub enum Shows {
    /// Too dark, or a light without colors.
    #[default]
    Unknown,
    /// An even amount of light.
    Color(Rgb),
    /// White, on a light that Glint only gives colors.
    White,
}

impl Bulb {
    pub fn part(&self) -> Part {
        let note = match (self.dims, self.color, self.whites) {
            (false, ..) => "no-dim",
            (_, true, _) => "",
            (_, _, Some(_)) => "warmth",
            _ => "brightness",
        };
        Part { id: self.id.clone(), name: self.name.clone(), leds: 1, note: note.into() }
    }
}

/// What a bulb should show.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Look {
    /// From 0 to 1, as bright as it seems to the eye. At 0 a bulb keeps its color: hubs always leave a little
    /// light on, and that shouldn't turn white.
    pub level: f32,
    /// The color at full brightness, for the eye. At least one part is 1.
    pub color: Rgb,
    pub kelvin: u32,
    pub fade: Duration,
}

impl Look {
    fn new(light: Rgb, bulb: &Bulb, fade: Duration) -> Self {
        let peak = light.iter().fold(0.0f32, |a, b| a.max(*b));
        let full = if peak > 0.001 { light.map(|v| v / peak) } else { [1.0; 3] };
        // A white bulb can still be darker for dark colors
        let dark = 0.55 + 0.45 * (0.2126 * full[0] + 0.7152 * full[1] + 0.0722 * full[2]);
        let level = if peak <= 0.001 { 0.0 } else if bulb.color { peak } else { peak * dark };
        let color = full.map(for_eyes);
        let cool = 0.5 - 0.5 * (color[0] - color[2]);
        let kelvin = bulb.whites.map_or(0, |(warm, cold)| warm + ((cold.saturating_sub(warm)) as f32 * cool) as u32);
        Self { level: for_eyes(level), color, kelvin, fade }
    }

    fn is_near(&self, other: &Self) -> bool {
        (self.level - other.level).abs() < 0.03 && (0..3).all(|i| (self.color[i] - other.color[i]).abs() < 0.04)
    }
}

/// From an even amount of light to an even step for the eye.
fn for_eyes(v: f32) -> f32 {
    v.clamp(0.0, 1.0).powf(1.0 / 2.2)
}

/// Hue from 0 to 360, and saturation from 0 to 1.
pub fn hue_saturation([r, g, b]: Rgb) -> (f32, f32) {
    let (max, min) = (r.max(g).max(b), r.min(g).min(b));
    let range = max - min;
    if range < 0.001 {
        return (0.0, 0.0);
    }
    let sixth = if max == r { (g - b) / range } else if max == g { 2.0 + (b - r) / range } else { 4.0 + (r - g) / range };
    ((sixth * 60.0).rem_euclid(360.0), range / max)
}

/// The other way around, with at least one part at 1.
pub fn from_hue(hue: f32, saturation: f32) -> Rgb {
    [0.0, 4.0, 2.0].map(|start| {
        let place = (hue / 60.0 + start).rem_euclid(6.0);
        1.0 - saturation * (1.0 - ((place - 3.0).abs() - 1.0).clamp(0.0, 1.0))
    })
}

/// From an even step for the eye to an even amount of light.
pub fn for_light(v: f32) -> f32 {
    v.clamp(0.0, 1.0).powf(2.2)
}

#[derive(Clone, Copy)]
pub struct Pace {
    /// Between two commands to the hub.
    pub gap: Duration,
    /// Between two changes of one bulb.
    pub each: Duration,
    pub fade: Duration,
}

pub trait Hub: Send {
    /// Every light that the hub knows.
    fn list(&self) -> Result<Vec<Bulb>, String>;
    /// How one light is now. This doesn't bother the bulb.
    fn look(&self, id: &str) -> Result<Bulb, String>;
    fn commands(&self, bulb: &Bulb, look: &Look) -> Vec<Value>;
    fn send(&self, id: &str, command: &Value) -> Result<(), String>;
    fn pace(&self) -> Pace;
}

#[derive(Default)]
struct Wanted {
    colors: Vec<Rgb>,
    stop: bool,
    problem: Option<String>,
}

type Shared = Arc<(Mutex<Wanted>, Condvar)>;

pub struct Bulbs {
    count: usize,
    shared: Shared,
    worker: JoinHandle<()>,
}

pub fn open(hub: impl Hub + 'static, wanted: Option<&[String]>, saved: &Saved) -> Result<Bulbs, String> {
    // Someone's whole home can be on one hub, so nothing changes until lights are chosen
    let wanted = wanted.unwrap_or_default();
    if wanted.is_empty() {
        return Err("Choose which lights to use.".into());
    }
    let known = hub.list()?;
    let ids: Vec<String> = known.into_iter().filter(|b| b.dims && wanted.contains(&b.id)).map(|b| b.id).collect();
    if ids.is_empty() {
        return Err("The chosen lights aren't there anymore.".into());
    }
    let shared = Shared::default();
    let (count, theirs, saved) = (ids.len(), Arc::clone(&shared), saved.clone());
    let worker = std::thread::spawn(move || run(&hub, &ids, &theirs, &saved));
    Ok(Bulbs { count, shared, worker })
}

/// Waits, or returns true as soon as it should stop.
fn wait(shared: &Shared, time: Duration) -> bool {
    let Ok(guard) = shared.0.lock() else { return true };
    shared.1.wait_timeout_while(guard, time, |w| !w.stop).map_or(true, |(w, _)| w.stop)
}

/// By the ID of each bulb.
type Before = HashMap<String, Vec<Value>>;

fn keep(saved: &Saved, before: &Before) {
    if before.is_empty() { saved.clear() } else { saved.set(before) }
}

/// Returns false when the hub didn't take it.
fn send_back(hub: &dyn Hub, id: &str, commands: &[Value], last: &mut Option<Instant>) -> bool {
    commands.iter().all(|command| {
        if let Some(last) = last {
            // Quitting can't take long, and this is still a pace that hubs can follow for a moment. It counts from the
            // last command, because a hub that needs a moment to answer already had its pause
            std::thread::sleep(hub.pace().gap.min(Duration::from_millis(100)).saturating_sub(last.elapsed()));
        }
        *last = Some(Instant::now());
        hub.send(id, command).or_else(|_| hub.send(id, command)).is_ok()
    })
}

/// After a crash.
pub fn give_back(hub: &dyn Hub, saved: &Saved) -> Result<(), String> {
    let mut before: Before = saved.get().unwrap_or_default();
    send_all_back(hub, &mut before, None, |bulb| match bulb.shows {
        Shows::Unknown => true,
        Shows::Color(color) => saved.is_glints(&[Some(color)]),
        Shows::White => false,
    })?;
    keep(saved, &before);
    Ok(())
}

/// Asks once how all bulbs are, because one question for each takes too long while Glint quits. Bulbs that are off
/// stay off. Keeps those that can't be reached now. One that's gone from the hub is forgotten. `last` is when
/// something was sent before this.
fn send_all_back(hub: &dyn Hub, before: &mut Before, mut last: Option<Instant>, is_glints: impl Fn(&Bulb) -> bool) -> Result<(), String> {
    if before.is_empty() {
        return Ok(());
    }
    let bulbs = hub.list()?;
    before.retain(|id, commands| {
        let Some(bulb) = bulbs.iter().find(|b| b.id == *id) else { return false };
        bulb.lost || bulb.on && is_glints(bulb) && !send_back(hub, id, commands, &mut last)
    });
    Ok(())
}

fn run(hub: &dyn Hub, ids: &[String], shared: &Shared, saved: &Saved) {
    let pace = hub.pace();
    let mut shown: HashMap<usize, (Instant, Option<Look>)> = HashMap::new();
    // After a crash or a lost hub, the bulbs can still show Glint's colors
    let mut before: Before = saved.get().unwrap_or_default();
    let mut failed = 0u32;
    let mut pause = Duration::ZERO;
    while !wait(shared, pause) {
        pause = Duration::from_millis(100);
        let colors = shared.0.lock().map(|w| w.colors.clone()).unwrap_or_default();
        // The one that has waited longest
        let due = (0..ids.len().min(colors.len()))
            .filter(|i| shown.get(i).is_none_or(|(at, _)| at.elapsed() >= pace.each))
            .min_by_key(|i| shown.get(i).map(|(at, _)| *at));
        let Some(i) = due else { continue };
        let changed = hub.look(&ids[i]).and_then(|bulb| {
            let last = shown.get(&i).and_then(|(_, look)| *look);
            shown.insert(i, (Instant::now(), last));
            if !bulb.on {
                shown.insert(i, (Instant::now(), None));
                return Ok(());
            }
            let look = Look::new(colors[i], &bulb, pace.fade);
            if last.is_some_and(|last| last.is_near(&look)) {
                return Ok(());
            }
            if !before.contains_key(&ids[i]) {
                before.insert(ids[i].clone(), bulb.back.clone());
                keep(saved, &before);
            }
            for command in hub.commands(&bulb, &look) {
                hub.send(&ids[i], &command)?;
                if wait(shared, pace.gap) {
                    break;
                }
            }
            shown.insert(i, (Instant::now(), Some(look)));
            Ok(())
        });
        failed = if changed.is_err() { failed + 1 } else { 0 };
        if failed > 0 {
            pause = Duration::from_secs(5 << (failed - 1).min(3));
        }
        if let Ok(mut wanted) = shared.0.lock() {
            wanted.problem = changed.err();
        }
    }
    // Without an answer they all stay saved, and are tried again later
    let _ = send_all_back(hub, &mut before, Some(Instant::now()), |_| true);
    keep(saved, &before);
}

impl Output for Bulbs {
    /// All bulbs are one strip, so the album colors spread over them.
    fn strips(&self) -> Vec<usize> {
        vec![self.count]
    }

    fn is_slow(&self) -> bool {
        true
    }

    fn gap(&self) -> Duration {
        Duration::from_millis(250)
    }

    fn show(&mut self, colors: &[Rgb]) -> Result<(), String> {
        if self.worker.is_finished() {
            return Err("The connection to the hub was lost.".into());
        }
        self.shared.0.lock().map_err(|e| e.to_string())?.colors = colors.to_vec();
        Ok(())
    }

    fn problem(&self) -> Option<String> {
        self.shared.0.lock().ok()?.problem.clone()
    }

    fn release(self: Box<Self>) -> Option<JoinHandle<()>> {
        if let Ok(mut wanted) = self.shared.0.lock() {
            wanted.stop = true;
        }
        self.shared.1.notify_all();
        Some(self.worker)
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    type Log = Arc<Mutex<Vec<(Instant, String, Value)>>>;

    /// Three bulbs. The second is off.
    struct Fake(Log);

    impl Hub for Fake {
        fn list(&self) -> Result<Vec<Bulb>, String> {
            ["a", "b", "c", "plug"].iter().map(|id| self.look(id)).collect()
        }
        fn look(&self, id: &str) -> Result<Bulb, String> {
            Ok(Bulb { id: id.into(), on: id != "b", dims: id != "plug", color: id == "a", back: vec![json!("back")], ..Default::default() })
        }
        fn commands(&self, _: &Bulb, look: &Look) -> Vec<Value> {
            vec![json!((look.level * 100.0).round())]
        }
        fn send(&self, id: &str, command: &Value) -> Result<(), String> {
            self.0.lock().unwrap().push((Instant::now(), id.into(), command.clone()));
            Ok(())
        }
        fn pace(&self) -> Pace {
            Pace { gap: Duration::from_millis(60), each: Duration::from_millis(200), fade: Duration::from_millis(100) }
        }
    }

    #[test]
    fn sends_little_leaves_dark_bulbs_alone_and_puts_the_rest_back() {
        let log = Log::default();
        let wanted: Vec<String> = ["a", "b", "c", "plug"].map(String::from).into();
        let mut bulbs = open(Fake(log.clone()), Some(&wanted), &Saved::default()).unwrap();
        assert_eq!(bulbs.strips(), [3]);
        let start = Instant::now();
        let mut n = 0;
        while start.elapsed() < Duration::from_millis(1000) {
            // Changes far more often than bulbs may
            n += 1;
            bulbs.show(&[[if n % 2 == 0 { 1.0 } else { 0.2 }; 3]; 3]).unwrap();
            std::thread::sleep(Duration::from_millis(7));
        }
        Box::new(bulbs).release().unwrap().join().unwrap();
        let log = log.lock().unwrap();
        assert!((3..=14).contains(&log.len()), "{}", log.len());
        assert!(log.iter().all(|(_, id, _)| id == "a" || id == "c"));
        for pair in log.windows(2) {
            assert!(pair[1].0 - pair[0].0 >= Duration::from_millis(55));
        }
        let mut back: Vec<_> = log[log.len() - 2..].iter().map(|(_, id, c)| (id.as_str(), c.clone())).collect();
        back.sort_by_key(|b| b.0);
        assert_eq!(back, [("a", json!("back")), ("c", json!("back"))]);
    }

    /// Bulbs that already are how they are, and what was sent to them.
    struct Known(Vec<Bulb>, Mutex<Vec<String>>);

    impl Hub for Known {
        fn list(&self) -> Result<Vec<Bulb>, String> {
            Ok(self.0.clone())
        }
        fn look(&self, _: &str) -> Result<Bulb, String> {
            unreachable!()
        }
        fn commands(&self, _: &Bulb, _: &Look) -> Vec<Value> {
            unreachable!()
        }
        fn send(&self, id: &str, command: &Value) -> Result<(), String> {
            self.1.lock().unwrap().push(format!("{id} {command}"));
            if id == "deaf" { Err("Busy.".into()) } else { Ok(()) }
        }
        fn pace(&self) -> Pace {
            Pace { gap: Duration::from_millis(1), each: Duration::ZERO, fade: Duration::ZERO }
        }
    }

    /// Twenty bulbs on a hub that needs a moment for everything.
    struct Slow(Arc<Mutex<Vec<String>>>);

    impl Hub for Slow {
        fn list(&self) -> Result<Vec<Bulb>, String> {
            std::thread::sleep(Duration::from_millis(100));
            Ok((0..20).map(|i| Bulb { id: i.to_string(), on: true, ..Default::default() }).collect())
        }
        fn look(&self, _: &str) -> Result<Bulb, String> {
            std::thread::sleep(Duration::from_millis(100));
            Ok(Bulb { on: true, ..Default::default() })
        }
        fn commands(&self, _: &Bulb, _: &Look) -> Vec<Value> {
            vec![]
        }
        fn send(&self, id: &str, _: &Value) -> Result<(), String> {
            std::thread::sleep(Duration::from_millis(50));
            self.0.lock().unwrap().push(id.into());
            Ok(())
        }
        fn pace(&self) -> Pace {
            Pace { gap: Duration::from_millis(500), each: Duration::ZERO, fade: Duration::ZERO }
        }
    }

    #[test]
    fn many_bulbs_go_back_before_quitting_gives_up() {
        let sent = Arc::<Mutex<Vec<String>>>::default();
        let saved = crate::lights::Kept::default().of(&Default::default());
        saved.set(&(0..20).map(|i| (i.to_string(), vec![json!(1)])).collect::<Before>());
        let ids: Vec<String> = (0..20).map(|i| i.to_string()).collect();
        let shared = Shared::default();
        shared.0.lock().unwrap().stop = true;
        let start = Instant::now();
        run(&Slow(sent.clone()), &ids, &shared, &saved);
        // engine::GOODBYE
        assert!(start.elapsed() < Duration::from_secs(4), "{:?}", start.elapsed());
        assert!(sent.lock().unwrap().len() == 20 && saved.is_empty());
    }

    #[test]
    fn after_a_crash_only_bulbs_that_still_show_glints_color_go_back() {
        let kept = crate::lights::Kept::default();
        kept.song([[1.0, 0.0, 0.0]; 3]);
        let saved = kept.of(&Default::default());
        let bulb = |id: &str, on: bool, shows: Shows| Bulb { id: id.into(), on, shows, ..Default::default() };
        let (red, blue) = (Shows::Color([1.0, 0.0, 0.0]), Shows::Color([0.0, 0.0, 1.0]));
        let lost = Bulb { lost: true, ..bulb("lost", false, Shows::Unknown) };
        let bulbs = vec![bulb("red", true, red), bulb("plain", true, Shows::Unknown), bulb("blue", true, blue), bulb("white", true, Shows::White), bulb("off", false, red), bulb("deaf", true, red), lost];
        let mut before: Before = bulbs.iter().map(|b| (b.id.clone(), vec![json!(1)])).collect();
        before.insert("gone".into(), vec![json!(1)]);
        saved.set(&before);
        let hub = Known(bulbs, Mutex::default());
        give_back(&hub, &saved).unwrap();
        let mut sent = hub.1.into_inner().unwrap();
        sent.sort();
        assert_eq!(sent, ["deaf 1", "deaf 1", "plain 1", "red 1"]);
        let mut left: Vec<_> = saved.get::<Before>().unwrap().into_keys().collect();
        left.sort();
        assert_eq!(left, ["deaf", "lost"]);
    }

    #[test]
    fn nothing_changes_until_lights_are_chosen() {
        assert!(open(Fake(Log::default()), None, &Saved::default()).is_err());
        assert!(open(Fake(Log::default()), Some(&["gone".into(), "plug".into()]), &Saved::default()).is_err());
    }

    #[test]
    fn white_bulbs_follow_warmth_and_brightness() {
        let bulb = Bulb { whites: Some((2200, 6500)), ..Default::default() };
        let look = |c| Look::new(c, &bulb, Duration::ZERO);
        assert!(look([1.0, 0.3, 0.0]).kelvin < 2300);
        assert!(look([0.0, 0.2, 1.0]).kelvin > 6400);
        assert!((4200..4500).contains(&look([0.5; 3]).kelvin));
        assert!(look([0.0, 0.0, 0.5]).level < look([0.5; 3]).level);
        assert_eq!((look([0.0; 3]).level, look([0.0005; 3]).level), (0.0, 0.0));
        assert_eq!(hue_saturation([0.0, 1.0, 0.0]), (120.0, 1.0));
        assert_eq!(hue_saturation([1.0, 0.0, 0.5]).0, 330.0);
        assert_eq!(hue_saturation([1.0; 3]), (0.0, 0.0));
        for color in [[1.0, 0.0, 0.0], [1.0, 0.5, 0.0], [0.25, 1.0, 0.5], [0.0, 0.3, 1.0], [1.0, 0.2, 0.9], [1.0; 3]] {
            let (hue, saturation) = hue_saturation(color);
            assert!((0..3).all(|i| (from_hue(hue, saturation)[i] - color[i]).abs() < 0.001), "{color:?}");
        }
    }
}
