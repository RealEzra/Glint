#![cfg_attr(not(any(target_os = "windows", target_os = "linux", target_os = "macos")), allow(dead_code, unused_imports))]

use serde::{Deserialize, Serialize};
use std::f32::consts::PI;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex};
use tauri::AppHandle;

const FFT_SIZE: usize = 1024;

// 16 log-spaced audible frequency bands for 1024-pt FFT (skipping DC bin 0)
const BAND_RANGES: [(usize, usize); 16] = [
    (1, 2),
    (2, 3),
    (3, 4),
    (4, 6),
    (6, 8),
    (8, 11),
    (11, 15),
    (15, 21),
    (21, 29),
    (29, 40),
    (40, 56),
    (56, 78),
    (78, 108),
    (108, 150),
    (150, 210),
    (210, 300),
];

#[derive(Clone, Debug, Deserialize, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct AudioVisualizerFrame {
    pub bands: Vec<f32>,
    pub bass: f32,
    pub energy: f32,
}

impl AudioVisualizerFrame {
    pub fn zero() -> Self {
        Self {
            bands: vec![0.0; 16],
            bass: 0.0,
            energy: 0.0,
        }
    }
}

/// Hands a frame to the windows and to the lights.
#[cfg(any(target_os = "windows", target_os = "linux", target_os = "macos"))]
fn publish(app: &AppHandle, frame: AudioVisualizerFrame) {
    crate::lights::hear(&frame.bands);
    let _ = tauri::Emitter::emit(app, "audio-visualizer-frame", frame);
}

/// Shared 1024-point FFT + 16-band spectrum analyzer used by all native audio backends.
#[cfg(any(target_os = "windows", target_os = "linux", target_os = "macos"))]
struct SpectrumAnalyzer {
    hann: [f32; FFT_SIZE],
    ring: [f32; FFT_SIZE],
    ring_pos: usize,
    smoothed_bins: [f32; FFT_SIZE / 2],
}

#[cfg(any(target_os = "windows", target_os = "linux", target_os = "macos"))]
impl SpectrumAnalyzer {
    fn new() -> Self {
        let mut hann = [0.0f32; FFT_SIZE];
        for (i, w) in hann.iter_mut().enumerate() {
            *w = 0.5 * (1.0 - (2.0 * PI * (i as f32) / ((FFT_SIZE - 1) as f32)).cos());
        }
        Self {
            hann,
            ring: [0.0f32; FFT_SIZE],
            ring_pos: 0,
            smoothed_bins: [0.0f32; FFT_SIZE / 2],
        }
    }

    #[inline]
    fn push_sample(&mut self, sample: f32) {
        self.ring[self.ring_pos] = sample;
        self.ring_pos = (self.ring_pos + 1) & (FFT_SIZE - 1);
    }

    fn clear_ring(&mut self) {
        self.ring.fill(0.0);
    }

    fn compute_frame(&mut self) -> AudioVisualizerFrame {
        let mut re = [0.0f32; FFT_SIZE];
        let mut im = [0.0f32; FFT_SIZE];
        for i in 0..FFT_SIZE {
            let sample = self.ring[(self.ring_pos + i) & (FFT_SIZE - 1)];
            re[i] = sample * self.hann[i];
        }

        fft_in_place(&mut re, &mut im);

        const MIN_DB: f32 = -66.0;
        const MAX_DB: f32 = -6.0;
        const INV_DB_RANGE: f32 = 1.0 / (MAX_DB - MIN_DB);
        const ATTACK_SMOOTH: f32 = 0.22;
        const RELEASE_SMOOTH: f32 = 0.70;
        const SCALE: f32 = 4.0 / (FFT_SIZE as f32);

        for k in 0..(FFT_SIZE / 2) {
            let mag = (re[k] * re[k] + im[k] * im[k]).sqrt() * SCALE;
            let db = if mag > 1e-9 { 20.0 * mag.log10() } else { MIN_DB };
            let linear = ((db - MIN_DB) * INV_DB_RANGE).clamp(0.0, 1.0);
            let shaped = linear.powf(1.4);
            let alpha = if shaped > self.smoothed_bins[k] {
                ATTACK_SMOOTH
            } else {
                RELEASE_SMOOTH
            };
            self.smoothed_bins[k] = self.smoothed_bins[k] * alpha + shaped * (1.0 - alpha);
        }

        let mut bands = Vec::with_capacity(16);
        for (band_idx, (start, end)) in BAND_RANGES.iter().copied().enumerate() {
            let mut peak = 0.0f32;
            let mut sum = 0.0f32;
            let mut count = 0usize;
            for k in start..end.min(self.smoothed_bins.len()) {
                let v = self.smoothed_bins[k];
                if v > peak {
                    peak = v;
                }
                sum += v;
                count += 1;
            }
            let avg = if count > 0 { sum / (count as f32) } else { 0.0 };
            let tilt = 1.0 + (band_idx as f32 / 15.0) * 0.45;
            let level = ((avg * 0.55 + peak * 0.45) * tilt).min(1.0);
            bands.push(level);
        }

        let bass = (((bands[0] + bands[1] + bands[2]) / 3.0) * 1.15).min(1.0);
        let energy = bands.iter().sum::<f32>() / (bands.len() as f32);

        AudioVisualizerFrame {
            bands,
            bass,
            energy,
        }
    }
}

/// The analyzer's bands expect about 48 kHz. Other devices run at 16 kHz (calls on Bluetooth) to 192 kHz.
#[cfg(any(target_os = "windows", target_os = "macos", test))]
struct Rate {
    average: u32,
    repeat: u32,
    sum: f32,
    count: u32,
}

#[cfg(any(target_os = "windows", target_os = "macos", test))]
impl Rate {
    fn new(sample_rate: f64) -> Self {
        let ratio = if sample_rate > 0.0 { sample_rate / 48_000.0 } else { 1.0 };
        Self { average: ratio.round().max(1.0) as u32, repeat: (1.0 / ratio).round().max(1.0) as u32, sum: 0.0, count: 0 }
    }

    fn convert(&mut self, sample: f32, mut each: impl FnMut(f32)) {
        self.sum += sample;
        self.count += 1;
        if self.count >= self.average {
            let mean = self.sum / self.count as f32;
            (self.sum, self.count) = (0.0, 0);
            for _ in 0..self.repeat {
                each(mean);
            }
        }
    }
}

/// In-place Radix-2 Cooley-Tukey FFT on `re` and `im` of length `FFT_SIZE`.
#[cfg(any(target_os = "windows", target_os = "linux", target_os = "macos"))]
fn fft_in_place(re: &mut [f32; FFT_SIZE], im: &mut [f32; FFT_SIZE]) {
    let mut j = 0usize;
    for i in 1..FFT_SIZE {
        let mut bit = FFT_SIZE >> 1;
        while j & bit != 0 {
            j ^= bit;
            bit >>= 1;
        }
        j ^= bit;
        if i < j {
            re.swap(i, j);
            im.swap(i, j);
        }
    }

    let mut len = 2;
    while len <= FFT_SIZE {
        let half = len >> 1;
        let angle = -2.0 * PI / (len as f32);
        let wlen_re = angle.cos();
        let wlen_im = angle.sin();

        let mut i = 0;
        while i < FFT_SIZE {
            let mut w_re = 1.0f32;
            let mut w_im = 0.0f32;
            for k in 0..half {
                let u_re = re[i + k];
                let u_im = im[i + k];
                let t_re = re[i + k + half] * w_re - im[i + k + half] * w_im;
                let t_im = re[i + k + half] * w_im + im[i + k + half] * w_re;
                re[i + k] = u_re + t_re;
                im[i + k] = u_im + t_im;
                re[i + k + half] = u_re - t_re;
                im[i + k + half] = u_im - t_im;

                let next_w_re = w_re * wlen_re - w_im * wlen_im;
                w_im = w_re * wlen_im + w_im * wlen_re;
                w_re = next_w_re;
            }
            i += len;
        }
        len <<= 1;
    }
}

/// Hands the samples themselves to the Studio, for its meters. Nothing is kept or sent while nobody asks.
#[cfg_attr(target_os = "android", allow(dead_code))]
pub mod samples {
    use std::sync::atomic::{AtomicBool, Ordering};
    use std::sync::Mutex;
    use std::time::{Duration, Instant};
    use tauri::ipc::{Channel, InvokeResponseBody};

    /// The Studio asks again every two seconds, so this ends by itself when its window is gone.
    const PATIENCE: Duration = Duration::from_secs(6);

    struct Listener {
        channel: Channel<InvokeResponseBody>,
        until: Instant,
    }

    static LISTENER: Mutex<Option<Listener>> = Mutex::new(None);
    static WANTED: AtomicBool = AtomicBool::new(false);

    pub fn start(channel: Channel<InvokeResponseBody>) {
        if let Ok(mut listener) = LISTENER.lock() {
            *listener = Some(Listener { channel, until: Instant::now() + PATIENCE });
            WANTED.store(true, Ordering::Relaxed);
        }
    }

    /// False when it ended in the meantime.
    pub fn keep() -> bool {
        let Ok(mut listener) = LISTENER.lock() else { return false };
        match listener.as_mut() {
            Some(listener) => {
                listener.until = Instant::now() + PATIENCE;
                true
            }
            None => false,
        }
    }

    pub fn stop() {
        if let Ok(mut listener) = LISTENER.lock() {
            *listener = None;
            WANTED.store(false, Ordering::Relaxed);
        }
    }

    fn send(block: Vec<u8>) {
        let Ok(mut listener) = LISTENER.lock() else { return };
        let gone = listener
            .as_ref()
            .is_some_and(|l| Instant::now() > l.until || l.channel.send(InvokeResponseBody::Raw(block)).is_err());
        if gone {
            *listener = None;
            WANTED.store(false, Ordering::Relaxed);
        }
    }

    /// Collects stereo samples between two frames of the visualizers.
    pub struct Collector {
        /// The sample rate, then left and right in turns. All of them are 32-bit little-endian floats.
        block: Vec<u8>,
        rate: f32,
    }

    impl Collector {
        pub fn new(rate: f32) -> Self {
            Self { block: Vec::new(), rate }
        }

        #[inline]
        pub fn push(&mut self, (left, right): (f32, f32)) {
            if !WANTED.load(Ordering::Relaxed) {
                return;
            }
            // Half a second at 48 kHz. More means nobody sends them on.
            if self.block.len() > 200_000 {
                self.block.clear();
            }
            if self.block.is_empty() {
                self.block.extend(self.rate.to_le_bytes());
            }
            self.block.extend(left.to_le_bytes());
            self.block.extend(right.to_le_bytes());
        }

        pub fn send(&mut self) {
            if self.block.is_empty() {
                return;
            }
            let room = self.block.len();
            let block = std::mem::replace(&mut self.block, Vec::with_capacity(room));
            if WANTED.load(Ordering::Relaxed) {
                send(block);
            }
        }
    }

    /// Mixes one moment of every channel down to left and right. Channels come in the usual order: front, center,
    /// deep bass (left out, like in any stereo mix), then back and side.
    #[cfg(any(target_os = "windows", test))]
    #[inline]
    pub fn to_stereo(channels: usize, sample: impl Fn(usize) -> f32) -> (f32, f32) {
        const SHARED: f32 = std::f32::consts::FRAC_1_SQRT_2;
        match channels {
            0 => (0.0, 0.0),
            1 => (sample(0), sample(0)),
            2 => (sample(0), sample(1)),
            3 => (sample(0) + SHARED * sample(2), sample(1) + SHARED * sample(2)),
            4 => (sample(0) + SHARED * sample(2), sample(1) + SHARED * sample(3)),
            5 => (sample(0) + SHARED * (sample(2) + sample(3)), sample(1) + SHARED * (sample(2) + sample(4))),
            _ => {
                let center = SHARED * sample(2);
                let (mut left, mut right) = (sample(0) + center, sample(1) + center);
                for c in (4..channels - 1).step_by(2) {
                    left += SHARED * sample(c);
                    right += SHARED * sample(c + 1);
                }
                (left, right)
            }
        }
    }

    #[cfg(test)]
    mod tests {
        use super::*;
        use std::sync::Arc;

        #[test]
        fn mixes_any_speakers_down_to_two() {
            let mix = |samples: &[f32]| to_stereo(samples.len(), |c| samples[c]);
            assert_eq!(mix(&[0.5]), (0.5, 0.5));
            assert_eq!(mix(&[0.5, -0.25]), (0.5, -0.25));
            assert_eq!(mix(&[0.5, 0.25, 0.0, 0.0]), (0.5, 0.25));
            // The deep bass channel is left out
            assert_eq!(mix(&[0.0, 0.0, 0.0, 1.0, 0.0, 0.0]), (0.0, 0.0));
            let (left, right) = mix(&[0.0, 0.0, 1.0, 0.0, 0.0, 0.0, 1.0, 0.0]);
            assert!((left - 1.4142).abs() < 1e-3 && (right - 0.7071).abs() < 1e-3);
        }

        /// One test, because there's only one listener.
        #[test]
        fn sends_samples_only_while_someone_asks() {
            let got = Arc::new(Mutex::new(Vec::<Vec<u8>>::new()));
            let mut collector = Collector::new(48_000.0);
            let mut play = |sample: f32| {
                collector.push((sample, -sample));
                collector.send();
            };
            play(0.1);
            assert!(!keep());

            let seen = Arc::clone(&got);
            start(Channel::new(move |body| {
                if let InvokeResponseBody::Raw(bytes) = body {
                    seen.lock().unwrap().push(bytes);
                }
                Ok(())
            }));
            play(0.5);
            assert!(keep());
            let floats: Vec<f32> = got.lock().unwrap()[0].chunks_exact(4).map(|b| f32::from_le_bytes(b.try_into().unwrap())).collect();
            assert_eq!(floats, [48_000.0, 0.5, -0.5]);

            // The window went away without saying so
            LISTENER.lock().unwrap().as_mut().unwrap().until = Instant::now() - Duration::from_secs(1);
            play(0.6);
            play(0.7);
            assert!(!keep());
            assert!(got.lock().unwrap().len() <= 2);

            start(Channel::new(|_| Ok(())));
            stop();
            assert!(!keep() && !WANTED.load(Ordering::Relaxed));
        }
    }
}

/// Who needs the sound right now. It's captured once for all of them.
#[derive(Clone, Copy, Debug, PartialEq)]
pub enum AudioUser {
    /// The visualizers in Glint's own window.
    Window,
    /// Stream overlays that pulse with the music.
    Overlay,
}

#[derive(Default)]
struct Capture {
    running: Option<Arc<AtomicBool>>,
    users: Vec<AudioUser>,
}

#[derive(Default)]
pub struct VisualizerController {
    capture: Mutex<Capture>,
}

impl VisualizerController {
    /// The sound is only let go when nobody else needs it.
    pub fn stop(&self, user: AudioUser) {
        if let Ok(mut capture) = self.capture.lock() {
            capture.leave(user);
        }
    }

    pub fn start(&self, app: AppHandle, user: AudioUser) -> Result<(), String> {
        #[cfg(any(target_os = "windows", target_os = "linux", target_os = "macos"))]
        {
            // The window starts over, which also helps after the sound stopped. Others join what's running.
            let Some(flag) = self.capture.lock().ok().and_then(|mut c| c.join(user)) else {
                return Ok(());
            };
            let result = platform::spawn_loopback(app, Arc::clone(&flag));
            if let (Err(_), Ok(mut capture)) = (&result, self.capture.lock()) {
                capture.failed(&flag);
            }
            result
        }

        #[cfg(not(any(target_os = "windows", target_os = "linux", target_os = "macos")))]
        {
            let _ = (app, user);
            Err("UNSUPPORTED_PLATFORM".to_string())
        }
    }
}

impl Capture {
    /// Returns a new flag when the capture has to be started.
    fn join(&mut self, user: AudioUser) -> Option<Arc<AtomicBool>> {
        if !self.users.contains(&user) {
            self.users.push(user);
        }
        if self.running.is_some() && user != AudioUser::Window {
            return None;
        }
        self.end();
        let flag = Arc::new(AtomicBool::new(true));
        self.running = Some(Arc::clone(&flag));
        Some(flag)
    }

    fn leave(&mut self, user: AudioUser) {
        self.users.retain(|u| *u != user);
        if self.users.is_empty() {
            self.end();
        }
    }

    /// The next one who needs the sound tries again.
    fn failed(&mut self, flag: &Arc<AtomicBool>) {
        if self.running.as_ref().is_some_and(|running| Arc::ptr_eq(running, flag)) {
            self.end();
        }
    }

    fn end(&mut self) {
        if let Some(flag) = self.running.take() {
            flag.store(false, Ordering::Relaxed);
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn captures_until_nobody_needs_the_sound() {
        let on = |flag: &Arc<AtomicBool>| flag.load(Ordering::Relaxed);
        let mut capture = Capture::default();
        let first = capture.join(AudioUser::Overlay).unwrap();
        // The window starts over, and the overlay goes on with the new capture
        let second = capture.join(AudioUser::Window).unwrap();
        assert!(!on(&first) && on(&second));
        assert!(capture.join(AudioUser::Overlay).is_none());
        capture.leave(AudioUser::Window);
        assert!(on(&second));
        capture.leave(AudioUser::Overlay);
        assert!(!on(&second));

        let failed = capture.join(AudioUser::Overlay).unwrap();
        capture.failed(&failed);
        assert!(capture.join(AudioUser::Overlay).is_some());
    }

    #[test]
    fn keeps_every_device_near_48_khz() {
        let converted = |rate: f64| {
            let (mut rate, mut out) = (Rate::new(rate), 0);
            for _ in 0..960 {
                rate.convert(1.0, |s| {
                    assert_eq!(s, 1.0);
                    out += 1;
                });
            }
            out
        };
        assert_eq!([48_000.0, 44_100.0, 0.0].map(converted), [960; 3]);
        assert_eq!([96_000.0, 192_000.0, 24_000.0, 16_000.0].map(converted), [480, 240, 1920, 2880]);
    }

    #[test]
    fn asks_pw_record_only_for_what_it_knows() {
        let base = ["--format=f32", "--rate=48000", "--channels=2"];
        let args = |help| pw_record_args(help)[3..].join(" ");
        assert_eq!(pw_record_args("")[..3], base);
        assert_eq!(args(""), "--target=@DEFAULT_AUDIO_SINK@ -");
        assert_eq!(args("  -P  --properties     Set node properties"), "-P { stream.capture.sink=true } -");
        assert_eq!(args("  -P  --properties\n  -a, --raw   RAW mode"), "--raw -P { stream.capture.sink=true } -");
    }

    #[cfg(any(target_os = "windows", target_os = "linux", target_os = "macos"))]
    #[test]
    fn a_tone_lands_in_the_same_band_at_every_sample_rate() {
        let loudest = |sample_rate: f64| {
            let (mut rate, mut analyzer) = (Rate::new(sample_rate), SpectrumAnalyzer::new());
            for i in 0..(sample_rate / 10.0) as usize {
                let sample = (std::f64::consts::TAU * 1000.0 * i as f64 / sample_rate).sin() as f32;
                rate.convert(sample, |s| analyzer.push_sample(s));
            }
            let bands = analyzer.compute_frame().bands;
            (0..16).max_by(|a, b| bands[*a].total_cmp(&bands[*b])).unwrap()
        };
        assert_eq!([44_100.0, 96_000.0, 192_000.0].map(loudest), [loudest(48_000.0); 3]);
    }
}

#[cfg(target_os = "windows")]
mod platform {
    use super::samples::{to_stereo, Collector};
    use super::{AudioVisualizerFrame, Rate, SpectrumAnalyzer};
    use std::sync::atomic::{AtomicBool, Ordering};
    use std::sync::{mpsc, Arc};
    use std::time::{Duration, Instant};
    use tauri::{AppHandle, Emitter};
    use windows::core::GUID;
    use windows::Win32::Devices::FunctionDiscovery::PKEY_Device_FriendlyName;
    use windows::Win32::Media::Audio::{
        eConsole, eRender, IAudioCaptureClient, IAudioClient, IMMDevice, IMMDeviceEnumerator,
        MMDeviceEnumerator, AUDCLNT_BUFFERFLAGS_SILENT, AUDCLNT_SHAREMODE_SHARED,
        AUDCLNT_STREAMFLAGS_LOOPBACK, DEVICE_STATE_ACTIVE, WAVEFORMATEX, WAVEFORMATEXTENSIBLE,
    };
    use windows::Win32::System::Com::{
        CoCreateInstance, CoInitializeEx, CoTaskMemFree, CoUninitialize, CLSCTX_ALL,
        COINIT_MULTITHREADED, STGM_READ,
    };

    const WAVE_FORMAT_PCM: u16 = 0x0001;
    const WAVE_FORMAT_IEEE_FLOAT: u16 = 0x0003;
    const WAVE_FORMAT_EXTENSIBLE: u16 = 0xFFFE;
    const KSDATAFORMAT_SUBTYPE_IEEE_FLOAT: GUID =
        GUID::from_u128(0x00000003_0000_0010_8000_00aa00389b71);

    #[derive(Clone, Copy)]
    enum SampleFormat {
        F32,
        I16,
        I32,
    }

    struct ComGuard(bool);
    impl Drop for ComGuard {
        fn drop(&mut self) {
            if self.0 {
                unsafe {
                    CoUninitialize();
                }
            }
        }
    }

    struct MixFormatGuard(*mut WAVEFORMATEX);
    impl Drop for MixFormatGuard {
        fn drop(&mut self) {
            if !self.0.is_null() {
                unsafe {
                    CoTaskMemFree(Some(self.0 as *const _));
                }
            }
        }
    }

    fn detect_sample_format(fmt: *const WAVEFORMATEX) -> Result<(SampleFormat, usize), String> {
        unsafe {
            let base = *fmt;
            let channels = base.nChannels.max(1) as usize;
            let tag = base.wFormatTag;
            let bits = base.wBitsPerSample;

            if tag == WAVE_FORMAT_IEEE_FLOAT && bits == 32 {
                return Ok((SampleFormat::F32, channels));
            }
            if tag == WAVE_FORMAT_EXTENSIBLE && base.cbSize >= 22 {
                let ext = *(fmt as *const WAVEFORMATEXTENSIBLE);
                let sub = ext.SubFormat;
                if sub == KSDATAFORMAT_SUBTYPE_IEEE_FLOAT && bits == 32 {
                    return Ok((SampleFormat::F32, channels));
                }
            }
            if (tag == WAVE_FORMAT_PCM || tag == WAVE_FORMAT_EXTENSIBLE) && bits == 16 {
                return Ok((SampleFormat::I16, channels));
            }
            if (tag == WAVE_FORMAT_PCM || tag == WAVE_FORMAT_EXTENSIBLE) && bits == 32 {
                return Ok((SampleFormat::I32, channels));
            }
            Err(format!(
                "Unsupported WASAPI mix format (tag={}, bits={})",
                tag, bits
            ))
        }
    }

    /// Hands one packet of samples to the visualizers and the Studio.
    fn hear<T: Copy>(
        packet: &[T],
        channels: usize,
        level: impl Fn(T) -> f32,
        rate: &mut Rate,
        analyzer: &mut SpectrumAnalyzer,
        collector: &mut Collector,
    ) {
        for frame in packet.chunks_exact(channels) {
            let sum: f32 = frame.iter().map(|s| level(*s)).sum();
            rate.convert(sum / (channels as f32), |s| analyzer.push_sample(s));
            collector.push(to_stereo(channels, |c| level(frame[c])));
        }
    }

    pub fn spawn_loopback(app: AppHandle, running: Arc<AtomicBool>) -> Result<(), String> {
        let (init_tx, init_rx) = mpsc::channel::<Result<(), String>>();

        std::thread::spawn(move || {
            let init_res = run_wasapi_loop(app.clone(), running, init_tx);
            if let Err(err) = init_res {
                let _ = app.emit("audio-visualizer-error", err);
            }
            super::publish(&app, AudioVisualizerFrame::zero());
        });

        init_rx
            .recv_timeout(Duration::from_secs(3))
            .map_err(|_| "Timed out initializing Windows WASAPI loopback.".to_string())?
    }

    /// How often to look whether the sound goes to another device now.
    const LOOK_EVERY: Duration = Duration::from_millis(500);
    /// Longest wait between two tries after the device is gone. There may be none at all for a while.
    const LONGEST_WAIT: Duration = Duration::from_secs(5);

    /// Where the music plays: the device that Glint's songs were sent to, or else the system's.
    fn wanted_device(enumerator: &IMMDeviceEnumerator) -> windows::core::Result<IMMDevice> {
        match crate::output::listened().and_then(|label| find_device(enumerator, &label)) {
            Some(device) => Ok(device),
            None => unsafe { enumerator.GetDefaultAudioEndpoint(eRender, eConsole) },
        }
    }

    /// The page knows devices by a name that begins with the one Windows has.
    fn find_device(enumerator: &IMMDeviceEnumerator, label: &str) -> Option<IMMDevice> {
        unsafe {
            let all = enumerator.EnumAudioEndpoints(eRender, DEVICE_STATE_ACTIVE).ok()?;
            (0..all.GetCount().ok()?).filter_map(|i| all.Item(i).ok()).find(|device| {
                let name = device.OpenPropertyStore(STGM_READ).and_then(|store| store.GetValue(&PKEY_Device_FriendlyName));
                name.is_ok_and(|name| crate::output::is_named(label, &name.to_string()))
            })
        }
    }

    fn device_id(device: &IMMDevice) -> Option<String> {
        unsafe {
            let id = device.GetId().ok()?;
            let text = id.to_string().ok();
            CoTaskMemFree(Some(id.0 as *const _));
            text
        }
    }

    /// Everything that one device plays. Dropping it ends that.
    struct Loopback {
        audio_client: IAudioClient,
        capture_client: IAudioCaptureClient,
        sample_format: SampleFormat,
        channels: usize,
        sample_rate: u32,
        device: Option<String>,
    }

    impl Drop for Loopback {
        fn drop(&mut self) {
            unsafe {
                let _ = self.audio_client.Stop();
            }
        }
    }

    impl Loopback {
        fn open(enumerator: &IMMDeviceEnumerator) -> Result<Self, String> {
            let device = wanted_device(enumerator).map_err(|e| format!("No default audio output device found: {e}"))?;
            unsafe {
                let audio_client: IAudioClient = device
                    .Activate(CLSCTX_ALL, None)
                    .map_err(|e| format!("Failed to activate WASAPI audio client: {e}"))?;

                let mix_ptr = audio_client
                    .GetMixFormat()
                    .map_err(|e| format!("Failed to query audio mix format: {e}"))?;
                let _mix_guard = MixFormatGuard(mix_ptr);

                let (sample_format, channels) = detect_sample_format(mix_ptr)?;
                let sample_rate = (*mix_ptr).nSamplesPerSec;

                audio_client
                    .Initialize(
                        AUDCLNT_SHAREMODE_SHARED,
                        AUDCLNT_STREAMFLAGS_LOOPBACK,
                        1_000_000,
                        0,
                        mix_ptr,
                        None,
                    )
                    .map_err(|e| format!("Failed to initialize WASAPI loopback: {e}"))?;

                let capture_client: IAudioCaptureClient = audio_client
                    .GetService()
                    .map_err(|e| format!("Failed to get WASAPI capture client: {e}"))?;

                audio_client
                    .Start()
                    .map_err(|e| format!("Failed to start WASAPI loopback: {e}"))?;

                Ok(Self { audio_client, capture_client, sample_format, channels, sample_rate, device: device_id(&device) })
            }
        }

        /// Whether the sound goes somewhere else now, like to headphones. While Windows doesn't say, it doesn't.
        fn is_old(&self, enumerator: &IMMDeviceEnumerator) -> bool {
            wanted_device(enumerator).ok().and_then(|d| device_id(&d)).is_some_and(|now| self.device.as_ref() != Some(&now))
        }

        /// Takes what was played since the last time. Returns whether there was sound. Fails when the device is gone,
        /// or when its settings changed.
        fn read(&self, rate: &mut Rate, analyzer: &mut SpectrumAnalyzer, collector: &mut Collector) -> windows::core::Result<bool> {
            let mut got_audio = false;
            unsafe {
                while self.capture_client.GetNextPacketSize()? != 0 {
                    let mut data_ptr = std::ptr::null_mut();
                    let mut num_frames = 0u32;
                    let mut flags = 0u32;
                    self.capture_client.GetBuffer(&mut data_ptr, &mut num_frames, &mut flags, None, None)?;

                    let is_silent =
                        (flags & (AUDCLNT_BUFFERFLAGS_SILENT.0 as u32)) != 0 || data_ptr.is_null();
                    let frames = num_frames as usize;

                    if is_silent {
                        for _ in 0..frames {
                            rate.convert(0.0, |s| analyzer.push_sample(s));
                            collector.push((0.0, 0.0));
                        }
                    } else {
                        got_audio = true;
                        let count = frames * self.channels;
                        match self.sample_format {
                            SampleFormat::F32 => {
                                let packet = std::slice::from_raw_parts(data_ptr as *const f32, count);
                                hear(packet, self.channels, |s| s, rate, analyzer, collector);
                            }
                            SampleFormat::I16 => {
                                let packet = std::slice::from_raw_parts(data_ptr as *const i16, count);
                                hear(packet, self.channels, |s| (s as f32) / 32768.0, rate, analyzer, collector);
                            }
                            SampleFormat::I32 => {
                                let packet = std::slice::from_raw_parts(data_ptr as *const i32, count);
                                hear(packet, self.channels, |s| (s as f32) / 2_147_483_648.0, rate, analyzer, collector);
                            }
                        }
                    }

                    self.capture_client.ReleaseBuffer(num_frames)?;
                }
            }
            Ok(got_audio)
        }
    }

    fn run_wasapi_loop(
        app: AppHandle,
        running: Arc<AtomicBool>,
        init_tx: mpsc::Sender<Result<(), String>>,
    ) -> Result<(), String> {
        let co_hr = unsafe { CoInitializeEx(None, COINIT_MULTITHREADED) };
        let _com_guard = ComGuard(co_hr.is_ok());

        let setup = unsafe { CoCreateInstance::<_, IMMDeviceEnumerator>(&MMDeviceEnumerator, None, CLSCTX_ALL) }
            .map_err(|e| format!("WASAPI enumerator failed: {e}"))
            .and_then(|enumerator| Loopback::open(&enumerator).map(|loopback| (enumerator, loopback)));
        let (enumerator, loopback) = match setup {
            Ok(v) => {
                let _ = init_tx.send(Ok(()));
                v
            }
            Err(e) => {
                let _ = init_tx.send(Err(e.clone()));
                return Err(e);
            }
        };

        let mut rate = Rate::new(loopback.sample_rate.into());
        let mut collector = Collector::new(loopback.sample_rate as f32);
        // Empty while there's no device
        let mut loopback = Some(loopback);
        let mut analyzer = SpectrumAnalyzer::new();
        let mut last_packet_at = Instant::now();
        let mut last_emit_at = Instant::now();
        let mut look_at = Instant::now() + LOOK_EVERY;
        let mut wait = LOOK_EVERY;

        while running.load(Ordering::Relaxed) {
            let heard = loopback.as_ref().map(|l| l.read(&mut rate, &mut analyzer, &mut collector));

            let now = Instant::now();
            if matches!(heard, Some(Ok(true))) {
                last_packet_at = now;
            } else if now.duration_since(last_packet_at) > Duration::from_millis(80) {
                analyzer.clear_ring();
            }

            if now.duration_since(last_emit_at) >= Duration::from_millis(30) {
                last_emit_at = now;
                super::publish(&app, analyzer.compute_frame());
                collector.send();
            }

            if matches!(heard, Some(Err(_))) {
                loopback = None;
                look_at = now + wait;
            }
            if now >= look_at {
                look_at = now + LOOK_EVERY;
                if loopback.as_ref().is_none_or(|l| l.is_old(&enumerator)) {
                    loopback = Loopback::open(&enumerator).ok();
                    if let Some(new) = &loopback {
                        rate = Rate::new(new.sample_rate.into());
                        collector = Collector::new(new.sample_rate as f32);
                    }
                    // Grows as long as it fails, and also when a new one stops right away
                    look_at = now + wait;
                    wait = (wait * 2).min(LONGEST_WAIT);
                } else {
                    wait = LOOK_EVERY;
                }
            }

            std::thread::sleep(Duration::from_millis(12));
        }

        Ok(())
    }

    #[cfg(test)]
    mod tests {
        use super::*;

        /// Listens to the speakers of this computer for a moment, twice:
        /// `cargo test --lib listens_again -- --ignored --nocapture`
        #[test]
        #[ignore]
        fn listens_again() {
            let _com = ComGuard(unsafe { CoInitializeEx(None, COINIT_MULTITHREADED) }.is_ok());
            let enumerator: IMMDeviceEnumerator = unsafe { CoCreateInstance(&MMDeviceEnumerator, None, CLSCTX_ALL) }.unwrap();
            for _ in 0..2 {
                let mut loopback = Loopback::open(&enumerator).unwrap();
                let (mut rate, mut analyzer) = (Rate::new(loopback.sample_rate.into()), SpectrumAnalyzer::new());
                let mut collector = Collector::new(loopback.sample_rate as f32);
                std::thread::sleep(Duration::from_millis(300));
                println!("{} Hz, sound: {:?}", loopback.sample_rate, loopback.read(&mut rate, &mut analyzer, &mut collector));
                assert!(loopback.device.is_some() && !loopback.is_old(&enumerator));
                loopback.device = Some("other".into());
                assert!(loopback.is_old(&enumerator));
            }
        }

        /// Looks up each speaker of this computer the way the page names it:
        /// `cargo test --lib finds_every_speaker -- --ignored`
        #[test]
        #[ignore]
        fn finds_every_speaker_by_its_name() {
            let _com = ComGuard(unsafe { CoInitializeEx(None, COINIT_MULTITHREADED) }.is_ok());
            unsafe {
                let enumerator: IMMDeviceEnumerator = CoCreateInstance(&MMDeviceEnumerator, None, CLSCTX_ALL).unwrap();
                let all = enumerator.EnumAudioEndpoints(eRender, DEVICE_STATE_ACTIVE).unwrap();
                for i in 0..all.GetCount().unwrap() {
                    let device = all.Item(i).unwrap();
                    let name = device.OpenPropertyStore(STGM_READ).unwrap().GetValue(&PKEY_Device_FriendlyName).unwrap().to_string();
                    let found = find_device(&enumerator, &format!("{name} (Bluetooth)")).unwrap();
                    assert_eq!(device_id(&found), device_id(&device));
                }
                assert!(find_device(&enumerator, "No such speaker").is_none());
            }
        }
    }
}

#[cfg(target_os = "macos")]
#[path = "audio_macos.rs"]
mod platform;

/// What this version of `pw-record` needs to send plain samples of what's playing. Since PipeWire 1.4 it wraps them
/// in a file format unless it's told not to, and older versions stop at options that they don't know.
#[cfg(any(target_os = "linux", test))]
fn pw_record_args(help: &str) -> Vec<&'static str> {
    let mut args = vec!["--format=f32", "--rate=48000", "--channels=2"];
    if help.contains("--raw") {
        args.push("--raw");
    }
    if help.contains("--properties") {
        // The speakers, not a microphone
        args.extend(["-P", "{ stream.capture.sink=true }"]);
    } else {
        args.push("--target=@DEFAULT_AUDIO_SINK@");
    }
    args.push("-");
    args
}

#[cfg(target_os = "linux")]
mod platform {
    use super::samples::Collector;
    use super::{AudioVisualizerFrame, SpectrumAnalyzer};
    use std::io::Read;
    use std::process::{Child, Command, Stdio};
    use std::sync::atomic::{AtomicBool, Ordering};
    use std::sync::{mpsc, Arc};
    use std::time::{Duration, Instant};
    use tauri::{AppHandle, Emitter};

    fn spawn_monitor_process() -> Result<Child, String> {
        // parec works on both PulseAudio and PipeWire (via pipewire-pulse)
        if let Ok(child) = Command::new("parec")
            .args([
                "--device=@DEFAULT_MONITOR@",
                "--format=float32le",
                "--rate=48000",
                "--channels=2",
                "--latency-msec=25",
            ])
            .stdout(Stdio::piped())
            .stderr(Stdio::null())
            .spawn()
        {
            return Ok(child);
        }

        // Fallback to native PipeWire pw-record when pipewire-pulse / parec is unavailable
        let help = Command::new("pw-record").arg("--help").stderr(Stdio::null()).output().map(|out| String::from_utf8_lossy(&out.stdout).into_owned());
        if let Ok(child) = Command::new("pw-record")
            .args(super::pw_record_args(&help.unwrap_or_default()))
            .stdout(Stdio::piped())
            .stderr(Stdio::null())
            .spawn()
        {
            return Ok(child);
        }

        Err("UNSUPPORTED_PLATFORM".to_string())
    }

    pub fn spawn_loopback(app: AppHandle, running: Arc<AtomicBool>) -> Result<(), String> {
        let child = spawn_monitor_process()?;
        std::thread::spawn(move || {
            let result = listen(child, &running, |frame| super::publish(&app, frame));
            // Turned off in the meantime means nobody is waiting for this
            if let (Err(e), true) = (result, running.load(Ordering::Relaxed)) {
                let _ = app.emit("audio-visualizer-error", e);
            }
            super::publish(&app, AudioVisualizerFrame::zero());
        });
        Ok(())
    }

    /// Goes on until it's turned off, or fails when the program ends by itself.
    fn listen(mut child: Child, running: &AtomicBool, mut show: impl FnMut(AudioVisualizerFrame)) -> Result<(), &'static str> {
        const ENDED: &str = "Glint can't hear this computer's sound anymore. Turn it on again.";
        // Without sound, a read can wait forever. On its own thread that doesn't hold up the rest.
        let (blocks, inbox) = mpsc::sync_channel::<Vec<u8>>(64);
        let mut stdout = child.stdout.take().ok_or(ENDED)?;
        std::thread::spawn(move || {
            let mut buf = [0u8; 4096]; // 512 stereo f32 frames (~10.6ms at 48kHz)
            while let Ok(n @ 1..) = stdout.read(&mut buf) {
                if blocks.send(buf[..n].to_vec()).is_err() {
                    break;
                }
            }
        });

        let mut analyzer = SpectrumAnalyzer::new();
        let mut collector = Collector::new(48_000.0);
        // A read can end in the middle of a frame. The rest waits here.
        let mut waiting: Vec<u8> = Vec::new();
        let mut last_packet_at = Instant::now();
        let mut last_emit_at = Instant::now();
        let mut result = Ok(());

        while running.load(Ordering::Relaxed) {
            match inbox.recv_timeout(Duration::from_millis(12)) {
                Ok(block) => {
                    last_packet_at = Instant::now();
                    waiting.extend(block);
                    let whole = waiting.len() - waiting.len() % 8;
                    for frame in waiting[..whole].chunks_exact(8) {
                        let left = f32::from_le_bytes([frame[0], frame[1], frame[2], frame[3]]);
                        let right = f32::from_le_bytes([frame[4], frame[5], frame[6], frame[7]]);
                        if left.is_finite() && right.is_finite() {
                            analyzer.push_sample((left + right) / 2.0);
                            collector.push((left, right));
                        }
                    }
                    waiting.drain(..whole);
                }
                Err(mpsc::RecvTimeoutError::Timeout) => {
                    if last_packet_at.elapsed() > Duration::from_millis(80) {
                        analyzer.clear_ring();
                    }
                }
                Err(mpsc::RecvTimeoutError::Disconnected) => {
                    result = Err(ENDED);
                    break;
                }
            }
            if last_emit_at.elapsed() >= Duration::from_millis(30) {
                last_emit_at = Instant::now();
                show(analyzer.compute_frame());
                collector.send();
            }
        }

        // This also ends the read
        let _ = child.kill();
        let _ = child.wait();
        result
    }

    #[cfg(test)]
    mod tests {
        use super::*;

        fn hears(script: &str, running: &AtomicBool, stop_after: Duration) -> (Vec<f32>, Result<(), &'static str>, Duration) {
            let child = Command::new("sh").args(["-c", script]).stdout(Stdio::piped()).spawn().unwrap();
            let (start, mut seen) = (Instant::now(), vec![]);
            let result = listen(child, running, |frame| {
                seen.push(frame.energy);
                running.store(start.elapsed() < stop_after, Ordering::Relaxed);
            });
            (seen, result, start.elapsed())
        }

        #[test]
        fn silence_calms_down_and_can_be_turned_off() {
            // A tenth of a second of noise, then nothing at all
            let (seen, result, took) = hears("head -c 38400 /dev/zero | tr '\\0' '>'; exec sleep 20", &AtomicBool::new(true), Duration::from_secs(2));
            assert!(result.is_ok() && took < Duration::from_secs(3), "{took:?}");
            assert!(seen.iter().any(|e| *e > 0.01) && *seen.last().unwrap() < 0.001, "{seen:?}");
        }

        #[test]
        fn says_when_the_program_ends() {
            let (_, result, took) = hears("exit 1", &AtomicBool::new(true), Duration::from_secs(5));
            assert!(result.is_err() && took < Duration::from_secs(3));
        }
    }
}
