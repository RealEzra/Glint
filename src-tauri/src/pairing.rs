//! Which phones, tablets and other computers may use the local server. Each one is let in once with a code
//! that this computer shows, and then keeps a long secret of its own. Only a hash of that secret is saved here.

use crate::storage;
use base64::{engine::general_purpose::URL_SAFE_NO_PAD, Engine};
use ring::{digest, rand};
use serde::{Deserialize, Serialize};
use std::net::IpAddr;
use std::path::PathBuf;
use std::sync::{Arc, Mutex, MutexGuard, PoisonError};
use std::time::{Duration, Instant};
use subtle::ConstantTimeEq;
use tauri::State;

/// A new code is shown a minute before the old one stops working, so what's on screen always works.
const SHOWN_FOR: Duration = Duration::from_secs(4 * 60);
const CODE_LASTS: Duration = Duration::from_secs(5 * 60);
/// These can't be guessed, and need time to get to another computer.
const LINK_LASTS: Duration = Duration::from_secs(10 * 60);
/// Wrong tries at one typed code, by one device and by all of them. Scanning still works after that.
const TRIES_EACH: usize = 5;
const TRIES_ALL: usize = 20;
/// Saving "last used" more often isn't worth a disk write.
const SAVE_USE_AFTER: u64 = 60 * 60 * 1000;

/// What a device can do besides playing music. Off until someone turns it on for this one device.
#[derive(Clone, Copy, Debug, Default, PartialEq, Serialize, Deserialize)]
#[serde(default)]
pub struct May {
    /// Approve song requests, or turn them down.
    pub requests: bool,
    /// Turn the lights on or off.
    pub lights: bool,
    /// Play with the effects and the pads.
    pub effects: bool,
}

#[derive(Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct Device {
    id: String,
    name: String,
    token_hash: String,
    added_at: u64,
    last_used: u64,
    /// Not in files from before there were any.
    #[serde(default)]
    may: May,
}

#[derive(Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
struct PairingFile {
    allow_all: bool,
    devices: Vec<Device>,
}

/// One chance to pair, by link or by typing the code. Using either one ends both.
struct Offer {
    link: String,
    code: Option<String>,
    made: Instant,
    lasts: Duration,
    /// Who typed a wrong code while this one was valid.
    wrong: Vec<IpAddr>,
}

#[derive(Default)]
struct Inner {
    file: PairingFile,
    loaded: bool,
    use_saved_at: u64,
    offers: Vec<Offer>,
}

pub struct Pairing {
    path: PathBuf,
    inner: Mutex<Inner>,
}

pub type SharedPairing = Arc<Pairing>;

/// What a device sends to pair.
#[derive(Default, Deserialize)]
#[serde(default)]
pub struct PairRequest {
    link: String,
    code: String,
    /// iPads say they are Macs, but only iPads have a touch screen.
    touch: bool,
}

#[derive(Debug, PartialEq)]
pub enum Refused {
    /// Wrong, used or expired.
    Wrong,
    TooManyTries,
    NotSaved,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DeviceInfo {
    id: String,
    name: String,
    added_at: u64,
    last_used: u64,
    may: May,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PairingInfo {
    allow_all: bool,
    devices: Vec<DeviceInfo>,
    link: String,
    /// Empty after too many wrong tries, until the next code.
    code: Option<String>,
}

fn random<const N: usize>() -> Result<[u8; N], String> {
    rand::generate::<[u8; N]>(&rand::SystemRandom::new())
        .map(|bytes| bytes.expose())
        .map_err(|_| "This computer couldn't make a safe code.".into())
}

pub fn secret() -> Result<String, String> {
    Ok(URL_SAFE_NO_PAD.encode(random::<32>()?))
}

/// Still can't be guessed, and makes a QR code that's easy to scan from the other side of a room.
pub fn short_secret() -> Result<String, String> {
    Ok(URL_SAFE_NO_PAD.encode(random::<16>()?))
}

/// Six digits, each code as likely as any other.
fn typed_code() -> Result<String, String> {
    loop {
        let n = u32::from_le_bytes(random()?);
        if n < 4_294_000_000 {
            return Ok(format!("{:06}", n % 1_000_000));
        }
    }
}

fn hash(token: &str) -> String {
    URL_SAFE_NO_PAD.encode(digest::digest(&digest::SHA256, token.as_bytes()))
}

pub fn same(a: &str, b: &str) -> bool {
    a.as_bytes().ct_eq(b.as_bytes()).into()
}

fn now_ms() -> u64 {
    std::time::UNIX_EPOCH.elapsed().map_or(0, |d| d.as_millis() as u64)
}

/// Only names from this list, since devices can send any text.
fn device_name(agent: &str, touch: bool) -> String {
    let find = |names: &[(&str, &'static str)]| names.iter().find(|(part, _)| agent.contains(part)).map(|(_, name)| *name);
    let device = match find(&[
        // TVs also say Android or Linux. The same ones as isTvBrowser in tv.ts.
        ("; AFT", "Fire TV"),
        ("Tizen", "Samsung TV"),
        ("Web0S", "LG TV"),
        ("WebOS.TV", "LG TV"),
        ("NetCast", "LG TV"),
        ("BRAVIA", "Sony TV"),
        ("CrKey", "Chromecast"),
        ("GoogleTV", "Google TV"),
        ("Google TV", "Google TV"),
        ("Android TV", "Android TV"),
        ("SmartTV", "TV"),
        ("SMART-TV", "TV"),
        ("HbbTV", "TV"),
        ("iPhone", "iPhone"),
        ("iPad", "iPad"),
        ("Android", "Android tablet"),
        ("Windows", "Windows computer"),
        ("Macintosh", "Mac"),
        ("CrOS", "Chromebook"),
        ("Linux", "Linux computer"),
    ]) {
        Some("Android tablet") if agent.contains("Mobile") => "Android phone",
        // Tizen is on phones and watches too
        Some("Samsung TV") if !agent.contains("TV") => "Other device",
        Some("Mac") if touch => "iPad",
        device => device.unwrap_or("Other device"),
    };
    // Most browsers also name the ones they're based on, so the order matters
    match find(&[
        ("OBS/", "OBS"),
        ("Edg", "Edge"),
        ("OPR/", "Opera"),
        ("SamsungBrowser/", "Samsung Internet"),
        ("Silk/", "Silk"),
        ("Firefox/", "Firefox"),
        ("FxiOS/", "Firefox"),
        ("CriOS/", "Chrome"),
        ("Chrome/", "Chrome"),
        ("Safari/", "Safari"),
    ]) {
        Some(app) => format!("{device} ({app})"),
        None => device.into(),
    }
}

impl Inner {
    fn drop_expired(&mut self, now: Instant) {
        self.offers.retain(|o| now.saturating_duration_since(o.made) < o.lasts);
    }

    fn offer(&mut self, code: Option<String>, lasts: Duration, now: Instant) -> Result<&Offer, String> {
        self.offers.push(Offer { link: secret()?, code, made: now, lasts, wrong: Vec::new() });
        Ok(&self.offers[self.offers.len() - 1])
    }
}

impl Pairing {
    pub fn new(path: PathBuf) -> Self {
        Self { path, inner: Mutex::default() }
    }

    fn lock(&self) -> MutexGuard<'_, Inner> {
        let mut inner = self.inner.lock().unwrap_or_else(PoisonError::into_inner);
        // When the file can't be read, nobody is let in and nothing is saved over it. The next request tries again.
        if !inner.loaded {
            if let Ok(file) = storage::read_json(&self.path) {
                inner.file = file;
                inner.loaded = true;
            }
        }
        inner
    }

    fn save(&self, inner: &Inner) -> Result<(), String> {
        if !inner.loaded {
            return Err(format!("Couldn't read {}", self.path.display()));
        }
        storage::write_json(&self.path, &inner.file)
    }

    pub fn allows_all(&self) -> bool {
        self.lock().file.allow_all
    }

    pub fn set_allow_all(&self, allow: bool) -> Result<(), String> {
        let mut inner = self.lock();
        let before = std::mem::replace(&mut inner.file.allow_all, allow);
        let saved = self.save(&inner);
        // Turning it off always counts right away, even when it can't be saved
        if saved.is_err() && allow {
            inner.file.allow_all = before;
        }
        saved
    }

    /// Whether this token belongs to a paired device. Notes that the device was used.
    pub fn is_paired(&self, token: &str) -> bool {
        let hash = hash(token);
        let now = now_ms();
        let mut inner = self.lock();
        let Some(device) = inner.file.devices.iter_mut().find(|d| same(&d.token_hash, &hash)) else {
            return false;
        };
        device.last_used = now;
        if now.saturating_sub(inner.use_saved_at) > SAVE_USE_AFTER {
            inner.use_saved_at = now;
            let _ = self.save(&inner);
        }
        true
    }

    /// What the device with this token may do besides playing music.
    pub fn may(&self, token: &str) -> May {
        let hash = hash(token);
        self.lock().file.devices.iter().find(|d| same(&d.token_hash, &hash)).map(|d| d.may).unwrap_or_default()
    }

    /// Which device this is. Its ID stays the same for as long as it's paired.
    pub fn device(&self, token: &str) -> Option<String> {
        let hash = hash(token);
        self.lock().file.devices.iter().find(|d| same(&d.token_hash, &hash)).map(|d| d.id.clone())
    }

    pub fn set_may(&self, id: &str, may: May) -> Result<(), String> {
        let mut inner = self.lock();
        let Some(device) = inner.file.devices.iter_mut().find(|d| d.id == id) else {
            return Err("This device was removed.".into());
        };
        let before = std::mem::replace(&mut device.may, may);
        let saved = self.save(&inner);
        if saved.is_err() {
            // Taking something away always counts right away
            if let Some(device) = inner.file.devices.iter_mut().find(|d| d.id == id) {
                device.may = May {
                    requests: before.requests && may.requests,
                    lights: before.lights && may.lights,
                    effects: before.effects && may.effects,
                };
            }
        }
        saved
    }

    /// Lets a device in and returns the token it has to keep.
    pub fn pair(&self, request: &PairRequest, from: IpAddr, agent: &str, now: Instant) -> Result<String, Refused> {
        let mut inner = self.lock();
        inner.drop_expired(now);
        let used = if request.link.is_empty() {
            let code: String = request.code.chars().filter(|c| c.is_ascii_digit()).collect();
            let can_try = |o: &Offer| {
                o.wrong.len() < TRIES_ALL && o.wrong.iter().filter(|ip| **ip == from).count() < TRIES_EACH
            };
            let mut typed = inner.offers.iter().filter(|o| o.code.is_some()).peekable();
            if typed.peek().is_some() && !typed.any(can_try) {
                return Err(Refused::TooManyTries);
            }
            let used = inner
                .offers
                .iter()
                .position(|o| o.code.as_deref().is_some_and(|c| same(c, &code)) && can_try(o));
            if used.is_none() {
                for offer in inner.offers.iter_mut().filter(|o| o.code.is_some() && can_try(o)) {
                    offer.wrong.push(from);
                }
            }
            used
        } else {
            inner.offers.iter().position(|o| same(&o.link, &request.link))
        }
        .ok_or(Refused::Wrong)?;

        let token = secret().map_err(|_| Refused::NotSaved)?;
        let added_at = now_ms();
        let id = secret().map_err(|_| Refused::NotSaved)?;
        inner.file.devices.push(Device {
            id,
            name: device_name(agent, request.touch),
            token_hash: hash(&token),
            added_at,
            last_used: added_at,
            may: May::default(),
        });
        if self.save(&inner).is_err() {
            inner.file.devices.pop();
            return Err(Refused::NotSaved);
        }
        inner.offers.remove(used);
        Ok(token)
    }

    /// What Settings shows, with a code that's valid now.
    pub fn info(&self, now: Instant) -> Result<PairingInfo, String> {
        let mut inner = self.lock();
        inner.drop_expired(now);
        let shown = |o: &Offer| o.code.is_some() && now.saturating_duration_since(o.made) < SHOWN_FOR;
        let index = match inner.offers.iter().position(shown) {
            Some(index) => index,
            None => {
                inner.offer(Some(typed_code()?), CODE_LASTS, now)?;
                inner.offers.len() - 1
            }
        };
        let offer = &inner.offers[index];
        Ok(PairingInfo {
            allow_all: inner.file.allow_all,
            link: offer.link.clone(),
            code: offer.code.clone().filter(|_| offer.wrong.len() < TRIES_ALL),
            devices: inner
                .file
                .devices
                .iter()
                .rev()
                .map(|d| DeviceInfo { id: d.id.clone(), name: d.name.clone(), added_at: d.added_at, last_used: d.last_used, may: d.may })
                .collect(),
        })
    }

    /// A one-time secret to put in a link, for places where nobody can type a code.
    pub fn new_link(&self, now: Instant) -> Result<String, String> {
        let mut inner = self.lock();
        inner.drop_expired(now);
        Ok(inner.offer(None, LINK_LASTS, now)?.link.clone())
    }

    /// Without an ID, removes every device. Codes shown before this stop working too.
    pub fn remove(&self, id: Option<&str>) -> Result<(), String> {
        let mut inner = self.lock();
        inner.offers.clear();
        inner.file.devices.retain(|d| id.is_some_and(|id| d.id != id));
        self.save(&inner).map_err(|e| format!("The device can't connect now, but may be back after Glint restarts. {e}"))
    }
}

#[tauri::command(async)]
pub fn get_pairing(pairing: State<'_, SharedPairing>) -> Result<PairingInfo, String> {
    pairing.info(Instant::now())
}

#[tauri::command(async)]
pub fn create_pairing_link(pairing: State<'_, SharedPairing>) -> Result<String, String> {
    pairing.new_link(Instant::now())
}

#[tauri::command(async)]
pub fn remove_paired_devices(pairing: State<'_, SharedPairing>, id: Option<String>) -> Result<(), String> {
    pairing.remove(id.as_deref())
}

#[tauri::command(async)]
pub fn set_allow_all_devices(pairing: State<'_, SharedPairing>, allow: bool) -> Result<(), String> {
    pairing.set_allow_all(allow)
}

#[tauri::command(async)]
pub fn set_device_permissions(window: tauri::WebviewWindow, pairing: State<'_, SharedPairing>, id: String, may: May) -> Result<(), String> {
    if window.label() != "main" {
        return Err("Only Glint's main window can do that.".into());
    }
    pairing.set_may(&id, may)
}

#[cfg(test)]
pub mod tests {
    use super::*;

    /// A list of paired devices in its own temporary folder, which is removed afterwards.
    pub struct TestPairing(pub SharedPairing);

    impl TestPairing {
        pub fn new(name: &str) -> Self {
            let dir = std::env::temp_dir().join(format!("glint-pairing-{name}-{}", std::process::id()));
            let _ = std::fs::remove_dir_all(&dir);
            Self(Arc::new(Pairing::new(dir.join("paired-devices.json"))))
        }
        fn reopen(&self) -> Pairing {
            Pairing::new(self.0.path.clone())
        }
        fn saved(&self) -> String {
            std::fs::read_to_string(&self.0.path).unwrap()
        }
    }

    impl Drop for TestPairing {
        fn drop(&mut self) {
            let _ = std::fs::remove_dir_all(self.0.path.parent().unwrap());
        }
    }

    const IPHONE: &str = "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) Version/18.0 Mobile/15E148 Safari/604.1";

    fn ip(last: u8) -> IpAddr {
        [192, 168, 1, last].into()
    }
    fn link(link: &str) -> PairRequest {
        PairRequest { link: link.into(), ..Default::default() }
    }
    fn code(code: &str) -> PairRequest {
        PairRequest { code: code.into(), ..Default::default() }
    }
    fn wrong_code(right: &str) -> PairRequest {
        code(if right == "000000" { "000001" } else { "000000" })
    }

    #[test]
    fn pairs_once_with_a_link_or_a_code() {
        let test = TestPairing::new("once");
        let now = Instant::now();
        let shown = test.0.info(now).unwrap();
        let typed = shown.code.unwrap();
        assert_eq!(typed.len(), 6);
        // The same code stays on screen
        assert_eq!(test.0.info(now).unwrap().code.as_ref(), Some(&typed));

        let token = test.0.pair(&link(&shown.link), ip(2), IPHONE, now).unwrap();
        assert!(test.0.is_paired(&token));
        assert_eq!(test.0.pair(&link(&shown.link), ip(3), IPHONE, now), Err(Refused::Wrong));
        assert_eq!(test.0.pair(&code(&typed), ip(3), IPHONE, now), Err(Refused::Wrong));

        let next = test.0.info(now).unwrap();
        assert_ne!(next.link, shown.link);
        assert_eq!(next.devices[0].name, "iPhone (Safari)");
        // People may type the space that's shown
        let next = next.code.unwrap();
        let spaced = format!("{} {}", &next[..3], &next[3..]);
        assert!(test.0.pair(&code(&spaced), ip(3), IPHONE, now).is_ok());
        assert_eq!(test.0.info(now).unwrap().devices.len(), 2);
    }

    #[test]
    fn a_device_may_nothing_extra_until_someone_says_so() {
        let test = TestPairing::new("may");
        let now = Instant::now();
        let pair = || test.0.pair(&link(&test.0.new_link(now).unwrap()), ip(2), IPHONE, now).unwrap();
        let (first, second) = (pair(), pair());
        assert_eq!(test.0.may(&first), May::default());
        let id = test.0.info(now).unwrap().devices.last().unwrap().id.clone();
        let requests = May { requests: true, ..May::default() };
        test.0.set_may(&id, requests).unwrap();
        assert_eq!([test.0.may(&first), test.0.may(&second), test.0.may("x"), test.0.may("")], [requests, May::default(), May::default(), May::default()]);
        assert_eq!(test.reopen().may(&first), requests);
        // Files from before this
        let before_effects = test.saved().replace(r#","effects":false"#, "");
        assert!(!before_effects.contains("effects"));
        std::fs::write(&test.0.path, &before_effects).unwrap();
        assert_eq!(test.reopen().may(&first), requests);
        let old = before_effects.replace(r#","may":{"requests":true,"lights":false}"#, "").replace(r#","may":{"requests":false,"lights":false}"#, "");
        assert!(!old.contains("may"));
        std::fs::write(&test.0.path, old).unwrap();
        let reopened = test.reopen();
        assert!(reopened.is_paired(&first) && reopened.may(&first) == May::default());
        // Being removed takes everything
        test.0.remove(Some(&id)).unwrap();
        assert_eq!(test.0.may(&first), May::default());
        assert!(test.0.set_may(&id, requests).is_err());
    }

    #[test]
    fn codes_and_links_expire() {
        let test = TestPairing::new("expire");
        let now = Instant::now();
        let first = test.0.info(now).unwrap();
        let obs = test.0.new_link(now).unwrap();
        // A new one is shown while the first still works
        let second = test.0.info(now + SHOWN_FOR).unwrap();
        assert_ne!(first.link, second.link);
        assert_eq!(test.0.pair(&code(&first.code.unwrap()), ip(2), "", now + CODE_LASTS), Err(Refused::Wrong));
        assert_eq!(test.0.pair(&link(&first.link), ip(2), "", now + CODE_LASTS), Err(Refused::Wrong));
        assert!(test.0.pair(&link(&second.link), ip(2), "", now + CODE_LASTS).is_ok());
        assert_eq!(test.0.pair(&link(&obs), ip(2), "", now + LINK_LASTS), Err(Refused::Wrong));

        let obs = test.0.new_link(now).unwrap();
        assert!(test.0.pair(&link(&obs), ip(2), "", now + LINK_LASTS - Duration::from_secs(1)).is_ok());
    }

    #[test]
    fn stops_guessing_without_locking_people_out() {
        let test = TestPairing::new("guess");
        let now = Instant::now();
        let shown = test.0.info(now).unwrap();
        let typed = shown.code.unwrap();
        let wrong = wrong_code(&typed);
        for _ in 0..TRIES_EACH {
            assert_eq!(test.0.pair(&wrong, ip(66), "", now), Err(Refused::Wrong));
        }
        // Even the right code doesn't help this device now, but others can still pair
        assert_eq!(test.0.pair(&code(&typed), ip(66), "", now), Err(Refused::TooManyTries));
        assert!(test.0.pair(&code(&typed), ip(2), "", now).is_ok());

        // Many addresses together use up the code
        let shown = test.0.info(now).unwrap();
        let typed = shown.code.unwrap();
        let wrong = wrong_code(&typed);
        for n in 0..TRIES_ALL {
            assert_eq!(test.0.pair(&wrong, ip(n as u8), "", now), Err(Refused::Wrong));
        }
        assert_eq!(test.0.pair(&code(&typed), ip(200), "", now), Err(Refused::TooManyTries));
        let blocked = test.0.info(now).unwrap();
        assert!(blocked.code.is_none());
        // Scanning still works, and so does the next code
        assert!(test.0.pair(&link(&blocked.link), ip(200), "", now).is_ok());
        let next = test.0.info(now).unwrap().code.unwrap();
        assert!(test.0.pair(&code(&next), ip(200), "", now).is_ok());
    }

    #[test]
    fn a_blocked_code_is_replaced_by_itself() {
        let test = TestPairing::new("replaced");
        let now = Instant::now();
        let wrong = wrong_code(&test.0.info(now).unwrap().code.unwrap());
        for n in 0..TRIES_ALL {
            let _ = test.0.pair(&wrong, ip(n as u8), "", now);
        }
        let later = now + SHOWN_FOR;
        let next = test.0.info(later).unwrap().code.unwrap();
        assert!(test.0.pair(&code(&next), ip(1), "", later).is_ok());
    }

    #[test]
    fn nothing_works_without_a_code() {
        let test = TestPairing::new("empty");
        let now = Instant::now();
        assert_eq!(test.0.pair(&code(""), ip(2), "", now), Err(Refused::Wrong));
        test.0.new_link(now).unwrap();
        // This one has no code to type, so an empty one doesn't match it
        assert_eq!(test.0.pair(&code(""), ip(2), "", now), Err(Refused::Wrong));
        test.0.info(now).unwrap();
        assert_eq!(test.0.pair(&code(""), ip(2), "", now), Err(Refused::Wrong));
        assert!(!test.0.is_paired(""));
    }

    #[test]
    fn remembers_devices_without_their_tokens() {
        let test = TestPairing::new("saved");
        let now = Instant::now();
        let first = test.0.pair(&link(&test.0.new_link(now).unwrap()), ip(2), IPHONE, now).unwrap();
        let second = test.0.pair(&link(&test.0.new_link(now).unwrap()), ip(3), "", now).unwrap();
        let shown = test.0.info(now).unwrap();
        for secret in [&first, &second, &shown.link] {
            assert!(!test.saved().contains(secret.as_str()));
        }
        assert!(test.saved().contains(&hash(&first)));
        let reopened = test.reopen();
        assert!(reopened.is_paired(&first) && reopened.is_paired(&second));
        // The saved hash isn't a way in
        assert!(!reopened.is_paired(&hash(&first)));

        let phone = shown.devices.iter().find(|d| d.name == "iPhone (Safari)").unwrap();
        test.0.remove(Some(&phone.id)).unwrap();
        assert!(!test.0.is_paired(&first) && test.0.is_paired(&second));
        assert!(!test.reopen().is_paired(&first));
        // Someone who saw the last code can't come back with it
        assert_eq!(test.0.pair(&link(&shown.link), ip(2), "", now), Err(Refused::Wrong));

        test.0.remove(None).unwrap();
        assert!(!test.0.is_paired(&second) && !test.reopen().is_paired(&second));
    }

    #[test]
    fn allowing_everyone_is_off_until_chosen() {
        let test = TestPairing::new("all");
        assert!(!test.0.allows_all());
        test.0.set_allow_all(true).unwrap();
        assert!(test.reopen().allows_all());
        test.0.set_allow_all(false).unwrap();
        assert!(!test.0.allows_all() && !test.reopen().allows_all());
    }

    #[test]
    fn an_unreadable_list_lets_nobody_in_and_is_kept() {
        let test = TestPairing::new("unreadable");
        // A folder in its place can't be read as a file
        std::fs::create_dir_all(&test.0.path).unwrap();
        let now = Instant::now();
        let secret = test.0.new_link(now).unwrap();
        assert_eq!(test.0.pair(&link(&secret), ip(2), "", now), Err(Refused::NotSaved));
        assert!(test.0.set_allow_all(true).is_err() && !test.0.allows_all());
        std::fs::remove_dir(&test.0.path).unwrap();
        assert!(test.0.pair(&link(&secret), ip(2), "", now).is_ok());
    }

    #[test]
    fn names_devices() {
        let name = |agent: &str| device_name(agent, false);
        assert_eq!(name("Mozilla/5.0 (Linux; Android 15; K) Chrome/140.0 Mobile Safari/537.36"), "Android phone (Chrome)");
        assert_eq!(name("Mozilla/5.0 (Linux; Android 15; SM-X700) SamsungBrowser/28.0 Chrome/130.0 Safari/537.36"), "Android tablet (Samsung Internet)");
        assert_eq!(name("Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/127.0 Safari/537.36 OBS/31.0.0"), "Windows computer (OBS)");
        assert_eq!(name("Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/140.0 Safari/537.36 Edg/140.0"), "Windows computer (Edge)");
        let mac = "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) Version/18.0 Safari/605.1.15";
        assert_eq!((device_name(mac, false), device_name(mac, true)), ("Mac (Safari)".into(), "iPad (Safari)".into()));
        for (agent, tv) in [
            ("Mozilla/5.0 (Web0S; Linux/SmartTV) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/108.0.5359.211 Safari/537.36 WebAppManager", "LG TV (Chrome)"),
            ("Mozilla/5.0 (SMART-TV; LINUX; Tizen 8.0) AppleWebKit/537.36 (KHTML, like Gecko) 108.0.5359.1/8.0 TV Safari/537.36", "Samsung TV (Safari)"),
            ("Mozilla/5.0 (Linux; Android 9; AFTKA) AppleWebKit/537.36 (KHTML, like Gecko) Silk/108.4 like Chrome/108 Safari/537.36", "Fire TV (Silk)"),
            ("Mozilla/5.0 (Linux; Android 12; BRAVIA 4K VH2) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0 Safari/537.36", "Sony TV (Chrome)"),
            ("Mozilla/5.0 (X11; Linux aarch64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0 Safari/537.36 CrKey/1.56", "Chromecast (Chrome)"),
        ] {
            assert_eq!(name(agent), tv);
        }
        assert_eq!(name("<script>alert(1)</script>"), "Other device");
    }
}
