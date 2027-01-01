//! Listens to what every app on the Mac plays, with a Core Audio tap. The tap only reads: apps keep
//! playing as before. macOS 14.2 brought taps, so they're looked up while Glint runs, and Glint still
//! opens on older versions. macOS asks the person before the first sound comes through.

use super::samples::Collector;
use super::{AudioVisualizerFrame, Rate, SpectrumAnalyzer};
use crate::core_audio::{self, address, check, Address, Plain, DEFAULT_OUTPUT, SAMPLE_RATE, SYSTEM};
use objc2::rc::{autoreleasepool, Allocated, Retained};
use objc2::runtime::{AnyClass, AnyObject};
use objc2::{msg_send, Message};
use objc2_foundation::{NSArray, NSDictionary, NSNumber, NSString, NSUUID};
use std::ffi::{c_char, c_void};
use std::sync::atomic::{AtomicBool, AtomicU64, AtomicUsize, Ordering};
use std::sync::Arc;
use std::time::{Duration, Instant};
use tauri::{AppHandle, Emitter};

const TOO_OLD: &str = "Reacting to the music needs macOS 14.2 or later.";
const SILENT: &str = "Glint hears no sound. If music is playing, allow Glint under System Audio Recording in System Settings > Privacy & Security, then turn this on again.";

/// How long nothing but silence comes in, while an app plays, before something may be wrong.
const SILENT_FOR: Duration = Duration::from_secs(8);

const TAP_FORMAT: Address = address(b"tfmt", b"glob");
const FORMAT_PCM: u32 = u32::from_be_bytes(*b"lpcm");
const FLAG_FLOAT: u32 = 1;

/// AudioStreamBasicDescription
#[repr(C)]
#[derive(Clone, Copy, Debug, Default, PartialEq)]
struct Format {
    sample_rate: f64,
    id: u32,
    flags: u32,
    bytes_per_packet: u32,
    frames_per_packet: u32,
    bytes_per_frame: u32,
    channels: u32,
    bits: u32,
    reserved: u32,
}
// SAFETY: only numbers
unsafe impl Plain for Format {}

#[repr(C)]
struct AudioBuffer {
    channels: u32,
    bytes: u32,
    data: *const c_void,
}

/// Followed in memory by the other buffers.
#[repr(C)]
struct AudioBufferList {
    count: u32,
    first: AudioBuffer,
}

type IoProc = unsafe extern "C" fn(
    u32,
    *const c_void,
    *const AudioBufferList,
    *const c_void,
    *mut c_void,
    *const c_void,
    *mut c_void,
) -> i32;
type CreateTap = unsafe extern "C" fn(*const AnyObject, *mut u32) -> i32;
type DestroyTap = unsafe extern "C" fn(u32) -> i32;

// All of these are older than taps
#[link(name = "CoreAudio", kind = "framework")]
unsafe extern "C" {
    fn AudioHardwareCreateAggregateDevice(description: *const c_void, device: *mut u32) -> i32;
    fn AudioHardwareDestroyAggregateDevice(device: u32) -> i32;
    fn AudioDeviceCreateIOProcID(device: u32, proc: IoProc, data: *mut c_void, id: *mut Option<IoProc>) -> i32;
    fn AudioDeviceDestroyIOProcID(device: u32, id: Option<IoProc>) -> i32;
    fn AudioDeviceStart(device: u32, id: Option<IoProc>) -> i32;
    fn AudioDeviceStop(device: u32, id: Option<IoProc>) -> i32;
}

unsafe extern "C" {
    fn dlsym(handle: *mut c_void, name: *const c_char) -> *mut c_void;
}
/// Searches everything that is loaded.
const RTLD_DEFAULT: *mut c_void = -2isize as *mut c_void;

fn tap_functions() -> Option<(CreateTap, DestroyTap)> {
    // SAFETY: both have these types in AudioHardwareTapping.h, and null means this macOS lacks them
    unsafe {
        let create = dlsym(RTLD_DEFAULT, c"AudioHardwareCreateProcessTap".as_ptr());
        let destroy = dlsym(RTLD_DEFAULT, c"AudioHardwareDestroyProcessTap".as_ptr());
        if create.is_null() || destroy.is_null() {
            return None;
        }
        Some((std::mem::transmute::<*mut c_void, CreateTap>(create), std::mem::transmute::<*mut c_void, DestroyTap>(destroy)))
    }
}

/// About a third of a second at 48 kHz.
const RING_SIZE: usize = 1 << 14;

/// Hands samples from the audio thread to the one that draws. Neither ever waits for the other.
struct Ring {
    /// Left and right packed together, so they can't come apart.
    samples: Box<[AtomicU64]>,
    /// Both only grow. One thread writes each.
    written: AtomicUsize,
    read: AtomicUsize,
}

impl Ring {
    fn new() -> Self {
        Self {
            samples: (0..RING_SIZE).map(|_| AtomicU64::new(0)).collect(),
            written: AtomicUsize::new(0),
            read: AtomicUsize::new(0),
        }
    }

    /// Drops what doesn't fit.
    fn push_all(&self, samples: impl Iterator<Item = (f32, f32)>) {
        let read = self.read.load(Ordering::Acquire);
        let mut written = self.written.load(Ordering::Relaxed);
        for (left, right) in samples {
            if written.wrapping_sub(read) >= RING_SIZE {
                break;
            }
            self.samples[written % RING_SIZE].store(u64::from(left.to_bits()) << 32 | u64::from(right.to_bits()), Ordering::Relaxed);
            written = written.wrapping_add(1);
        }
        self.written.store(written, Ordering::Release);
    }

    fn pop_all(&self, mut each: impl FnMut((f32, f32))) {
        let written = self.written.load(Ordering::Acquire);
        let mut read = self.read.load(Ordering::Relaxed);
        while read != written {
            let both = self.samples[read % RING_SIZE].load(Ordering::Relaxed);
            each((f32::from_bits((both >> 32) as u32), f32::from_bits(both as u32)));
            read = read.wrapping_add(1);
        }
        self.read.store(read, Ordering::Release);
    }
}

/// Takes the first two channels as left and right, or one channel for both. Channels come together in one buffer, or each in its own.
///
/// # Safety
/// `list` must be null or a valid list of buffers with 32-bit float samples.
unsafe fn read_into(ring: &Ring, list: *const AudioBufferList) {
    if list.is_null() {
        return;
    }
    // SAFETY: the list holds `count` buffers in a row
    let buffers = unsafe { std::slice::from_raw_parts(&raw const (*list).first, (*list).count as usize) };
    let usable = || buffers.iter().filter(|b| !b.data.is_null() && b.channels > 0);
    let Some(frames) = usable().map(|b| b.bytes as usize / size_of::<f32>() / b.channels as usize).min() else {
        return;
    };
    ring.push_all((0..frames).map(|frame| {
        let (mut left, mut right) = (0.0f32, 0.0f32);
        let mut at = 0;
        for buffer in usable() {
            let width = buffer.channels as usize;
            for channel in 0..width.min(2 - at) {
                // SAFETY: `frames` is the shortest buffer's length
                let sample = unsafe { *buffer.data.cast::<f32>().add(frame * width + channel) };
                if at == 0 {
                    (left, right) = (sample, sample);
                } else {
                    right = sample;
                }
                at += 1;
            }
        }
        (left, right)
    }));
}

/// Runs on Core Audio's realtime thread, so it must not allocate, lock or wait.
unsafe extern "C" fn on_sound(
    _device: u32,
    _now: *const c_void,
    input: *const AudioBufferList,
    _input_time: *const c_void,
    _output: *mut c_void,
    _output_time: *const c_void,
    ring: *mut c_void,
) -> i32 {
    // SAFETY: `ring` outlives the callback, see `Tap::drop`
    unsafe { read_into(&*ring.cast::<Ring>(), input) };
    0
}

/// What a tap was made for. It has to be made again when any of it changes, or it may only give silence.
#[derive(Clone, Copy, Debug, PartialEq)]
struct Output {
    device: u32,
    sample_rate: f64,
}

impl Output {
    fn current() -> Self {
        let device = core_audio::get(SYSTEM, &DEFAULT_OUTPUT).unwrap_or(0);
        Self { device, sample_rate: core_audio::get(device, &SAMPLE_RATE).unwrap_or(0.0) }
    }
}

/// Everything Core Audio needs to hear the other apps. Dropping it takes it all down again.
struct Tap {
    destroy_tap: DestroyTap,
    /// 0 until made
    tap: u32,
    device: u32,
    proc: Option<IoProc>,
    ring: Arc<Ring>,
    format: Format,
}

impl Tap {
    fn start() -> Result<Self, String> {
        let mut tap = Self::create()?;
        tap.listen()?;
        Ok(tap)
    }

    /// Makes the tap and the private device it's read from, without listening yet.
    fn create() -> Result<Self, String> {
        let (create_tap, destroy_tap) = tap_functions().ok_or(TOO_OLD)?;
        let class = AnyClass::get(c"CATapDescription").ok_or(TOO_OLD)?;
        let failed = |e: String| format!("Couldn't listen to this Mac's sound. {e}");
        let mut this =
            Self { destroy_tap, tap: 0, device: 0, proc: None, ring: Arc::new(Ring::new()), format: Format::default() };

        autoreleasepool(|_| {
            let name = NSString::from_str("Glint visualizers");
            // SAFETY: CATapDescription.h gives these methods these types
            let tap_uid = unsafe {
                let description: Allocated<AnyObject> = msg_send![class, alloc];
                let nothing = NSArray::<NSNumber>::new();
                let description: Retained<AnyObject> =
                    msg_send![description, initStereoGlobalTapButExcludeProcesses: &*nothing];
                let _: () = msg_send![&*description, setName: &*name];
                let _: () = msg_send![&*description, setPrivate: true];
                // 0 is CATapUnmuted: the apps stay as loud as they are
                let _: () = msg_send![&*description, setMuteBehavior: 0isize];
                check(create_tap(&*description, &mut this.tap)).map_err(failed)?;
                let uuid: Retained<NSUUID> = msg_send![&*description, UUID];
                uuid.UUIDString()
            };

            this.format = core_audio::get(this.tap, &TAP_FORMAT).map_err(failed)?;
            if this.format.id != FORMAT_PCM || this.format.flags & FLAG_FLOAT == 0 || this.format.bits != 32 {
                return Err(failed("The sound has an unknown format.".into()));
            }

            let yes = NSNumber::new_bool(true);
            let sub_tap = dictionary(&[("uid", &*tap_uid), ("drift", &*yes)]);
            let device = dictionary(&[
                ("uid", &*NSUUID::new().UUIDString()),
                ("name", &*name),
                // Other apps never see this device
                ("private", &*yes),
                ("taps", &*NSArray::from_retained_slice(&[sub_tap])),
            ]);
            // SAFETY: an NSDictionary is the same as the CFDictionary this wants
            check(unsafe { AudioHardwareCreateAggregateDevice((&raw const *device).cast(), &mut this.device) })
                .map_err(failed)
        })?;
        Ok(this)
    }

    /// macOS asks for permission here the first time.
    fn listen(&mut self) -> Result<(), String> {
        let ring = Arc::as_ptr(&self.ring).cast_mut().cast();
        // SAFETY: `on_sound` has the right type, and `ring` lives until `drop` has removed the callback
        unsafe {
            check(AudioDeviceCreateIOProcID(self.device, on_sound, ring, &mut self.proc))
                .and_then(|()| check(AudioDeviceStart(self.device, self.proc)))
        }
        .map_err(|e| format!("Couldn't listen to this Mac's sound. {e}"))
    }
}

impl Drop for Tap {
    fn drop(&mut self) {
        // SAFETY: each is removed once, in the opposite order, before `ring` goes
        unsafe {
            if self.proc.is_some() {
                AudioDeviceStop(self.device, self.proc);
                AudioDeviceDestroyIOProcID(self.device, self.proc);
            }
            if self.device != 0 {
                AudioHardwareDestroyAggregateDevice(self.device);
            }
            if self.tap != 0 {
                (self.destroy_tap)(self.tap);
            }
        }
    }
}

fn dictionary(entries: &[(&str, &AnyObject)]) -> Retained<NSDictionary<NSString, AnyObject>> {
    let keys: Vec<_> = entries.iter().map(|(key, _)| NSString::from_str(key)).collect();
    let keys: Vec<&NSString> = keys.iter().map(|key| &**key).collect();
    let values: Vec<_> = entries.iter().map(|(_, value)| value.retain()).collect();
    NSDictionary::from_retained_objects(&keys, &values)
}

pub fn spawn_loopback(app: AppHandle, running: Arc<AtomicBool>) -> Result<(), String> {
    let output = Output::current();
    let tap = Tap::start()?;
    std::thread::spawn(move || {
        if let Err(err) = listen(&app, &running, tap, output) {
            // Turned off in the meantime means nobody is waiting for this
            if running.load(Ordering::Relaxed) {
                let _ = app.emit("audio-visualizer-error", err);
            }
        }
        super::publish(&app, AudioVisualizerFrame::zero());
    });
    Ok(())
}

/// Tries a few times, because a device that was just plugged in may not be ready.
fn restart(running: &AtomicBool) -> Result<(Tap, Output), String> {
    let mut tries = 0;
    loop {
        let output = Output::current();
        match Tap::start() {
            Ok(tap) => return Ok((tap, output)),
            Err(err) if tries >= 5 || !running.load(Ordering::Relaxed) => return Err(err),
            Err(_) => tries += 1,
        }
        std::thread::sleep(Duration::from_millis(500));
    }
}

fn listen(app: &AppHandle, running: &AtomicBool, tap: Tap, mut output: Output) -> Result<(), String> {
    let mut rate = Rate::new(tap.format.sample_rate);
    let mut collector = Collector::new(tap.format.sample_rate as f32);
    // Empty only while a new one is made
    let mut tap = Some(tap);
    let mut analyzer = SpectrumAnalyzer::new();
    let mut last_packet_at = Instant::now();
    let mut last_emit_at = Instant::now();
    let mut last_check_at = Instant::now();
    let mut last_sound_at = Instant::now();
    let mut heard_sound = false;
    let mut handled_silence = false;

    while running.load(Ordering::Relaxed) {
        let mut got_audio = false;
        let mut got_sound = false;
        if let Some(tap) = &tap {
            tap.ring.pop_all(|(left, right)| {
                got_audio = true;
                if left.is_finite() && right.is_finite() {
                    got_sound |= left != 0.0 || right != 0.0;
                    rate.convert((left + right) / 2.0, |s| analyzer.push_sample(s));
                    collector.push((left, right));
                }
            });
        }

        let now = Instant::now();
        if got_audio {
            last_packet_at = now;
        } else if now.duration_since(last_packet_at) > Duration::from_millis(80) {
            analyzer.clear_ring();
        }
        if got_sound {
            last_sound_at = now;
            heard_sound = true;
            handled_silence = false;
        }

        if now.duration_since(last_emit_at) >= Duration::from_millis(30) {
            last_emit_at = now;
            super::publish(app, analyzer.compute_frame());
            collector.send();
        }

        if now.duration_since(last_check_at) >= Duration::from_millis(500) {
            last_check_at = now;
            // Headphones were plugged in, or an app changed the sample rate
            let mut stale = Output::current() != output;
            if !handled_silence
                && now.duration_since(last_sound_at) >= SILENT_FOR
                && !core_audio::playing_processes().is_empty()
            {
                handled_silence = true;
                if heard_sound {
                    stale = true;
                } else {
                    // macOS doesn't tell when it isn't allowed. There's only silence.
                    let _ = app.emit("audio-visualizer-hint", SILENT);
                }
            }
            if stale {
                drop(tap.take());
                let (new_tap, new_output) = restart(running)?;
                rate = Rate::new(new_tap.format.sample_rate);
                collector = Collector::new(new_tap.format.sample_rate as f32);
                (tap, output) = (Some(new_tap), new_output);
                // The new one gets its own time to give sound
                (last_packet_at, last_sound_at) = (Instant::now(), Instant::now());
            }
        }

        std::thread::sleep(Duration::from_millis(12));
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    fn popped(ring: &Ring) -> Vec<(f32, f32)> {
        let mut out = Vec::new();
        ring.pop_all(|s| out.push(s));
        out
    }

    fn both(sample: f32) -> (f32, f32) {
        (sample, -sample)
    }

    #[test]
    fn passes_samples_on_in_order_and_drops_what_does_not_fit() {
        let ring = Ring::new();
        for round in 0..5 {
            ring.push_all((0..10_000).map(|i| both((round * 10_000 + i) as f32)));
            let got = popped(&ring);
            assert_eq!((got.len(), got[0], got[9_999]), (10_000, both((round * 10_000) as f32), both((round * 10_000 + 9_999) as f32)));
        }
        ring.push_all((0..RING_SIZE + 50).map(|i| both(i as f32)));
        assert_eq!(popped(&ring).len(), RING_SIZE);
        assert!(popped(&ring).is_empty());
    }

    #[test]
    fn passes_samples_between_threads() {
        let ring = Arc::new(Ring::new());
        let writer = Arc::clone(&ring);
        let thread = std::thread::spawn(move || {
            for part in 0..100 {
                writer.push_all((0..100).map(|i| both((part * 100 + i) as f32)));
            }
        });
        let mut got = Vec::new();
        while !thread.is_finished() {
            got.extend(popped(&ring));
        }
        got.extend(popped(&ring));
        assert_eq!(got, (0..10_000).map(|i| both(i as f32)).collect::<Vec<_>>());
    }

    #[test]
    fn reads_channels_together_and_apart() {
        let ring = Ring::new();
        let together = [1.0f32, 0.0, 0.5, 0.25];
        let list = AudioBufferList { count: 1, first: AudioBuffer { channels: 2, bytes: 16, data: together.as_ptr().cast() } };
        unsafe { read_into(&ring, &list) };
        assert_eq!(popped(&ring), [(1.0, 0.0), (0.5, 0.25)]);
        let alone = AudioBufferList { count: 1, first: AudioBuffer { channels: 1, bytes: 8, data: together.as_ptr().cast() } };
        unsafe { read_into(&ring, &alone) };
        assert_eq!(popped(&ring), [(1.0, 1.0), (0.0, 0.0)]);

        #[repr(C)]
        struct Two {
            list: AudioBufferList,
            second: AudioBuffer,
        }
        let (left, right) = ([1.0f32, 0.0], [0.0f32, -1.0]);
        let two = Two {
            list: AudioBufferList { count: 2, first: AudioBuffer { channels: 1, bytes: 8, data: left.as_ptr().cast() } },
            second: AudioBuffer { channels: 1, bytes: 8, data: right.as_ptr().cast() },
        };
        unsafe { read_into(&ring, (&raw const two).cast()) };
        assert_eq!(popped(&ring), [(1.0, 0.0), (0.0, -1.0)]);

        let empty = AudioBufferList { count: 1, first: AudioBuffer { channels: 2, bytes: 16, data: std::ptr::null() } };
        unsafe {
            read_into(&ring, &empty);
            read_into(&ring, std::ptr::null());
        }
        assert!(popped(&ring).is_empty());
    }

    /// Makes a tap without listening, so macOS doesn't ask for permission:
    /// `cargo test --lib makes_a_tap -- --ignored --nocapture`
    #[test]
    #[ignore]
    fn makes_a_tap() {
        let tap = Tap::create().unwrap();
        println!("{:?} {:?}", tap.format, Output::current());
        println!("playing: {:?}", core_audio::playing_processes());
        let (id, device) = (tap.tap, tap.device);
        assert!(id != 0 && device != 0);
        drop(tap);
        assert!(core_audio::get::<Format>(id, &TAP_FORMAT).is_err());
        assert!(core_audio::get::<f64>(device, &SAMPLE_RATE).is_err());
    }
}
