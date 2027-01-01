//! How lights were before Glint changed them. Also in a file for as long as that isn't given back, so they can get it
//! back after a crash. It has no keys or tokens, and it's gone once every light is back to normal.
use super::{Device, Kind, Rgb};
use crate::storage;
use serde::{de::DeserializeOwned, Deserialize, Serialize};
use serde_json::Value;
use std::collections::BTreeMap;
use std::path::PathBuf;
use std::sync::{Arc, Mutex, MutexGuard, PoisonError};
use std::time::{SystemTime, UNIX_EPOCH};

/// In seconds. After a day, people have most likely chosen another look themselves.
const TOO_OLD: u64 = 24 * 60 * 60;
/// Darker than this, a color can't be recognized.
const DARK: f32 = 0.04;
/// Devices round colors and change them a little.
const NEAR: f32 = 0.15;

#[derive(Serialize, Deserialize)]
struct Entry {
    kind: Kind,
    address: String,
    /// When Glint last used the light, in seconds since 1970.
    at: u64,
    /// Three for each of the last two songs. Everything that Glint shows is a mix of a song's colors.
    colors: Vec<Rgb>,
    /// What brings it back. Each kind of light has its own.
    was: Value,
    #[serde(skip)]
    in_use: bool,
}

#[derive(Default)]
struct Inner {
    /// None keeps everything in memory only.
    path: Option<PathBuf>,
    lights: BTreeMap<String, Entry>,
    songs: Vec<Rgb>,
}

fn now() -> u64 {
    SystemTime::now().duration_since(UNIX_EPOCH).map_or(0, |d| d.as_secs())
}

impl Inner {
    fn write(&self) {
        let Some(path) = &self.path else { return };
        let written = if self.lights.is_empty() {
            std::fs::remove_file(path).or_else(|e| if e.kind() == std::io::ErrorKind::NotFound { Ok(()) } else { Err(e.to_string()) })
        } else {
            storage::write_json(path, &self.lights)
        };
        if let Err(e) = written {
            crate::problems::warn("Lights", e);
        }
    }
}

#[derive(Clone, Default)]
pub struct Kept(Arc<Mutex<Inner>>);

impl Kept {
    /// Never fails. A damaged file is ignored. One that can't be read now is left as it is, for the next start.
    pub fn load(path: PathBuf) -> Self {
        let (path, bytes) = match std::fs::read(&path) {
            Ok(bytes) => (Some(path), bytes),
            Err(e) if e.kind() == std::io::ErrorKind::NotFound => (Some(path), vec![]),
            Err(_) => (None, vec![]),
        };
        let mut lights: BTreeMap<String, Entry> = serde_json::from_slice(&bytes).unwrap_or_default();
        lights.retain(|_, light| light.at.abs_diff(now()) < TOO_OLD);
        let inner = Inner { path, lights, songs: vec![] };
        if !bytes.is_empty() && inner.lights.is_empty() {
            inner.write();
        }
        Self(Arc::new(Mutex::new(inner)))
    }

    fn lock(&self) -> MutexGuard<'_, Inner> {
        self.0.lock().unwrap_or_else(PoisonError::into_inner)
    }

    /// Forgets lights that were removed, or are somewhere else now.
    pub fn only(&self, devices: &[Device]) {
        let mut inner = self.lock();
        let count = inner.lights.len();
        inner.lights.retain(|id, light| devices.iter().any(|d| d.id == *id && d.kind == light.kind && d.address == light.address));
        if inner.lights.len() != count {
            inner.write();
        }
    }

    pub fn forget(&self, id: &str) {
        let mut inner = self.lock();
        if inner.lights.remove(id).is_some() {
            inner.write();
        }
    }

    /// The next song has other colors.
    pub fn song(&self, colors: [Rgb; 3]) {
        let mut inner = self.lock();
        // The last ones are still fading out
        let start = inner.songs.len().saturating_sub(3);
        inner.songs = inner.songs[start..].iter().copied().chain(colors).collect();
        let (songs, at) = (inner.songs.clone(), now());
        let mut any = false;
        for light in inner.lights.values_mut().filter(|light| light.in_use) {
            (light.colors, light.at, any) = (songs.clone(), at, true);
        }
        if any {
            inner.write();
        }
    }

    /// For a light that Glint is about to use, or to give back.
    pub fn of(&self, device: &Device) -> Saved {
        Saved { kept: self.clone(), id: device.id.clone(), kind: device.kind, address: device.address.clone() }
    }

    /// Glint uses the light now, or no longer does.
    pub fn uses(&self, id: &str, in_use: bool) {
        let mut inner = self.lock();
        let songs = inner.songs.clone();
        let Some(light) = inner.lights.get_mut(id).filter(|light| light.in_use != in_use) else { return };
        light.in_use = in_use;
        if in_use {
            // It may still show the colors from before
            light.colors = light.colors.iter().copied().rev().take(3).rev().chain(songs.into_iter().rev().take(3).rev()).collect();
            light.at = now();
            inner.write();
        }
    }
}

/// How one device was before Glint changed it. Kept over lost connections, when it already shows Glint's colors.
#[derive(Clone, Default)]
pub struct Saved {
    kept: Kept,
    id: String,
    kind: Kind,
    address: String,
}

impl Saved {
    fn read<T>(&self, read: impl FnOnce(&Entry) -> Option<T>) -> Option<T> {
        // Another light can have the number of one that was removed
        self.kept.lock().lights.get(&self.id).filter(|l| l.kind == self.kind && l.address == self.address).and_then(read)
    }

    pub fn get<T: DeserializeOwned>(&self) -> Option<T> {
        self.read(|light| T::deserialize(&light.was).ok())
    }

    pub fn is_empty(&self) -> bool {
        self.read(|_| Some(())).is_none()
    }

    /// Is in the file when this returns, so call it before the first color.
    pub fn set<T: Serialize>(&self, was: &T) {
        let Ok(was) = serde_json::to_value(was) else { return };
        let mut inner = self.kept.lock();
        match inner.lights.get_mut(&self.id).filter(|l| l.kind == self.kind && l.address == self.address) {
            Some(light) => light.was = was,
            None => {
                let light = Entry { kind: self.kind, address: self.address.clone(), at: now(), colors: inner.songs.clone(), was, in_use: true };
                inner.lights.insert(self.id.clone(), light);
            }
        }
        inner.write();
    }

    pub fn clear(&self) {
        if !self.is_empty() {
            self.kept.forget(&self.id);
        }
    }

    /// Whether a light with these colors still looks like Glint left it. None is something that Glint never shows.
    /// When it can't be told, it does.
    pub fn is_glints(&self, seen: &[Option<Rgb>]) -> bool {
        let colors = self.read(|light| Some(light.colors.clone())).unwrap_or_default();
        if seen.is_empty() || colors.is_empty() {
            return true;
        }
        let mixes: Vec<Rgb> = colors.chunks(3).flat_map(mixes).collect();
        let fits = |color: &&Option<Rgb>| {
            color.is_some_and(|color| pure(color).is_none_or(|c| mixes.iter().any(|m| (0..3).all(|i| (c[i] - m[i]).abs() < NEAR))))
        };
        // A lost packet can leave a few LEDs behind
        seen.iter().filter(fits).count() * 2 > seen.len()
    }
}

/// The color without its brightness, or None when it's too dark to say.
fn pure(color: Rgb) -> Option<Rgb> {
    let peak = color.iter().fold(0.0f32, |a, b| a.max(*b));
    (peak > DARK).then(|| color.map(|v| v / peak))
}

/// Everything between the colors of one song, in small steps.
fn mixes(colors: &[Rgb]) -> Vec<Rgb> {
    const STEPS: usize = 16;
    let pures: Vec<Rgb> = colors.iter().copied().filter_map(pure).collect();
    let mut out = vec![];
    for x in 0..=STEPS {
        for y in 0..=STEPS - x {
            let parts = [x, y, STEPS - x - y].map(|n| n as f32 / STEPS as f32);
            out.extend(pure(std::array::from_fn(|i| pures.iter().zip(parts).map(|(color, part)| color[i] * part).sum())));
        }
    }
    out
}

#[cfg(test)]
mod tests {
    use super::*;

    const RED: Rgb = [0.8, 0.0, 0.0];
    const GREEN: Rgb = [0.0, 0.3, 0.0];
    const BLUE: Rgb = [0.0, 0.0, 1.0];

    fn device(id: &str, address: &str) -> Device {
        Device { id: id.into(), kind: Kind::Lifx, address: address.into(), ..Default::default() }
    }

    fn file(name: &str) -> PathBuf {
        let dir = std::env::temp_dir().join(format!("glint-kept-{name}-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&dir);
        std::fs::create_dir_all(&dir).unwrap();
        dir.join("lights-before.json")
    }

    #[test]
    fn comes_back_after_a_crash_until_it_is_given_back() {
        let path = file("crash");
        let kept = Kept::load(path.clone());
        kept.song([RED; 3]);
        assert!(!path.exists());
        kept.of(&device("1", "a")).set(&vec![1, 2]);
        kept.of(&device("2", "b")).set(&vec![3]);

        let kept = Kept::load(path.clone());
        assert_eq!(kept.of(&device("1", "a")).get::<Vec<u32>>().unwrap(), [1, 2]);
        // Another light at this number, and an answer of the wrong kind
        assert!(kept.of(&device("1", "elsewhere")).is_empty());
        assert_eq!(kept.of(&device("1", "a")).get::<String>(), None);
        // One has another address now, and one was removed
        kept.only(&[device("1", "a"), device("2", "moved")]);
        assert!(!std::fs::read_to_string(&path).unwrap().contains("\"b\""));
        kept.of(&device("1", "a")).clear();
        assert!(!path.exists());
        std::fs::remove_dir_all(path.parent().unwrap()).unwrap();
    }

    #[test]
    fn ignores_damaged_and_old_files_and_keeps_one_it_cannot_read() {
        let path = file("damaged");
        for bad in ["", "{\"1\":", "[]", "{\"1\":{\"kind\":\"toaster\"}}", "\0\0\0"] {
            std::fs::write(&path, bad).unwrap();
            assert!(Kept::load(path.clone()).lock().lights.is_empty(), "{bad}");
        }
        for (age, count) in [(60, 1), (TOO_OLD + 60, 0)] {
            let kept = Kept::load(path.clone());
            kept.of(&device("1", "a")).set(&1);
            kept.lock().lights.get_mut("1").unwrap().at -= age;
            kept.lock().write();
            assert_eq!(Kept::load(path.clone()).lock().lights.len(), count);
            assert_eq!(path.exists(), count == 1);
        }
        let _ = std::fs::remove_file(&path);
        std::fs::create_dir(&path).unwrap();
        let kept = Kept::load(path.clone());
        kept.of(&device("1", "a")).set(&1);
        assert!(!kept.of(&device("1", "a")).is_empty() && path.is_dir());
        std::fs::remove_dir_all(path.parent().unwrap()).unwrap();
    }

    #[test]
    fn writes_new_colors_only_for_lights_in_use() {
        let path = file("songs");
        let kept = Kept::load(path.clone());
        kept.song([RED; 3]);
        kept.of(&device("1", "a")).set(&1);
        kept.song([GREEN; 3]);
        let colors = || Kept::load(path.clone()).lock().lights["1"].colors.clone();
        assert_eq!(colors(), [[RED; 3], [GREEN; 3]].concat());
        kept.uses("1", false);
        kept.song([BLUE; 3]);
        assert_eq!(colors(), [[RED; 3], [GREEN; 3]].concat());
        kept.uses("1", true);
        assert_eq!(colors(), [[GREEN; 3], [BLUE; 3]].concat());
        std::fs::remove_dir_all(path.parent().unwrap()).unwrap();
    }

    #[test]
    fn knows_the_colors_that_glint_made() {
        let kept = Kept::default();
        kept.song([RED, GREEN, RED]);
        let saved = kept.of(&device("1", "a"));
        saved.set(&1);
        for mine in [RED, GREEN, [0.1, 0.0, 0.0], [0.5, 0.5, 0.0], [0.3, 0.9, 0.05], [0.0; 3], [0.02; 3]] {
            assert!(saved.is_glints(&[Some(mine)]), "{mine:?}");
        }
        for other in [BLUE, [1.0; 3], [0.0, 1.0, 0.5], [1.0, 0.5, 0.4]] {
            assert!(!saved.is_glints(&[Some(other)]), "{other:?}");
        }
        assert!(!saved.is_glints(&[None]) && saved.is_glints(&[]));
        assert!(saved.is_glints(&[Some(RED), Some(GREEN), Some(BLUE)]));
        assert!(!saved.is_glints(&[Some(RED), None, Some(BLUE)]));
    }
}
