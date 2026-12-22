#![cfg_attr(not(any(target_os = "windows", target_os = "linux")), allow(dead_code, unused_imports))]

use serde::Serialize;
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

#[derive(Clone, Debug, Serialize)]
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

/// Shared 1024-point FFT + 16-band spectrum analyzer used by all native audio backends.
#[cfg(any(target_os = "windows", target_os = "linux"))]
struct SpectrumAnalyzer {
    hann: [f32; FFT_SIZE],
    ring: [f32; FFT_SIZE],
    ring_pos: usize,
    smoothed_bins: [f32; FFT_SIZE / 2],
}

#[cfg(any(target_os = "windows", target_os = "linux"))]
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

/// In-place Radix-2 Cooley-Tukey FFT on `re` and `im` of length `FFT_SIZE`.
#[cfg(any(target_os = "windows", target_os = "linux"))]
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

pub struct VisualizerController {
    running: Mutex<Option<Arc<AtomicBool>>>,
}

impl Default for VisualizerController {
    fn default() -> Self {
        Self {
            running: Mutex::new(None),
        }
    }
}

impl VisualizerController {
    pub fn stop(&self) {
        if let Ok(mut guard) = self.running.lock() {
            if let Some(flag) = guard.take() {
                flag.store(false, Ordering::Relaxed);
            }
        }
    }

    pub fn start(&self, app: AppHandle) -> Result<(), String> {
        self.stop();

        #[cfg(any(target_os = "windows", target_os = "linux"))]
        {
            let flag = Arc::new(AtomicBool::new(true));
            if let Ok(mut guard) = self.running.lock() {
                *guard = Some(Arc::clone(&flag));
            }
            platform::spawn_loopback(app, flag)
        }

        #[cfg(not(any(target_os = "windows", target_os = "linux")))]
        {
            let _ = app;
            Err("UNSUPPORTED_PLATFORM".to_string())
        }
    }
}

#[cfg(target_os = "windows")]
mod platform {
    use super::{AudioVisualizerFrame, SpectrumAnalyzer};
    use std::sync::atomic::{AtomicBool, Ordering};
    use std::sync::{mpsc, Arc};
    use std::time::{Duration, Instant};
    use tauri::{AppHandle, Emitter};
    use windows::core::GUID;
    use windows::Win32::Media::Audio::{
        eConsole, eRender, IAudioCaptureClient, IAudioClient, IMMDeviceEnumerator,
        MMDeviceEnumerator, AUDCLNT_BUFFERFLAGS_SILENT, AUDCLNT_SHAREMODE_SHARED,
        AUDCLNT_STREAMFLAGS_LOOPBACK, WAVEFORMATEX, WAVEFORMATEXTENSIBLE,
    };
    use windows::Win32::System::Com::{
        CoCreateInstance, CoInitializeEx, CoTaskMemFree, CoUninitialize, CLSCTX_ALL,
        COINIT_MULTITHREADED,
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

    pub fn spawn_loopback(app: AppHandle, running: Arc<AtomicBool>) -> Result<(), String> {
        let (init_tx, init_rx) = mpsc::channel::<Result<(), String>>();

        std::thread::spawn(move || {
            let init_res = run_wasapi_loop(app.clone(), running, init_tx);
            if let Err(err) = init_res {
                let _ = app.emit("audio-visualizer-error", err);
            }
            let _ = app.emit("audio-visualizer-frame", AudioVisualizerFrame::zero());
        });

        init_rx
            .recv_timeout(Duration::from_secs(3))
            .map_err(|_| "Timed out initializing Windows WASAPI loopback.".to_string())?
    }

    fn run_wasapi_loop(
        app: AppHandle,
        running: Arc<AtomicBool>,
        init_tx: mpsc::Sender<Result<(), String>>,
    ) -> Result<(), String> {
        let co_hr = unsafe { CoInitializeEx(None, COINIT_MULTITHREADED) };
        let _com_guard = ComGuard(co_hr.is_ok());

        let setup = (|| -> Result<(IAudioClient, IAudioCaptureClient, SampleFormat, usize), String> {
            unsafe {
                let enumerator: IMMDeviceEnumerator =
                    CoCreateInstance(&MMDeviceEnumerator, None, CLSCTX_ALL)
                        .map_err(|e| format!("WASAPI enumerator failed: {e}"))?;

                let device = enumerator
                    .GetDefaultAudioEndpoint(eRender, eConsole)
                    .map_err(|e| format!("No default audio output device found: {e}"))?;

                let audio_client: IAudioClient = device
                    .Activate(CLSCTX_ALL, None)
                    .map_err(|e| format!("Failed to activate WASAPI audio client: {e}"))?;

                let mix_ptr = audio_client
                    .GetMixFormat()
                    .map_err(|e| format!("Failed to query audio mix format: {e}"))?;
                let _mix_guard = MixFormatGuard(mix_ptr);

                let (sample_format, channels) = detect_sample_format(mix_ptr)?;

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

                Ok((audio_client, capture_client, sample_format, channels))
            }
        })();

        let (audio_client, capture_client, sample_format, channels) = match setup {
            Ok(v) => {
                let _ = init_tx.send(Ok(()));
                v
            }
            Err(e) => {
                let _ = init_tx.send(Err(e.clone()));
                return Err(e);
            }
        };

        let mut analyzer = SpectrumAnalyzer::new();
        let mut last_packet_at = Instant::now();
        let mut last_emit_at = Instant::now();

        while running.load(Ordering::Relaxed) {
            let mut got_audio = false;

            unsafe {
                while let Ok(packet_frames) = capture_client.GetNextPacketSize() {
                    if packet_frames == 0 {
                        break;
                    }
                    let mut data_ptr = std::ptr::null_mut();
                    let mut num_frames = 0u32;
                    let mut flags = 0u32;

                    if capture_client
                        .GetBuffer(&mut data_ptr, &mut num_frames, &mut flags, None, None)
                        .is_err()
                    {
                        break;
                    }

                    let is_silent =
                        (flags & (AUDCLNT_BUFFERFLAGS_SILENT.0 as u32)) != 0 || data_ptr.is_null();
                    let frames = num_frames as usize;

                    if is_silent {
                        for _ in 0..frames {
                            analyzer.push_sample(0.0);
                        }
                    } else {
                        got_audio = true;
                        match sample_format {
                            SampleFormat::F32 => {
                                let slice = std::slice::from_raw_parts(
                                    data_ptr as *const f32,
                                    frames * channels,
                                );
                                for f in 0..frames {
                                    let mut sum = 0.0f32;
                                    let base = f * channels;
                                    for c in 0..channels {
                                        sum += slice[base + c];
                                    }
                                    analyzer.push_sample(sum / (channels as f32));
                                }
                            }
                            SampleFormat::I16 => {
                                let slice = std::slice::from_raw_parts(
                                    data_ptr as *const i16,
                                    frames * channels,
                                );
                                for f in 0..frames {
                                    let mut sum = 0.0f32;
                                    let base = f * channels;
                                    for c in 0..channels {
                                        sum += (slice[base + c] as f32) / 32768.0;
                                    }
                                    analyzer.push_sample(sum / (channels as f32));
                                }
                            }
                            SampleFormat::I32 => {
                                let slice = std::slice::from_raw_parts(
                                    data_ptr as *const i32,
                                    frames * channels,
                                );
                                for f in 0..frames {
                                    let mut sum = 0.0f32;
                                    let base = f * channels;
                                    for c in 0..channels {
                                        sum += (slice[base + c] as f32) / 2_147_483_648.0;
                                    }
                                    analyzer.push_sample(sum / (channels as f32));
                                }
                            }
                        }
                    }

                    let _ = capture_client.ReleaseBuffer(num_frames);
                }
            }

            let now = Instant::now();
            if got_audio {
                last_packet_at = now;
            } else if now.duration_since(last_packet_at) > Duration::from_millis(80) {
                analyzer.clear_ring();
            }

            if now.duration_since(last_emit_at) >= Duration::from_millis(30) {
                last_emit_at = now;
                let _ = app.emit("audio-visualizer-frame", analyzer.compute_frame());
            }

            std::thread::sleep(Duration::from_millis(12));
        }

        unsafe {
            let _ = audio_client.Stop();
        }

        Ok(())
    }
}

#[cfg(target_os = "linux")]
mod platform {
    use super::{AudioVisualizerFrame, SpectrumAnalyzer};
    use std::io::Read;
    use std::process::{Child, Command, Stdio};
    use std::sync::atomic::{AtomicBool, Ordering};
    use std::sync::Arc;
    use std::time::{Duration, Instant};
    use tauri::{AppHandle, Emitter};

    fn spawn_monitor_process() -> Result<Child, String> {
        // parec works on both PulseAudio and PipeWire (via pipewire-pulse)
        if let Ok(child) = Command::new("parec")
            .args([
                "--device=@DEFAULT_MONITOR@",
                "--format=float32le",
                "--rate=48000",
                "--channels=1",
                "--latency-msec=25",
            ])
            .stdout(Stdio::piped())
            .stderr(Stdio::null())
            .spawn()
        {
            return Ok(child);
        }

        // Fallback to native PipeWire pw-record when pipewire-pulse / parec is unavailable
        if let Ok(child) = Command::new("pw-record")
            .args([
                "--target=@DEFAULT_AUDIO_SINK@",
                "--format=f32",
                "--rate=48000",
                "--channels=1",
                "-",
            ])
            .stdout(Stdio::piped())
            .stderr(Stdio::null())
            .spawn()
        {
            return Ok(child);
        }

        Err("UNSUPPORTED_PLATFORM".to_string())
    }

    pub fn spawn_loopback(app: AppHandle, running: Arc<AtomicBool>) -> Result<(), String> {
        let mut child = spawn_monitor_process()?;
        let mut stdout = child
            .stdout
            .take()
            .ok_or_else(|| "Failed to open Linux audio monitor stream.".to_string())?;

        std::thread::spawn(move || {
            let mut analyzer = SpectrumAnalyzer::new();
            let mut buf = [0u8; 2048]; // 512 f32 samples (~10.6ms at 48kHz)
            let mut last_emit_at = Instant::now();

            while running.load(Ordering::Relaxed) {
                match stdout.read(&mut buf) {
                    Ok(0) => break,
                    Ok(n) => {
                        let sample_count = n / 4;
                        for i in 0..sample_count {
                            let bytes = [buf[i * 4], buf[i * 4 + 1], buf[i * 4 + 2], buf[i * 4 + 3]];
                            let sample = f32::from_le_bytes(bytes);
                            if sample.is_finite() {
                                analyzer.push_sample(sample);
                            }
                        }
                        let now = Instant::now();
                        if now.duration_since(last_emit_at) >= Duration::from_millis(30) {
                            last_emit_at = now;
                            let _ = app.emit("audio-visualizer-frame", analyzer.compute_frame());
                        }
                    }
                    Err(_) => break,
                }
            }

            let _ = child.kill();
            let _ = child.wait();
            let _ = app.emit("audio-visualizer-frame", AudioVisualizerFrame::zero());
        });

        Ok(())
    }
}
