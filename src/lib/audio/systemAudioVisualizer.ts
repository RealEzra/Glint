import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { create } from "zustand";
import { hearLevels, stopHearing } from "@/lib/audio/beatSync";
import { androidFftToBands, decodeAndroidFrame } from "@/lib/audio/androidFft";
import { getAndroidBridge, isAndroidRuntime, isDemoMode, isTauriRuntime } from "@/lib/runtime";
import { useAppStore } from "@/store/appStore";

function getEqBandGain(bandIdx: number, totalBands: number, eqBands: number[]): number {
  if (eqBands.length !== 5 || totalBands <= 1) return 1;
  const pos = (bandIdx / (totalBands - 1)) * 4;
  const lo = Math.floor(pos);
  const hi = Math.min(4, lo + 1);
  const frac = pos - lo;
  return eqBands[lo] * (1 - frac) + eqBands[hi] * frac;
}

export interface AudioVisualizerFrame {
  bands: number[]; // 16 normalized bands (0..1)
  bass: number;    // 0..1
  energy: number;  // 0..1
}

type FrameListener = (frame: AudioVisualizerFrame) => void;

const listeners = new Set<FrameListener>();

export function subscribeAudioFrame(fn: FrameListener): () => void {
  listeners.add(fn);
  return () => {
    listeners.delete(fn);
  };
}

let audioCtx: AudioContext | null = null;
let analyser: AnalyserNode | null = null;
let mediaStream: MediaStream | null = null;
let rafId = 0;
let lastEmitAt = 0;
let nativeFrameUnlisten: (() => void) | null = null;
let nativeErrorUnlisten: (() => void) | null = null;
let usingNativeLoopback = false;

// 16 log-spaced bin ranges for fftSize=256 (128 frequency bins)
const BAND_RANGES: [number, number][] = [
  [0, 1],
  [1, 2],
  [2, 3],
  [3, 4],
  [4, 6],
  [6, 8],
  [8, 11],
  [11, 15],
  [15, 20],
  [20, 26],
  [26, 34],
  [34, 44],
  [44, 56],
  [56, 72],
  [72, 94],
  [94, 120],
];

/** How much longer the sound for the beat is than the 256 samples for the picture. */
const BEAT_DETAIL = 8;

/** Asks for the permission Android requires to read playing audio, and waits for the answer. */
async function ensureAndroidAudioPermission(): Promise<boolean> {
  const bridge = getAndroidBridge();
  if (!bridge?.getAudioPermissionState || !bridge.requestAudioPermission) return false;
  if (bridge.getAudioPermissionState() === "granted") return true;
  bridge.requestAudioPermission();
  while (bridge.getAudioPermissionState() === "pending") {
    await new Promise((resolve) => window.setTimeout(resolve, 200));
  }
  return bridge.getAudioPermissionState() === "granted";
}

interface AudioVisualizerStore {
  active: boolean;
  error: string | null;
  sensitivity: number; // 0.5 .. 2.0
  start: () => Promise<void>;
  stop: () => void;
  setSensitivity: (val: number) => void;
}

function cleanupAudio() {
  if (nativeFrameUnlisten) {
    nativeFrameUnlisten();
    nativeFrameUnlisten = null;
  }
  if (nativeErrorUnlisten) {
    nativeErrorUnlisten();
    nativeErrorUnlisten = null;
  }
  if (usingNativeLoopback && isTauriRuntime()) {
    usingNativeLoopback = false;
    invoke("stop_audio_visualizer").catch(() => {});
  }
  getAndroidBridge()?.stopAudioVisualizer?.();
  if (rafId) {
    window.cancelAnimationFrame(rafId);
    rafId = 0;
  }
  if (mediaStream) {
    for (const track of mediaStream.getTracks()) track.stop();
    mediaStream = null;
  }
  if (audioCtx) {
    audioCtx.close().catch(() => {});
    audioCtx = null;
  }
  analyser = null;
  stopHearing();
  const zeroFrame: AudioVisualizerFrame = {
    bands: new Array(16).fill(0),
    bass: 0,
    energy: 0,
  };
  for (const fn of listeners) fn(zeroFrame);
}

export const useAudioVisualizerStore = create<AudioVisualizerStore>((set, get) => ({
  active: false,
  error: null,
  sensitivity: 1.15,

  setSensitivity: (val) =>
    set({ sensitivity: Math.max(0.5, Math.min(2.2, val)) }),

  stop: () => {
    cleanupAudio();
    set({ active: false, error: null });
  },

  start: async () => {
    cleanupAudio();
    set({ error: null });

    // Simulated rhythmic beat-reactive FFT when running in Web Demo Mode
    if (isDemoMode()) {
      let startMs = performance.now();
      const tickDemo = (now: number) => {
        rafId = window.requestAnimationFrame(tickDemo);
        if (now - lastEmitAt < 32) return;
        lastEmitAt = now;
        const sec = (now - startMs) / 1000;
        const sens = get().sensitivity;
        const eqBands = useAppStore.getState().eqBands;
        // 118 BPM punchy rhythmic kick + melodic mid/treble shimmer
        const beatPhase = (sec * (118 / 60)) % 1;
        const kick = Math.pow(Math.max(0, 1 - beatPhase * 2.8), 2.2);
        const snarePhase = ((sec * (118 / 60)) + 0.5) % 1;
        const snare = Math.pow(Math.max(0, 1 - snarePhase * 3.6), 2.4) * 0.65;
        const heard = Array.from({ length: 16 }, (_, i) => {
          const u = i / 15;
          const low = (1 - u) * (0.28 + kick * 0.72);
          const mid = Math.sin(u * Math.PI) * (0.22 + snare * 0.55 + Math.sin(sec * 3.4 + i * 0.7) * 0.14);
          const high = u * (0.14 + Math.abs(Math.sin(sec * 7.2 + i * 1.15)) * 0.36);
          return (low + mid + high) * 0.62;
        });
        hearLevels(heard, now);
        const bands = heard.map((v, i) => Math.min(1, Math.max(0.03, v * sens * getEqBandGain(i, 16, eqBands))));
        const bass = Math.min(1, ((bands[0] + bands[1] + bands[2]) / 3) * 1.18);
        const energy = bands.reduce((a, b) => a + b, 0) / 16;
        const frame: AudioVisualizerFrame = { bands, bass, energy };
        for (const fn of listeners) fn(frame);
      };
      startMs = performance.now();
      rafId = window.requestAnimationFrame(tickDemo);
      set({ active: true, error: null });
      return;
    }

    if (isAndroidRuntime()) {
      const bridge = getAndroidBridge();
      if (!(await ensureAndroidAudioPermission())) {
        set({
          active: false,
          error:
            "Glint needs Android's microphone permission to read playing audio. It never records from the microphone. If no prompt appears, allow it in Android's app settings.",
        });
        return;
      }
      if (!bridge?.startAudioVisualizer?.() || !bridge.readAudioVisualizerFrame) {
        set({ active: false, error: "This device doesn't let apps read playing audio." });
        return;
      }

      let smoothed = new Array<number>(16).fill(0);
      const tickAndroid = (now: number) => {
        rafId = window.requestAnimationFrame(tickAndroid);
        if (now - lastEmitAt < 32) return;
        lastEmitAt = now;
        const decoded = decodeAndroidFrame(bridge.readAudioVisualizerFrame!());
        const levels = decoded
          ? androidFftToBands(decoded.fft, decoded.sampleRateHz)
          : new Array<number>(16).fill(0);
        hearLevels(levels, now);
        // Rise quickly, fall slowly
        smoothed = smoothed.map((prev, i) => {
          const keep = levels[i] > prev ? 0.22 : 0.7;
          return prev * keep + levels[i] * (1 - keep);
        });
        const sens = get().sensitivity;
        const eqBands = useAppStore.getState().eqBands;
        const bands = smoothed.map((v, i) =>
          v <= 0.001 ? 0 : Math.min(1, Math.tanh(v * sens * getEqBandGain(i, 16, eqBands) * 1.25))
        );
        const bass = Math.min(1, ((bands[0] + bands[1] + bands[2]) / 3) * 1.15);
        const energy = bands.reduce((a, b) => a + b, 0) / bands.length;
        for (const fn of listeners) fn({ bands, bass, energy });
      };
      rafId = window.requestAnimationFrame(tickAndroid);
      set({ active: true, error: null });
      return;
    }

    // Use native desktop audio loopback when running in the Tauri runtime
    if (isTauriRuntime()) {
      try {
        nativeFrameUnlisten = await listen<AudioVisualizerFrame>(
          "audio-visualizer-frame",
          (event) => {
            const raw = event.payload;
            hearLevels(raw.bands, performance.now());
            const sens = get().sensitivity;
            const eqBands = useAppStore.getState().eqBands;
            const total = raw.bands.length;
            const bands = raw.bands.map((v, idx) => {
              if (v <= 0.001) return 0;
              const eqGain = getEqBandGain(idx, total, eqBands);
              return Math.min(1, Math.tanh(v * sens * eqGain * 1.25));
            });
            const bass = Math.min(1, ((bands[0] + bands[1] + bands[2]) / 3) * 1.15);
            const energy = bands.reduce((a, b) => a + b, 0) / (bands.length || 1);
            const frame: AudioVisualizerFrame = { bands, bass, energy };
            for (const fn of listeners) fn(frame);
          }
        );

        nativeErrorUnlisten = await listen<string>("audio-visualizer-error", (event) => {
          cleanupAudio();
          set({ active: false, error: event.payload || "Native audio loopback stopped." });
        });

        await invoke("start_audio_visualizer");
        usingNativeLoopback = true;
        set({ active: true, error: null });
        return;
      } catch (err) {
        cleanupAudio();
        const message =
          err instanceof Error
            ? err.message
            : typeof err === "string"
            ? err
            : "Could not start native desktop audio loopback.";
        // Fall through to browser display-media audio capture on platforms without native loopback (e.g. macOS)
        if (message !== "UNSUPPORTED_PLATFORM") {
          set({ active: false, error: message });
          return;
        }
      }
    }

    if (!navigator.mediaDevices?.getDisplayMedia) {
      set({
        active: false,
        error: "Desktop audio loopback is not supported in this browser context.",
      });
      return;
    }

    try {
      const stream = await navigator.mediaDevices.getDisplayMedia({
        video: true,
        audio: {
          echoCancellation: false,
          noiseSuppression: false,
          autoGainControl: false,
        } as MediaTrackConstraints,
      });

      // Immediately release video tracks — we only analyze live system audio in memory
      for (const vTrack of stream.getVideoTracks()) {
        vTrack.stop();
        stream.removeTrack(vTrack);
      }

      const audioTracks = stream.getAudioTracks();
      if (audioTracks.length === 0) {
        cleanupAudio();
        set({
          active: false,
          error:
            "No audio track was shared. Re-enable and check 'Share system audio' in the picker.",
        });
        return;
      }

      mediaStream = stream;
      audioTracks[0].onended = () => {
        cleanupAudio();
        set({ active: false });
      };

      const ctx = new AudioContext();
      const source = ctx.createMediaStreamSource(stream);
      const node = ctx.createAnalyser();
      node.fftSize = 256;
      node.smoothingTimeConstant = 0.78;
      source.connect(node);

      // The beat needs every sudden change, so this one isn't smoothed and covers the time between frames
      const beatNode = ctx.createAnalyser();
      beatNode.fftSize = node.fftSize * BEAT_DETAIL;
      beatNode.smoothingTimeConstant = 0;
      source.connect(beatNode);
      const beatData = new Uint8Array(beatNode.frequencyBinCount);

      audioCtx = ctx;
      analyser = node;

      const freqData = new Uint8Array(node.frequencyBinCount);
      set({ active: true, error: null });

      const loop = (now: number) => {
        if (!analyser) return;
        rafId = window.requestAnimationFrame(loop);
        if (now - lastEmitAt < 30) return; // ~33fps
        lastEmitAt = now;

        beatNode.getByteFrequencyData(beatData);
        hearLevels(BAND_RANGES.map(([start, end]) => {
          const bins = beatData.subarray(start * BEAT_DETAIL, end * BEAT_DETAIL);
          return bins.reduce((a, b) => a + b, 0) / bins.length / 255;
        }), now);

        analyser.getByteFrequencyData(freqData);
        const sens = get().sensitivity;
        const eqBands = useAppStore.getState().eqBands;

        const bands = BAND_RANGES.map(([start, end], idx) => {
          let sum = 0;
          let count = 0;
          for (let i = start; i < end && i < freqData.length; i++) {
            sum += freqData[i];
            count++;
          }
          const avg = count > 0 ? sum / count / 255 : 0;
          const eqGain = getEqBandGain(idx, BAND_RANGES.length, eqBands);
          return Math.min(1, avg * sens * eqGain);
        });

        const bass = Math.min(1, ((bands[0] + bands[1] + bands[2]) / 3) * 1.15);
        const energy = bands.reduce((a, b) => a + b, 0) / bands.length;

        const frame: AudioVisualizerFrame = { bands, bass, energy };
        for (const fn of listeners) fn(frame);
      };

      rafId = window.requestAnimationFrame(loop);
    } catch (err) {
      cleanupAudio();
      set({
        active: false,
        error:
          err instanceof Error && err.name === "NotAllowedError"
            ? "Audio loopback permission was cancelled."
            : err instanceof Error
            ? err.message
            : "Could not start system audio visualizer.",
      });
    }
  },
}));
