//! Lights that follow the music. Off until someone turns it on. The page sends the album colors, the sound comes
//! straight from the audio thread, and `engine` does the rest, so it also works while the window is hidden.
mod bow;
mod bulbs;
mod dirigera;
mod engine;
mod find;
mod govee;
mod hass;
mod hue;
mod kept;
mod lifx;
mod limiter;
mod net;
mod openrgb;
mod show;
mod tension;
mod wled;

use crate::storage;
use engine::{Engine, Msg, SharedStatus};
use kept::{Kept, Saved};
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
pub use show::hear;
use show::Mode;
use std::path::PathBuf;
use std::sync::atomic::{AtomicU32, Ordering};
use std::sync::mpsc::{channel, Sender};
use std::sync::{Arc, Mutex, MutexGuard, PoisonError};
use std::thread::JoinHandle;
use std::time::{Duration, Instant};
use tauri::{AppHandle, Emitter, Manager, State};

/// Red, green and blue from 0 to 1. Twice the number is twice the light.
type Rgb = [f32; 3];

/// A connected device or hub.
trait Output: Send {
    /// How many colors each strip or zone takes.
    fn strips(&self) -> Vec<usize>;
    /// Only gets slow changes.
    fn is_slow(&self) -> bool {
        false
    }
    /// The shortest time between two changes.
    fn gap(&self) -> Duration;
    /// How often to repeat colors that don't change.
    fn keep_alive(&self) -> Option<Duration> {
        None
    }
    fn show(&mut self, colors: &[Rgb]) -> Result<(), String>;
    /// Something that went wrong, but may solve itself.
    fn problem(&self) -> Option<String> {
        None
    }
    /// Returns the lights to how they were. The thread is still busy with it.
    fn release(self: Box<Self>) -> Option<JoinHandle<()>>;
}

#[derive(Clone, Copy, Debug, Default, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum Kind {
    #[default]
    Openrgb,
    Hass,
    Wled,
    Hue,
    Dirigera,
    Lifx,
    Govee,
}

/// Commands that bring a light back to how it was before Glint.
type Undo = Vec<(u16, Vec<u8>)>;

/// One light, or one zone of a device.
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
struct Part {
    id: String,
    name: String,
    leds: usize,
    /// What it can't do. The page explains it.
    note: String,
}

struct Probed {
    name: String,
    parts: Vec<Part>,
}

#[derive(Clone, Copy, Debug, Default, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
enum Idle {
    /// The way they were before Glint.
    #[default]
    Normal,
    Dim,
    Dark,
}

#[derive(Clone, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
struct Device {
    id: String,
    kind: Kind,
    address: String,
    name: String,
    on: bool,
    brightness: f32,
    /// Its own style. None follows the one for all lights.
    mode: Option<Mode>,
    parts: Vec<Part>,
    /// The parts to use. None means all, or none yet for hubs.
    used: Option<Vec<String>>,
    /// A key or token. It stays in this file: never in a backup, the log or the page.
    secret: String,
    /// How to know the hub again.
    pin: String,
}

impl Device {
    /// Whether an open connection still fits.
    fn connects_like(&self, other: &Self) -> bool {
        (&self.address, &self.used, &self.secret, &self.pin) == (&other.address, &other.used, &other.secret, &other.pin)
    }

    fn pin(&self) -> Option<String> {
        // Without one, any hub would be trusted
        Some(self.pin.clone())
    }

    fn probe(&self) -> Result<Probed, String> {
        match self.kind {
            Kind::Openrgb => openrgb::probe(&self.address),
            Kind::Wled => wled::probe(&self.address),
            Kind::Lifx => lifx::probe(&self.address),
            Kind::Govee => govee::probe(&self.address),
            Kind::Hass => hass::probe(&self.address, &self.secret).map(|(found, _)| found),
            Kind::Hue => hue::probe(&hue::Hue::new(&self.address, &self.secret, self.pin(), hue::roots()?)?),
            Kind::Dirigera => dirigera::probe(&dirigera::Dirigera::new(&self.address, &self.secret, self.pin())?),
        }
    }
}

fn open(device: &Device, saved: &Saved) -> engine::Opened {
    let used = device.used.as_deref();
    Ok(match device.kind {
        Kind::Openrgb => Box::new(openrgb::open(&device.address, used, saved)?),
        Kind::Wled => Box::new(wled::open(&device.address)?),
        Kind::Lifx => Box::new(lifx::open(&device.address, saved)?),
        Kind::Govee => Box::new(govee::open(&device.address, saved)?),
        Kind::Hass => Box::new(bulbs::open(hass::Hass::connect(&device.address, &device.secret)?.0, used, saved)?),
        Kind::Hue => Box::new(bulbs::open(hue::Hue::new(&device.address, &device.secret, device.pin(), hue::roots()?)?, used, saved)?),
        Kind::Dirigera => Box::new(bulbs::open(dirigera::Dirigera::new(&device.address, &device.secret, device.pin())?, used, saved)?),
    })
}

/// After a crash: brings a light back if it still looks like Glint left it. One that is off or that someone changed is
/// left alone. When it can't be reached, it stays saved.
fn give_back(device: &Device, saved: &Saved) -> Result<(), String> {
    match device.kind {
        Kind::Openrgb => openrgb::give_back(&device.address, saved)?,
        // Goes back by itself
        Kind::Wled => saved.clear(),
        Kind::Lifx => lifx::give_back(&device.address, saved)?,
        Kind::Govee => govee::give_back(&device.address, saved)?,
        Kind::Hass => bulbs::give_back(&hass::Hass::connect(&device.address, &device.secret)?.0, saved)?,
        Kind::Hue => bulbs::give_back(&hue::Hue::new(&device.address, &device.secret, device.pin(), hue::roots()?)?, saved)?,
        Kind::Dirigera => bulbs::give_back(&dirigera::Dirigera::new(&device.address, &device.secret, device.pin())?, saved)?,
    }
    // While it still fades, its color isn't the one to remember when a song starts right now
    std::thread::sleep(Duration::from_millis(1500));
    Ok(())
}

#[derive(Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
struct Settings {
    enabled: bool,
    mode: Mode,
    idle: Idle,
    brightness: f32,
    devices: Vec<Device>,
}

impl Default for Settings {
    fn default() -> Self {
        Self { enabled: false, mode: Mode::Calm, idle: Idle::Normal, brightness: 0.7, devices: vec![] }
    }
}

/// What the page may change.
#[derive(Deserialize)]
pub struct Changes {
    enabled: bool,
    mode: Mode,
    idle: Idle,
    brightness: f32,
    devices: Vec<DeviceChanges>,
}

#[derive(Deserialize)]
struct DeviceChanges {
    id: String,
    on: bool,
    brightness: f32,
    #[serde(default)]
    mode: Option<Mode>,
    used: Option<Vec<String>>,
}

#[derive(Default)]
struct LightsFile {
    settings: Settings,
    /// Until the file could be read, nothing is saved over it.
    loaded: bool,
}

pub struct Lights {
    path: PathBuf,
    saved: Mutex<LightsFile>,
    engine: Sender<Msg>,
    status: SharedStatus,
    /// Goes up when someone cancels or starts another pairing.
    adding: AtomicU32,
}

pub type SharedLights = Arc<Lights>;

const PAIRING_LASTS: Duration = Duration::from_secs(60);
const NOT_PRESSED: &str = "Nobody pressed the button. Try again.";
const CANCELED: &str = "canceled";
const REMOVED: &str = "This device was removed.";

impl Lights {
    fn new(path: PathBuf, preview: impl Fn(Vec<[u8; 3]>) + Send + 'static) -> Self {
        let (engine, inbox) = channel();
        let status = SharedStatus::default();
        let kept = Kept::load(path.with_file_name("lights-before.json"));
        let runner = Engine::new(Settings::default(), open, Arc::clone(&status), engine.clone(), preview).remember(kept);
        std::thread::spawn(move || runner.run(inbox));
        let lights = Self { path, saved: Mutex::default(), engine, status, adding: AtomicU32::new(0) };
        drop(lights.lock());
        lights
    }

    /// Reads the file the first time. When another program has it locked, the next call tries again.
    fn lock(&self) -> MutexGuard<'_, LightsFile> {
        let mut saved = self.saved.lock().unwrap_or_else(PoisonError::into_inner);
        if !saved.loaded {
            match storage::read_json::<Settings>(&self.path) {
                Ok(settings) => {
                    let _ = self.engine.send(Msg::Settings(Box::new(settings.clone())));
                    *saved = LightsFile { settings, loaded: true };
                }
                Err(e) => crate::problems::warn("Lights", e),
            }
        }
        saved
    }

    fn change(&self, change: impl FnOnce(&mut Settings)) -> Result<Value, String> {
        {
            let mut saved = self.lock();
            if !saved.loaded {
                return Err("Glint couldn't read its saved lights, so it didn't change them. Another program may be using the file. Try again in a moment.".into());
            }
            let mut new = saved.settings.clone();
            change(&mut new);
            self.save(&new)?;
            saved.settings = new.clone();
            let _ = self.engine.send(Msg::Settings(Box::new(new)));
        }
        Ok(self.view())
    }

    fn save(&self, settings: &Settings) -> Result<(), String> {
        #[cfg(unix)]
        {
            // It has keys in it, so other people on this computer can't read it, not even for a moment
            use std::os::unix::fs::{OpenOptionsExt, PermissionsExt};
            let temp = self.path.with_extension("json.tmp");
            if let Some(dir) = temp.parent() {
                let _ = std::fs::create_dir_all(dir);
            }
            let _ = std::fs::OpenOptions::new().create(true).append(true).mode(0o600).open(&temp);
            let _ = std::fs::set_permissions(&temp, std::fs::Permissions::from_mode(0o600));
        }
        storage::write_json(&self.path, settings)
    }

    /// Everything the page needs, without keys.
    fn view(&self) -> Value {
        let settings = self.lock().settings.clone();
        let status = self.status.lock().map(|s| s.clone()).unwrap_or_default();
        let devices: Vec<Value> = settings
            .devices
            .iter()
            .map(|d| {
                json!({
                    "id": d.id, "kind": d.kind, "address": d.address, "name": d.name, "on": d.on, "brightness": d.brightness, "mode": d.mode,
                    "parts": d.parts, "used": d.used, "status": status.get(&d.id).cloned().unwrap_or_default(),
                })
            })
            .collect();
        json!({
            "enabled": settings.enabled, "mode": settings.mode, "idle": settings.idle, "brightness": settings.brightness,
            "devices": devices, "hears": show::sound_now().is_heard(Instant::now()),
        })
    }

    /// Waits for someone to press the button on the hub.
    fn pair<T>(&self, turn: u32, mut check: impl FnMut() -> Result<Option<T>, String>) -> Result<T, String> {
        let start = Instant::now();
        while start.elapsed() < PAIRING_LASTS {
            if self.adding.load(Ordering::Relaxed) != turn {
                return Err(CANCELED.into());
            }
            if let Some(paired) = check()? {
                return Ok(paired);
            }
            std::thread::sleep(Duration::from_millis(1500));
        }
        Err(NOT_PRESSED.into())
    }

    /// `again` is the device to connect once more, maybe at another address. It keeps its chosen lights and settings.
    fn add(&self, kind: Kind, address: String, secret: String, again: Option<String>) -> Result<Value, String> {
        let turn = self.adding.fetch_add(1, Ordering::Relaxed) + 1;
        let old = match &again {
            Some(id) => Some(self.lock().settings.devices.iter().find(|d| d.id == *id && d.kind == kind).cloned().ok_or(REMOVED)?),
            None => None,
        };
        let mut device = Device { kind, address: address.trim().into(), on: true, brightness: 1.0, ..Default::default() };
        // A hub that only moved still knows Glint, and shows with its certificate that it's the same one
        let moved = match (kind, &old) {
            (Kind::Hue | Kind::Dirigera, Some(old)) => Device { address: device.address.clone(), ..old.clone() }.probe().ok().map(|found| (found, old)),
            _ => None,
        };
        let found = match kind {
            _ if moved.is_some() => {
                let (found, old) = moved.ok_or(REMOVED)?;
                (device.secret, device.pin) = (old.secret.clone(), old.pin.clone());
                found
            }
            Kind::Openrgb | Kind::Wled | Kind::Lifx | Kind::Govee => device.probe()?,
            Kind::Hass => {
                device.secret = secret.trim().into();
                let (found, address) = hass::probe(&device.address, &device.secret)?;
                device.address = address;
                found
            }
            Kind::Hue => {
                let bridge = hue::Hue::new(&device.address, "", None, hue::roots()?)?;
                (device.secret, device.pin) = self.pair(turn, || bridge.pair())?;
                device.probe()?
            }
            Kind::Dirigera => {
                let pairing = dirigera::Pairing::start(&device.address)?;
                (device.secret, device.pin) = self.pair(turn, || pairing.check())?;
                device.probe()?
            }
        };
        if self.adding.load(Ordering::Relaxed) != turn {
            return Err(CANCELED.into());
        }
        (device.name, device.parts) = (found.name, found.parts);
        let id = again.unwrap_or_default();
        if !id.is_empty() && self.lock().settings.devices.iter().any(|d| d.kind == kind && d.address == device.address && d.id != id) {
            return Err("These lights are already in your list.".into());
        }
        self.change(|settings| match settings.devices.iter_mut().find(|d| if id.is_empty() { d.kind == kind && d.address == device.address } else { d.id == id }) {
            // Paired again, with a new token, or at a new address
            Some(old) => (old.address, old.secret, old.pin, old.name, old.parts) = (device.address, device.secret, device.pin, device.name, device.parts),
            // Removed in the meantime
            None if !id.is_empty() => {}
            None => {
                let last = settings.devices.iter().filter_map(|d| d.id.parse::<u32>().ok()).max().unwrap_or(0);
                device.id = (last + 1).to_string();
                // Nobody adds their first lights to leave them off
                settings.enabled |= settings.devices.is_empty();
                settings.devices.push(device);
            }
        })
    }

    fn refresh(&self, id: &str) -> Result<Value, String> {
        let device = self.lock().settings.devices.iter().find(|d| d.id == id).cloned().ok_or(REMOVED)?;
        let found = device.probe()?;
        self.change(|settings| {
            if let Some(device) = settings.devices.iter_mut().find(|d| d.id == id) {
                device.parts = found.parts;
            }
        })
    }

    fn apply(&self, changes: Changes) -> Result<Value, String> {
        let level = |v: f32| if v.is_finite() { v.clamp(0.05, 1.0) } else { 0.5 };
        self.change(|settings| {
            (settings.enabled, settings.mode, settings.idle) = (changes.enabled, changes.mode, changes.idle);
            settings.brightness = level(changes.brightness);
            for change in changes.devices {
                if let Some(device) = settings.devices.iter_mut().find(|d| d.id == change.id) {
                    (device.on, device.brightness, device.mode, device.used) = (change.on, level(change.brightness), change.mode, change.used);
                }
            }
        })
    }

    /// Turns all lights on or off, or only says whether they are. Nothing while there are none.
    pub fn switch(&self, on: Option<bool>) -> Result<Option<bool>, String> {
        let Settings { enabled, devices, .. } = self.lock().settings.clone();
        if devices.is_empty() {
            return Ok(None);
        }
        let wanted = on.unwrap_or(enabled);
        if wanted != enabled {
            self.change(|settings| settings.enabled = wanted)?;
        }
        Ok(Some(wanted))
    }

    /// Returns the lights to normal before Glint closes.
    fn quit(&self) {
        let (done, wait) = channel();
        if self.engine.send(Msg::Quit(done)).is_ok() {
            let _ = wait.recv_timeout(Duration::from_secs(5));
        }
    }
}

pub fn start(app: &AppHandle) -> tauri::Result<()> {
    let path = crate::devtools::data_dir(app)?.join("lights.json");
    let target = app.clone();
    app.manage(Arc::new(Lights::new(path, move |colors| {
        let _ = target.emit_to("main", "lights-preview", colors);
    })));
    Ok(())
}

pub fn quit(app: &AppHandle) {
    if let Some(lights) = app.try_state::<SharedLights>() {
        lights.quit();
    }
}

async fn in_background<T: Send + 'static>(work: impl FnOnce() -> Result<T, String> + Send + 'static) -> Result<T, String> {
    tauri::async_runtime::spawn_blocking(work).await.map_err(|e| e.to_string())?
}

// Waits while a change is being saved
#[tauri::command(async)]
pub fn get_lights(state: State<'_, SharedLights>) -> Value {
    state.view()
}

#[tauri::command]
pub async fn save_lights(state: State<'_, SharedLights>, changes: Changes) -> Result<Value, String> {
    let lights = Arc::clone(&state);
    in_background(move || lights.apply(changes)).await
}

/// For hubs with a button, this waits up to a minute for someone to press it.
#[tauri::command]
pub async fn add_light(state: State<'_, SharedLights>, kind: Kind, address: String, token: Option<String>, again: Option<String>) -> Result<Value, String> {
    let lights = Arc::clone(&state);
    in_background(move || lights.add(kind, address, token.unwrap_or_default(), again)).await
}

#[tauri::command]
pub fn cancel_add_light(state: State<'_, SharedLights>) {
    state.adding.fetch_add(1, Ordering::Relaxed);
}

#[tauri::command]
pub async fn remove_light(state: State<'_, SharedLights>, id: String) -> Result<Value, String> {
    let lights = Arc::clone(&state);
    in_background(move || lights.change(|s| s.devices.retain(|d| d.id != id))).await
}

#[tauri::command]
pub async fn refresh_light(state: State<'_, SharedLights>, id: String) -> Result<Value, String> {
    let lights = Arc::clone(&state);
    in_background(move || lights.refresh(&id)).await
}

#[tauri::command]
pub async fn find_lights() -> Result<Vec<find::Found>, String> {
    in_background(find::find).await
}

#[tauri::command]
pub fn test_light(state: State<'_, SharedLights>, id: String) {
    let _ = state.engine.send(Msg::Test(id));
}

#[tauri::command]
pub fn preview_lights(state: State<'_, SharedLights>, on: bool) {
    let _ = state.engine.send(Msg::Preview(on));
}

/// The colors of the cover as `#rrggbb`, or null without a cover.
#[tauri::command]
pub fn set_lights_song(state: State<'_, SharedLights>, colors: Option<[String; 3]>, playing: bool, reduced_motion: bool) {
    let colors = colors.and_then(|c| {
        let [a, b, c] = c.map(|hex| from_hex(&hex));
        Some([a?, b?, c?])
    });
    let _ = state.engine.send(Msg::Song { colors, playing, gentle: reduced_motion });
}

/// Lets the lights get brighter for so long, for the alarm. Null puts them back to normal.
#[tauri::command]
pub fn set_lights_rise(state: State<'_, SharedLights>, ms: Option<u64>) {
    let _ = state.engine.send(Msg::Rise(ms.map(std::time::Duration::from_millis)));
}

/// Lets gold pass once along the lights, for a milestone. False ends it early, at the next song.
#[tauri::command]
pub fn set_lights_bow(state: State<'_, SharedLights>, on: bool) {
    let _ = state.engine.send(Msg::Bow(on));
}

/// The needle left the last song of the evening: the lights go down with it like a candle.
#[tauri::command]
pub fn set_lights_sink(state: State<'_, SharedLights>) {
    let _ = state.engine.send(Msg::Sink);
}

/// Someone holds a build-up, and it takes `ms` to the top. Then the drop comes, or it was let go before.
#[tauri::command]
pub fn set_lights_build(state: State<'_, SharedLights>, phase: tension::Phase, ms: u64) {
    let _ = state.engine.send(Msg::Build(phase, std::time::Duration::from_millis(ms)));
}

/// How fast someone turns the record by hand, with 1 for its own speed. Null when they let go.
#[tauri::command]
pub fn set_lights_hand(state: State<'_, SharedLights>, speed: Option<f32>) {
    let _ = state.engine.send(Msg::Hand(speed.filter(|s| s.is_finite())));
}

fn from_hex(hex: &str) -> Option<Rgb> {
    let number = u32::from_str_radix(hex.strip_prefix('#').filter(|h| h.len() == 6)?, 16).ok()?;
    Some([16, 8, 0].map(|shift| {
        let v = (number >> shift & 255) as f32 / 255.0;
        if v <= 0.04045 { v / 12.92 } else { ((v + 0.055) / 1.055).powf(2.4) }
    }))
}

#[cfg(test)]
mod tests {
    use super::*;

    fn temp(name: &str) -> PathBuf {
        let dir = std::env::temp_dir().join(format!("glint-lights-{name}-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&dir);
        dir.join("lights.json")
    }

    fn save(lights: &Lights, enabled: bool, id: &str, used: Option<Vec<String>>) -> Value {
        let device = DeviceChanges { id: id.into(), on: true, brightness: 1.0, mode: Some(Mode::Spectrum), used };
        lights.apply(Changes { enabled, mode: Mode::Calm, idle: Idle::Normal, brightness: 9.0, devices: vec![device] }).unwrap()
    }

    #[test]
    fn keeps_the_token_in_its_file_only() {
        let (address, seen) = hass::tests::server();
        let path = temp("token");
        let lights = Lights::new(path.clone(), |_| {});
        assert_eq!(lights.view()["enabled"], false);
        assert!(lights.add(Kind::Hass, address.clone(), "bad".into(), None).is_err());
        assert!(!path.exists());
        let view = lights.add(Kind::Hass, address.clone(), "good".into(), None).unwrap();
        assert_eq!(view["devices"][0]["address"], format!("http://{address}"));
        assert_eq!(view["enabled"], true);
        assert!(!view.to_string().contains("good"));
        assert!(std::fs::read_to_string(&path).unwrap().contains("good"));
        #[cfg(unix)]
        {
            use std::os::unix::fs::PermissionsExt;
            assert_eq!(std::fs::metadata(&path).unwrap().permissions().mode() & 0o777, 0o600);
        }
        // Adding it again doesn't make a second one, or turn on what someone turned off
        save(&lights, false, "1", None);
        let again = lights.add(Kind::Hass, address, "good".into(), None).unwrap();
        assert_eq!((again["devices"].as_array().unwrap().len(), &again["enabled"]), (1, &json!(false)));
        assert_eq!((&view["devices"][0]["mode"], &again["devices"][0]["mode"]), (&json!(null), &json!("spectrum")));

        // From a playing song to a chosen bulb, and back to how it was
        let _ = lights.engine.send(Msg::Song { colors: None, playing: true, gentle: false });
        assert_eq!(save(&lights, true, "1", Some(vec!["light.sofa".into(), "light.hall".into()]))["brightness"], 1.0);
        std::thread::sleep(Duration::from_millis(1800));
        lights.quit();
        let sent: Vec<Value> = seen.try_iter().filter(|r| r.method == "POST").map(|r| serde_json::from_str(&r.body).unwrap()).collect();
        // The hall is off, and the sofa changes every five seconds at most
        assert_eq!(sent.len(), 2, "{sent:?}");
        assert!(sent.iter().all(|c| c["entity_id"] == "light.sofa"));
        assert!(sent[0]["rgb_color"].is_array());
        assert_eq!(sent[1]["color_temp_kelvin"], 2700);
        std::fs::remove_dir_all(path.parent().unwrap()).unwrap();
    }

    /// Waits up to six seconds.
    fn soon(what: &str, check: impl Fn() -> bool) {
        let start = Instant::now();
        while !check() {
            assert!(start.elapsed() < Duration::from_secs(6), "{what}");
            std::thread::sleep(Duration::from_millis(20));
        }
    }

    #[test]
    fn gives_lights_back_after_a_crash() {
        // Home Assistant with one lamp that remembers what it's told. It answers with an error while it's away
        let warm = json!({ "supported_color_modes": ["color_temp", "rgb"], "color_mode": "color_temp", "brightness": 90, "color_temp_kelvin": 2700 });
        let lamp = Arc::new(Mutex::new(("on", warm.clone())));
        let (away, sent) = (Arc::new(AtomicU32::new(0)), Arc::new(AtomicU32::new(0)));
        let (theirs, gone, count) = (Arc::clone(&lamp), Arc::clone(&away), Arc::clone(&sent));
        let (address, _seen) = net::tests::http(move |request| {
            let mut lamp = theirs.lock().unwrap();
            if gone.load(Ordering::Relaxed) == 1 {
                return (500, "{}".into());
            }
            if request.method == "POST" {
                count.fetch_add(1, Ordering::Relaxed);
                let command: Value = serde_json::from_str(&request.body).unwrap();
                let mode = if command["rgb_color"].is_array() { "rgb" } else { "color_temp" };
                lamp.1["color_mode"] = mode.into();
                for key in ["rgb_color", "color_temp_kelvin", "brightness"] {
                    lamp.1[key] = command[key].clone();
                }
            }
            let state = json!({ "entity_id": "light.sofa", "state": lamp.0, "attributes": lamp.1 });
            (200, match request.path.as_str() { "/api/" => r#"{"message":"API running."}"#.into(), "/api/states" => json!([state]).to_string(), _ => state.to_string() })
        });
        let color_mode = || lamp.lock().unwrap().1["color_mode"].clone();
        let is_warm = || lamp.lock().unwrap().1["color_temp_kelvin"] == 2700;
        let play = |lights: &Lights, playing: bool| {
            for color in [[0.0, 1.0, 0.0], [1.0, 0.0, 0.0]] {
                let _ = lights.engine.send(Msg::Song { colors: Some([color; 3]), playing, gentle: false });
            }
        };

        let first = temp("before-crash");
        let before = |path: &PathBuf| path.with_file_name("lights-before.json");
        let lights = Lights::new(first.clone(), |_| {});
        lights.add(Kind::Hass, address.clone(), "secret-token".into(), None).unwrap();
        play(&lights, true);
        assert!(!before(&first).exists());
        save(&lights, true, "1", Some(vec!["light.sofa".into()]));
        soon("plays", || color_mode() == "rgb");
        let saved = std::fs::read_to_string(before(&first)).unwrap();
        assert!(saved.contains("2700") && !saved.contains("secret-token"));
        // A copy from the middle of the song is what a crash leaves behind
        let (settings, mut glints) = (std::fs::read(&first).unwrap(), lamp.lock().unwrap().1.clone());
        // Its first color is still dark and on its way to the song's color
        (glints["brightness"], glints["rgb_color"]) = (120.into(), json!([255, 0, 0]));
        let crash = |name: &str, on: &'static str, shows: &Value, saved: &str| {
            let path = temp(name);
            std::fs::create_dir_all(path.parent().unwrap()).unwrap();
            std::fs::write(&path, &settings).unwrap();
            std::fs::write(before(&path), saved).unwrap();
            *lamp.lock().unwrap() = (on, shows.clone());
            sent.store(0, Ordering::Relaxed);
            path
        };
        lights.quit();
        assert!(is_warm() && !before(&first).exists());

        // Nothing plays after the restart
        let path = crash("restart", "on", &glints, &saved);
        let lights = Lights::new(path.clone(), |_| {});
        soon("gives back", || is_warm() && !before(&path).exists());
        lights.quit();
        assert_eq!(sent.load(Ordering::Relaxed), 1);

        // Home Assistant starts later than Glint
        let path = crash("later", "on", &glints, &saved);
        away.store(1, Ordering::Relaxed);
        let lights = Lights::new(path.clone(), |_| {});
        std::thread::sleep(Duration::from_millis(700));
        assert!(before(&path).exists());
        away.store(0, Ordering::Relaxed);
        soon("gives back later", || is_warm() && !before(&path).exists());
        lights.quit();

        // A song starts first. The lamp still returns to how it was before the crash
        let path = crash("song", "on", &glints, &saved);
        away.store(1, Ordering::Relaxed);
        let lights = Lights::new(path.clone(), |_| {});
        play(&lights, true);
        std::thread::sleep(Duration::from_millis(300));
        away.store(0, Ordering::Relaxed);
        soon("plays again", || lights.view()["devices"][0]["status"]["state"] == "on" && sent.load(Ordering::Relaxed) > 0);
        assert!(!is_warm() && before(&path).exists());
        lights.quit();
        assert!(is_warm() && !before(&path).exists());

        // Left alone: turned off, changed by someone, changed to white, damaged, and removed from Glint
        let mut blue = glints.clone();
        blue["rgb_color"] = json!([0, 0, 255]);
        for (name, on, shows, saved) in [("off", "off", &glints, &*saved), ("blue", "on", &blue, &saved), ("white", "on", &warm, &saved), ("damaged", "on", &glints, "{\"1\":"), ("removed", "on", &glints, &saved.replace("{\"1\"", "{\"9\""))] {
            let path = crash(name, on, shows, saved);
            let lights = Lights::new(path.clone(), |_| {});
            soon(name, || !before(&path).exists());
            std::thread::sleep(Duration::from_millis(200));
            lights.quit();
            assert_eq!(sent.load(Ordering::Relaxed), 0, "{name}");
            assert_eq!(lamp.lock().unwrap().1, *shows, "{name}");
            let _ = std::fs::remove_dir_all(path.parent().unwrap());
        }
        for name in ["before-crash", "restart", "later", "song"] {
            let _ = std::fs::remove_dir_all(temp(name).parent().unwrap());
        }
    }

    #[test]
    fn never_saves_over_a_file_it_could_not_read() {
        let path = temp("unreadable");
        // A folder in its place can't be read as a file, like one that's locked by another program
        std::fs::create_dir_all(&path).unwrap();
        let lights = Lights::new(path.clone(), |_| {});
        assert_eq!(lights.view()["devices"].as_array().unwrap().len(), 0);
        assert!(lights.change(|s| s.enabled = true).is_err());
        assert!(path.is_dir());

        // Once it can be read, everything is back
        std::fs::remove_dir(&path).unwrap();
        let device = Device { kind: Kind::Hue, id: "7".into(), address: "127.0.0.1:9".into(), secret: "key".into(), ..Default::default() };
        storage::write_json(&path, &Settings { devices: vec![device], ..Default::default() }).unwrap();
        assert_eq!(lights.view()["devices"][0]["id"], "7");
        lights.change(|s| s.brightness = 0.5).unwrap();
        assert!(std::fs::read_to_string(&path).unwrap().contains("key"));
        lights.quit();
        std::fs::remove_dir_all(path.parent().unwrap()).unwrap();
    }

    #[test]
    fn plays_on_openrgb_and_returns_it_to_normal() {
        let (address, seen, _change) = openrgb::tests::server(5, 2);
        let path = temp("openrgb");
        let lights = Lights::new(path.clone(), |_| {});
        let view = lights.add(Kind::Openrgb, address, String::new(), None).unwrap();
        assert_eq!(view["devices"][0]["parts"][4]["note"], "no-size");
        assert!(openrgb::tests::changes(&seen).is_empty());
        let _ = lights.engine.send(Msg::Song { colors: None, playing: true, gentle: false });
        save(&lights, true, "1", None);
        std::thread::sleep(Duration::from_millis(800));
        assert_eq!(lights.view()["devices"][0]["status"]["state"], "on");
        lights.quit();
        let sent = openrgb::tests::changes(&seen);
        assert!(sent.len() > 10);
        // Only modes and colors, never saving or resizing
        assert!(sent.iter().all(|p| p.1 == 1050 || p.1 == 1101));
        let last = |device: u32| sent.iter().rfind(|p| p.0 == device).unwrap();
        assert_eq!(last(0).2[6..10], 0x030201u32.to_le_bytes());
        assert_eq!(last(2).1, 1101);
        std::fs::remove_dir_all(path.parent().unwrap()).unwrap();
    }

    #[test]
    fn a_new_token_or_address_keeps_what_was_chosen() {
        let hub = |token: &'static str| {
            net::tests::http(move |request| {
                if !request.head.contains(&format!("Bearer {token}\n")) {
                    return (401, "{}".into());
                }
                let state = json!({ "entity_id": "light.sofa", "state": "on", "attributes": { "supported_color_modes": ["rgb"], "color_mode": "rgb" } });
                (200, if request.path == "/api/" { r#"{"message":"API running."}"#.into() } else { json!([state]).to_string() })
            }).0
        };
        let (first, second) = (hub("one"), hub("two"));
        let path = temp("again");
        let lights = Lights::new(path.clone(), |_| {});
        let add = |address: &str, token: &str, again: Option<&str>| lights.add(Kind::Hass, address.into(), token.into(), again.map(String::from));
        add(&first, "one", None).unwrap();
        lights.change(|s| (s.devices[0].used, s.devices[0].brightness, s.devices[0].on) = (Some(vec!["light.sofa".into()]), 0.4, false)).unwrap();

        // Nothing changes until it works
        assert!(add(&second, "wrong", Some("1")).is_err());
        assert_eq!(lights.view()["devices"][0]["address"], format!("http://{first}"));
        let view = add(&second, "two", Some("1")).unwrap();
        let device = &view["devices"][0];
        assert_eq!((view["devices"].as_array().unwrap().len(), &device["address"], &device["used"]), (1, &json!(format!("http://{second}")), &json!(["light.sofa"])));
        assert_eq!((&device["id"], &device["on"]), (&json!("1"), &json!(false)));
        assert_eq!(lights.lock().settings.devices[0].secret, "two");

        // Not over another one, and not one that's gone or of another kind
        add(&first, "one", None).unwrap();
        assert!(add(&second, "two", Some("2")).is_err());
        assert!(add(&second, "two", Some("9")).is_err());
        assert!(lights.add(Kind::Wled, second.clone(), String::new(), Some("1".into())).is_err());
        assert_eq!(lights.view()["devices"].as_array().unwrap().len(), 2);
        lights.quit();
        std::fs::remove_dir_all(path.parent().unwrap()).unwrap();
    }

    #[test]
    fn stops_waiting_for_a_button_when_canceled() {
        let lights = Lights::new(temp("cancel"), |_| {});
        lights.adding.store(4, Ordering::Relaxed);
        assert_eq!(lights.pair(3, || Ok(Some(1))), Err(CANCELED.into()));
        assert_eq!(lights.pair(4, || Ok(Some(1))), Ok(1));
        assert_eq!(lights.pair::<()>(4, || Err("no".into())), Err("no".into()));
    }

    #[test]
    fn reads_colors() {
        assert_eq!(from_hex("#ff0000"), Some([1.0, 0.0, 0.0]));
        assert!((from_hex("#808080").unwrap()[0] - 0.216).abs() < 0.001);
        for bad in ["ff0000", "#fff", "#gggggg", "#é1234"] {
            assert_eq!(from_hex(bad), None);
        }
    }
}
