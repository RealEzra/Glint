import { Channel, invoke } from "@tauri-apps/api/core";
import { create } from "zustand";
import { type AudioVisualizerFrame, listenedNode, subscribeAudioFrame, useAudioVisualizerStore } from "@/lib/audio/systemAudioVisualizer";
import { DEMO_RATE, DemoTap } from "@/lib/demo/demoSound";
import { isAndroidRuntime, isDemoMode } from "@/lib/runtime";
import { freshSamples, SpectrumMeter } from "@/lib/studio/dsp";
import { usePlayerStore } from "@/store/playerStore";

/**
 * What the meters can see: the sound itself, only 16 bands (Android), or nothing while Glint doesn't listen.
 */
export const useStudioSound = create<{ hears: "samples" | "bands" | "nothing" }>(() => ({ hears: "nothing" }));

type Block = (left: Float32Array, right: Float32Array, sampleRate: number) => void;

interface Source {
  /** Takes in what came since the last time. */
  pull?: (now: number) => void;
  close: () => void;
}

/** Two thirds of a second at 48 kHz. */
const KEPT = 1 << 15;
/** The computer sends nothing at all while it's quiet. */
const QUIET_MS = 120;
/** Quieter than this can't be heard, about -100 dB. */
const INAUDIBLE = 1e-5;
/** After a pause, the meters fall this long before they stop measuring. */
const REST_MS = 400;

const kept = { left: new Float32Array(KEPT), right: new Float32Array(KEPT), at: 0 };
let sampleRate = 48_000;
let lastBlockAt = 0;
let lastHeardAt = 0;
let silence = new Float32Array(0);
let filledUntil = 0;
let frame = 0;
let bandsNow: number[] = [];
const blockListeners = new Set<Block>();

const take: Block = (left, right, rate) => {
  sampleRate = rate;
  lastBlockAt = performance.now();
  const audible = (s: number) => s > INAUDIBLE || s < -INAUDIBLE;
  if (left.some(audible) || right.some(audible)) lastHeardAt = lastBlockAt;
  store(left, right);
};

function store(left: Float32Array, right: Float32Array) {
  const mask = KEPT - 1;
  for (let i = 0; i < left.length; i++) {
    kept.left[kept.at] = left[i];
    kept.right[kept.at] = right[i];
    kept.at = (kept.at + 1) & mask;
  }
  for (const fn of blockListeners) fn(left, right, sampleRate);
}

/** Hears every sample once, in order. For meters that add things up. */
export function subscribeSamples(fn: Block): () => void {
  blockListeners.add(fn);
  return () => void blockListeners.delete(fn);
}

/** Copies the latest samples, oldest first. */
export function latestSamples(left: Float32Array, right: Float32Array) {
  const from = (kept.at - left.length + KEPT) & (KEPT - 1);
  const first = Math.min(left.length, KEPT - from);
  for (const [out, all] of [[left, kept.left], [right, kept.right]]) {
    out.set(all.subarray(from, from + first));
    if (first < out.length) out.set(all.subarray(0, out.length - first), first);
  }
}

/** How long nothing has been heard while the music is paused, in milliseconds. 0 while it plays, also in its quiet parts. */
export function pausedFor(): number {
  return usePlayerStore.getState().isPlaying ? 0 : performance.now() - lastHeardAt;
}

/** Whether the music is paused, so there's nothing to measure. What was measured before stays on screen. */
export const soundRests = () => pausedFor() > REST_MS;

export const currentSampleRate = () => sampleRate;
/** The 16 bands on Android, each from 0 to 1. */
export const currentBands = () => bandsNow;

const spectrum = new SpectrumMeter(8192);
const spectrumIn = { left: new Float32Array(8192), right: new Float32Array(8192), frame: -1 };

/** The spectrum right now. Measured once per frame, however many tools want it. */
export function currentSpectrum(): Float32Array {
  if (spectrumIn.frame !== frame) {
    spectrumIn.frame = frame;
    latestSamples(spectrumIn.left, spectrumIn.right);
    spectrum.measure(spectrumIn.left, spectrumIn.right);
  }
  return spectrum.power;
}

const levelIn = { left: new Float32Array(2048), right: new Float32Array(2048) };

/** Roughly how loud it is, from 0 to 1, for things that only move along. */
export function currentLevel(): number {
  if (useStudioSound.getState().hears === "bands") return (bandsNow[0] + bandsNow[1] + bandsNow[2]) / 3 || 0;
  latestSamples(levelIn.left, levelIn.right);
  let sum = 0;
  for (let i = 0; i < 2048; i++) sum += (levelIn.left[i] + levelIn.right[i]) ** 2;
  return Math.min(1, Math.sqrt(sum / 2048));
}

/** How much quieter the compressor makes the song right now, in decibels. 0 or less. */
export const gainReduction = () => usePlayerStore.getState().soundRack()?.reduction ?? 0;

// ---------------------------------------------------------------- Where the sound comes from

function openDemo(): Source {
  const tap = new DemoTap();
  let until = performance.now();
  return {
    pull: (now) => {
      const count = Math.min(DEMO_RATE / 10, Math.round(((now - until) / 1000) * DEMO_RATE));
      if (count <= 0) return;
      until = now;
      const sound = tap.read(count);
      if (sound) take(...sound, DEMO_RATE);
    },
    close: () => {},
  };
}

/** The desktop app sends samples about 30 times a second, for as long as it's asked to. */
function openNative(): Source {
  let closed = false;
  const start = () => {
    const channel = new Channel<ArrayBuffer | number[]>();
    channel.onmessage = (data) => {
      if (closed) return;
      const all = new Float32Array(data instanceof ArrayBuffer ? data : new Uint8Array(data).buffer);
      if (all.length < 3) return;
      const count = (all.length - 1) >> 1;
      const left = new Float32Array(count), right = new Float32Array(count);
      for (let i = 0; i < count; i++) {
        left[i] = all[1 + i * 2];
        right[i] = all[2 + i * 2];
      }
      take(left, right, all[0]);
    };
    void invoke("start_audio_samples", { onSamples: channel }).catch(() => {});
  };
  start();
  const timer = window.setInterval(() => {
    void invoke<boolean>("keep_audio_samples").then((going) => !going && !closed && start()).catch(() => {});
  }, 2000);
  return {
    close: () => {
      closed = true;
      window.clearInterval(timer);
      void invoke("stop_audio_samples").catch(() => {});
    },
  };
}

/** Reads along with a Web Audio graph: the songs Glint plays itself, or sound shared with a browser. */
function openNode(node: AudioNode): Source {
  const context = node.context as AudioContext;
  const both = new GainNode(context, { channelCount: 2, channelCountMode: "explicit" });
  const split = new ChannelSplitterNode(context, { numberOfOutputs: 2 });
  const sides = [0, 1].map(() => new AnalyserNode(context, { fftSize: 8192 }));
  node.connect(both).connect(split);
  sides.forEach((side, i) => split.connect(side, i));
  const left = new Float32Array(8192), right = new Float32Array(8192), again = new Float32Array(8192);
  const tail = new Float32Array(64);
  let last = context.currentTime;
  return {
    pull: () => {
      const expected = Math.round((context.currentTime - last) * context.sampleRate);
      if (expected <= 0) return;
      last = context.currentTime;
      // The sound goes on while both sides are read. If it did, they don't belong together.
      sides[0].getFloatTimeDomainData(left);
      for (let tries = 0; tries < 4; tries++) {
        sides[1].getFloatTimeDomainData(right);
        sides[0].getFloatTimeDomainData(again);
        if (again[8191] === left[8191] && again[8000] === left[8000]) break;
        left.set(again);
      }
      const count = freshSamples(left, tail, expected);
      if (count <= 0) return;
      tail.set(left.subarray(8192 - 64));
      take(left.slice(8192 - count), right.slice(8192 - count), context.sampleRate);
    },
    close: () => {
      node.disconnect(both);
      both.disconnect();
      split.disconnect();
    },
  };
}

function openBands(): Source {
  const off = subscribeAudioFrame((heard: AudioVisualizerFrame) => {
    bandsNow = heard.bands;
    if (heard.energy > 0.01) lastHeardAt = performance.now();
  });
  return {
    close: () => {
      off();
      bandsNow = [];
    },
  };
}

/** The best way to see the sound right now. Songs that go through Glint's own effects don't need listening. */
function choose(): { key: unknown; hears: "samples" | "bands" | "nothing"; open?: () => Source } {
  const listening = useAudioVisualizerStore.getState().active;
  if (isAndroidRuntime()) return listening ? { key: "bands", hears: "bands", open: openBands } : { key: null, hears: "nothing" };
  const own = usePlayerStore.getState().soundRack()?.output;
  if (own) return { key: own, hears: "samples", open: () => openNode(own) };
  if (isDemoMode()) return { key: "demo", hears: "samples", open: openDemo };
  if (!listening) return { key: null, hears: "nothing" };
  const shared = listenedNode();
  return shared ? { key: shared, hears: "samples", open: () => openNode(shared) } : { key: "native", hears: "samples", open: openNative };
}

let source: { key: unknown; tap: Source | null } = { key: null, tap: null };
let checkAt = 0;

/** Takes in the newest sound. Runs before each frame is drawn. */
export function pullSound(now: number) {
  frame++;
  if (now >= checkAt) {
    checkAt = now + 300;
    const { key, hears, open } = choose();
    if (key !== source.key) {
      source.tap?.close();
      source = { key, tap: open?.() ?? null };
      lastBlockAt = filledUntil = now;
    }
    if (useStudioSound.getState().hears !== hears) useStudioSound.setState({ hears });
  }
  source.tap?.pull?.(now);
  if (now - lastBlockAt < QUIET_MS) {
    filledUntil = now;
    return;
  }
  // Nothing that reads samples runs on Android
  if (useStudioSound.getState().hears === "bands") return;
  // Silence, so the needles fall
  const count = Math.round((Math.min(100, now - filledUntil) / 1000) * sampleRate);
  filledUntil = now;
  if (count <= 0) return;
  if (silence.length < count) silence = new Float32Array(count);
  store(silence.subarray(0, count), silence.subarray(0, count));
}

export function closeSound() {
  source.tap?.close();
  source = { key: null, tap: null };
  checkAt = 0;
}
