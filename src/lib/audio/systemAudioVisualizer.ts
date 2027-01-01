import { invoke, listen } from "@/lib/ipc";
import { create } from "zustand";
import { hearLevels, stopHearing } from "@/lib/audio/beatSync";
import { androidFftToBands, decodeAndroidFrame } from "@/lib/audio/androidFft";
import { startCalmLoop } from "@/lib/calmLoop";
import { demoBands } from "@/lib/demo/demoSound";
import { getAndroidBridge, isAndroidRuntime, isDemoMode, isTauriRuntime } from "@/lib/runtime";
import { useAppStore } from "@/store/appStore";
import { usePlayerStore } from "@/store/playerStore";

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
let stopAndroidLoop: (() => void) | null = null;
let lastEmitAt = 0;
let nativeUnlisten: (() => void)[] = [];
let usingNativeLoopback = false;
let sharedSound: AudioNode | null = null;
/** Goes up when listening starts or stops, so a start that was still waiting for something knows it's too late. */
let turn = 0;

/** Sound that the dev tools make up, or why there's none. */
export type MadeUpSound = { levels: (now: number) => number[] } | { problem: string };
let madeUp: MadeUpSound | null = null;

/** Listens to this instead of the music, until it's called with null. */
export function pretendSound(next: MadeUpSound | null) {
  madeUp = next;
}

/** The shared sound while a browser listens, for the Studio's own meters. Null when the desktop app does the listening. */
export const listenedNode = () => sharedSound;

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

const ANDROID_FRAME_MS = 1000 / 30;
const ANDROID_QUIET_MS = 300;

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
  turn++;
  for (const off of nativeUnlisten) off();
  nativeUnlisten = [];
  if (usingNativeLoopback && isTauriRuntime()) {
    usingNativeLoopback = false;
    invoke("stop_audio_visualizer").catch(() => {});
  }
  getAndroidBridge()?.stopAudioVisualizer?.();
  stopAndroidLoop?.();
  stopAndroidLoop = null;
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
  sharedSound = null;
  stopHearing();
  const zeroFrame: AudioVisualizerFrame = {
    bands: new Array(16).fill(0),
    bass: 0,
    energy: 0,
  };
  for (const fn of listeners) fn(zeroFrame);
}

function showNativeFrame(raw: AudioVisualizerFrame, sens: number) {
  hearLevels(raw.bands, performance.now());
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
    let mine = turn;
    set({ error: null });

    if (madeUp && "problem" in madeUp) return set({ active: false, error: madeUp.problem });
    // The web demo knows its own music, so it doesn't have to listen
    const levels = madeUp ? madeUp.levels : isDemoMode() ? demoBands : null;
    if (levels) {
      const tickDemo = (now: number) => {
        rafId = window.requestAnimationFrame(tickDemo);
        if (now - lastEmitAt < 32) return;
        lastEmitAt = now;
        const sens = get().sensitivity;
        const eqBands = useAppStore.getState().eqBands;
        const heard = levels(now);
        hearLevels(heard, now);
        const bands = heard.map((v, i) => Math.min(1, Math.max(isDemoMode() ? 0.03 : 0, v * sens * getEqBandGain(i, 16, eqBands))));
        const bass = Math.min(1, ((bands[0] + bands[1] + bands[2]) / 3) * 1.18);
        const energy = bands.reduce((a, b) => a + b, 0) / 16;
        const frame: AudioVisualizerFrame = { bands, bass, energy };
        for (const fn of listeners) fn(frame);
      };
      rafId = window.requestAnimationFrame(tickDemo);
      set({ active: true, error: null });
      return;
    }

    if (isAndroidRuntime()) {
      const bridge = getAndroidBridge();
      const allowed = await ensureAndroidAudioPermission();
      if (mine !== turn) return;
      if (!allowed) {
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
      let heard = 0;
      const tickAndroid = (now: number) => {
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
        const energy = (heard = bands.reduce((a, b) => a + b, 0) / bands.length);
        for (const fn of listeners) fn({ bands, bass, energy });
      };
      // Some apps play without saying so, so it still listens now and then while the music is paused
      const gap = () => (usePlayerStore.getState().isPlaying || heard > 0.03 ? ANDROID_FRAME_MS : ANDROID_QUIET_MS);
      stopAndroidLoop = startCalmLoop(gap, tickAndroid);
      set({ active: true, error: null });
      return;
    }

    // Use native desktop audio loopback when running in the Tauri runtime
    if (isTauriRuntime()) {
      /** Listens to one kind of news from the app. False when this start is too late. */
      const hear = async <T>(name: string, handle: (payload: T) => void) => {
        const off = await listen<T>(name, (event) => handle(event.payload));
        if (mine === turn) nativeUnlisten.push(off);
        else off();
        return mine === turn;
      };
      try {
        const hears =
          (await hear<AudioVisualizerFrame>("audio-visualizer-frame", (frame) => {
            // A hint about silence is over once there's sound
            if (frame.energy > 0.01 && get().error) set({ error: null });
            showNativeFrame(frame, get().sensitivity);
          })) &&
          (await hear<string>("audio-visualizer-error", (error) => {
            cleanupAudio();
            set({ active: false, error: error || "Native audio loopback stopped." });
          })) &&
          // macOS gives silence instead of an error when Glint isn't allowed to listen
          (await hear<string>("audio-visualizer-hint", (error) => set({ error })));
        if (!hears) return;

        // Before the answer, so stopping in the meantime reaches the app too
        usingNativeLoopback = true;
        await invoke("start_audio_visualizer");
        if (mine !== turn) {
          // It may have started after it was stopped
          if (!usingNativeLoopback) invoke("stop_audio_visualizer").catch(() => {});
          return;
        }
        set({ active: true, error: null });
        return;
      } catch (err) {
        if (mine !== turn) return;
        cleanupAudio();
        const message =
          err instanceof Error
            ? err.message
            : typeof err === "string"
            ? err
            : "Could not start native desktop audio loopback.";
        // Fall through to browser display-media audio capture on platforms without native loopback
        if (message !== "UNSUPPORTED_PLATFORM") {
          set({ active: false, error: message });
          return;
        }
        mine = turn;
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

      if (mine !== turn) {
        for (const track of stream.getTracks()) track.stop();
        return;
      }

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
      sharedSound = source;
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
      if (mine !== turn) return;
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

/** Turns "React to the music" on or off, and remembers it for the next time Glint opens. */
export async function setListening(on: boolean) {
  const store = useAudioVisualizerStore;
  if (on) await store.getState().start();
  else store.getState().stop();
  if (store.getState().active === on) useAppStore.getState().setReactToMusic(on);
}

/** Listens again when it was on last time. Browsers only allow it after a click, so not there. */
export function resumeListening() {
  if (isDemoMode() || !useAppStore.getState().reactToMusic) return;
  // Doesn't bring up Android's question by itself
  if (isAndroidRuntime() ? getAndroidBridge()?.getAudioPermissionState?.() !== "granted" : !isTauriRuntime()) return;
  void useAudioVisualizerStore.getState().start();
}

/** Another window of the app: follows the sound while the main window listens to it, without turning that on or off. */
export function followMainWindow(): () => void {
  let quiet = 0;
  const pending = listen<AudioVisualizerFrame>("audio-visualizer-frame", (event) => {
    const store = useAudioVisualizerStore;
    if (!store.getState().active) store.setState({ active: true });
    window.clearTimeout(quiet);
    quiet = window.setTimeout(() => store.setState({ active: false }), 2000);
    showNativeFrame(event.payload, store.getState().sensitivity);
  });
  return () => {
    window.clearTimeout(quiet);
    void pending.then((unlisten) => unlisten()).catch(() => {});
  };
}
