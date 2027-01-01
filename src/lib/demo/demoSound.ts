/** The web demo's sound. Its songs are written in the browser when they're needed. */
import { create } from "zustand";
import { DEMO_LIBRARY, DEMO_SERVER_LIBRARY } from "@/lib/demo/demoLibrary";
import { MUSIC_RATE, type SongPlan } from "@/lib/demo/demoMusic";
import { demoFacts } from "@/lib/foryou/demoTempo";
import type { LocalTrack } from "@/lib/local/types";
import { isDemoMode } from "@/lib/runtime";
import { fft } from "@/lib/studio/dsp";
import { usePlayerStore } from "@/store/playerStore";

export const DEMO_RATE = MUSIC_RATE;

/** Pages can't make a sound before someone clicks, so it waits until they play something or turn it on. */
export const useDemoSound = create<{ sound: "waiting" | "on" | "off" }>(() => ({ sound: "waiting" }));

export const isDemoSilent = () => isDemoMode() && useDemoSound.getState().sound !== "on";

// ---- Songs ----

type Song = Pick<LocalTrack, "title" | "artist" | "durationMs"> & Partial<LocalTrack>;

function planFor(song: Song): SongPlan {
  const known = [...DEMO_LIBRARY, ...DEMO_SERVER_LIBRARY].find((t) => t.title === song.title && t.artist === song.artist);
  const { bpm, key } = demoFacts(known ?? song);
  return { name: `${song.artist} ${song.title}`, genre: known?.genre ?? "", bpm, key, seconds: song.durationMs / 1000 };
}

/** Each is about 30 MB, so only a few are kept. */
const KEEP = 3;
const songs = new Map<string, Promise<ArrayBuffer>>();
let composer: Worker | null = null;
let nextId = 0;

function wavOf(song: Song): Promise<ArrayBuffer> {
  const plan = planFor(song);
  const key = `${plan.name} ${plan.seconds}`;
  const wav = songs.get(key) ?? compose(plan);
  // The newest are last
  songs.delete(key);
  songs.set(key, wav);
  wav.catch(() => songs.delete(key));
  if (songs.size > KEEP) songs.delete(songs.keys().next().value!);
  return wav;
}

function compose(plan: SongPlan): Promise<ArrayBuffer> {
  const worker = (composer ??= new Worker(new URL("./demoMusic.worker.ts", import.meta.url), { type: "module" }));
  const id = nextId++;
  return new Promise((resolve, reject) => {
    const done = new AbortController();
    worker.addEventListener("message", ({ data }: MessageEvent<{ id: number; wav: ArrayBuffer }>) => {
      if (data.id !== id) return;
      done.abort();
      resolve(data.wav);
    }, { signal: done.signal });
    worker.addEventListener("error", () => {
      done.abort();
      reject(new Error("The demo's music couldn't be made"));
    }, { signal: done.signal });
    worker.postMessage({ id, plan });
  });
}

/** An address the player can open. Whoever asks has to let go of it with `URL.revokeObjectURL`. */
export const demoSongUrl = async (song: Song) => URL.createObjectURL(new Blob([await wavOf(song)], { type: "audio/wav" }));

// ---- What plays right now, for meters and visualizers ----

let heard: { id: string; samples: Int16Array | null } = { id: "", samples: null };

function playingNow(): { samples: Int16Array; at: number } | null {
  const { track, isPlaying, progressMs, progressUpdatedAt, speed } = usePlayerStore.getState();
  if (!track || !isPlaying) return null;
  if (heard.id !== track.id) {
    const mine = (heard = { id: track.id, samples: null as Int16Array | null });
    void wavOf(track).then((wav) => (mine.samples = new Int16Array(wav, 44))).catch(() => {});
  }
  if (!heard.samples) return null;
  const ms = progressMs + Math.max(0, Date.now() - progressUpdatedAt) * speed;
  return { samples: heard.samples, at: Math.round((ms / 1000) * DEMO_RATE) };
}

/** Copies samples from `from` on. Before and after the song it's quiet. */
function copySamples(samples: Int16Array, from: number, left: Float32Array, right: Float32Array) {
  for (let i = 0; i < left.length; i++) {
    left[i] = (samples[(from + i) * 2] ?? 0) / 32768;
    right[i] = (samples[(from + i) * 2 + 1] ?? 0) / 32768;
  }
}

/** Reads the song along with the player, in one piece from call to call. */
export class DemoTap {
  private samples: Int16Array | null = null;
  private at = 0;

  /** The next `count` samples. Null while nothing plays. */
  read(count: number): [Float32Array, Float32Array] | null {
    const now = playingNow();
    if (!now) return null;
    // The player's own clock is a little uneven, so only real jumps count
    if (now.samples !== this.samples || Math.abs(now.at - (this.at + count)) > DEMO_RATE / 5) this.at = now.at - count;
    this.samples = now.samples;
    const left = new Float32Array(count), right = new Float32Array(count);
    copySamples(now.samples, this.at, left, right);
    this.at += count;
    return [left, right];
  }
}

const FFT_SIZE = 2048;
/** The same 16 bands as in the desktop app (src-tauri/src/audio.rs), whose steps are three times as wide. */
const BAND_EDGES = [1, 2, 3, 4, 6, 8, 11, 15, 21, 29, 40, 56, 78, 108, 150, 210, 300].map((k) => k * 3);
const HANN = Float32Array.from({ length: FFT_SIZE }, (_, i) => 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / FFT_SIZE));
const smoothed = new Float32Array(FFT_SIZE / 2);

/** How loud each band is, from 0 to 1. */
export function demoBands(): number[] {
  const now = playingNow();
  const left = new Float32Array(FFT_SIZE), right = new Float32Array(FFT_SIZE);
  if (now) copySamples(now.samples, now.at - FFT_SIZE, left, right);
  const re = left.map((v, i) => ((v + right[i]) / 2) * HANN[i]);
  const im = new Float32Array(FFT_SIZE);
  fft(re, im);
  for (let k = 0; k < smoothed.length; k++) {
    const db = 20 * Math.log10(Math.hypot(re[k], im[k]) * (4 / FFT_SIZE) + 1e-9);
    const level = Math.max(0, Math.min(1, (db + 66) / 60)) ** 1.4;
    const keep = level > smoothed[k] ? 0.22 : 0.7;
    smoothed[k] = smoothed[k] * keep + level * (1 - keep);
  }
  return Array.from({ length: 16 }, (_, band) => {
    const bins = smoothed.subarray(BAND_EDGES[band], BAND_EDGES[band + 1]);
    const average = bins.reduce((sum, v) => sum + v, 0) / bins.length;
    return Math.min(1, (average * 0.55 + Math.max(...bins) * 0.45) * (1 + (band / 15) * 0.45));
  });
}

// ---- Turning it on ----

/** Tells a player when to be silent, now and whenever that changes. */
export function followDemoSound(setMuted: (muted: boolean) => void) {
  setMuted(isDemoSilent());
  useDemoSound.subscribe(() => setMuted(isDemoSilent()));
  // From the first click on, songs with effects can play, even while muted
  window.addEventListener("click", () => setMuted(isDemoSilent()), { once: true });
}

/** Plays along with the songs that seem to come from Spotify and other apps. The Library has Glint's real player. */
export function startDemoSound(): () => void {
  const audio = new Audio();
  let id = "";
  const sync = () => {
    const { track, isPlaying, localActive, volumePercent, progressMs, progressUpdatedAt } = usePlayerStore.getState();
    if (!track || !isPlaying || localActive || isDemoSilent()) return audio.pause();
    if (id !== track.id) {
      const wanted = (id = track.id);
      audio.pause();
      if (audio.src) URL.revokeObjectURL(audio.src);
      audio.removeAttribute("src");
      void demoSongUrl(track).then((url) => {
        if (wanted !== id) return URL.revokeObjectURL(url);
        audio.src = url;
        sync();
      }).catch(() => {});
    }
    if (!audio.src) return;
    audio.volume = volumePercent / 100;
    const at = (progressMs + Date.now() - progressUpdatedAt) / 1000;
    if (Math.abs(audio.currentTime - at) > 0.3) audio.currentTime = at;
    if (audio.paused) void audio.play().catch(() => {});
  };
  const stops = [
    useDemoSound.subscribe(sync),
    usePlayerStore.subscribe((now, before) => {
      const started = now.isPlaying && (!before.isPlaying || now.track?.id !== before.track?.id);
      // Someone pressed play. The demo also starts songs by itself, which stay silent.
      if (started && useDemoSound.getState().sound === "waiting" && navigator.userActivation?.isActive) useDemoSound.setState({ sound: "on" });
      else sync();
    }),
  ];
  return () => {
    stops.forEach((stop) => stop());
    audio.pause();
  };
}
