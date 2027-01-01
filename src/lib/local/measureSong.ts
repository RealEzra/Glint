import { convertFileSrc, invoke } from "@tauri-apps/api/core";
import { demoSongUrl } from "@/lib/demo/demoSound";
import type { SongSamples } from "@/lib/local/measure.worker";
import { type Measured, saveMeasured } from "@/lib/local/measured";
import type { LocalTrack } from "@/lib/local/types";
import { hasDesktopPages, isDemoMode } from "@/lib/runtime";
import { isServerPath } from "@/lib/server/serverSong";

/** Whole songs are held in memory for a moment, so they can't be endless. */
const LONGEST_MS = 12 * 60_000;
const RATE = 44_100;

/** Songs on a music server would all have to be downloaded, and Android plays files without the page. */
export const canMeasure = (track: Pick<LocalTrack, "path" | "durationMs" | "missing">) =>
  (hasDesktopPages() || isDemoMode()) && !isServerPath(track.path) && !track.missing && track.durationMs <= LONGEST_MS;

/** What can't be read isn't tried again. */
const UNREADABLE: Measured = { bpm: null, lufs: null, bars: [] };

let worker: Worker | null = null;
let nextId = 0;

function listenThrough(sound: AudioBuffer): Promise<Measured> {
  const running = (worker ??= new Worker(new URL("./measure.worker.ts", import.meta.url), { type: "module" }));
  const id = nextId++;
  const sides = Array.from({ length: Math.min(2, sound.numberOfChannels) }, (_, side) => {
    const samples = new Float32Array(sound.length);
    sound.copyFromChannel(samples, side);
    return samples;
  });
  return new Promise((resolve, reject) => {
    const done = new AbortController();
    running.addEventListener("message", ({ data }: MessageEvent<{ id: number; measured: Measured }>) => {
      if (data.id !== id) return;
      done.abort();
      resolve(data.measured);
    }, { signal: done.signal });
    running.addEventListener("error", () => {
      done.abort();
      running.terminate();
      if (worker === running) worker = null;
      reject(new Error("The song couldn't be measured"));
    }, { signal: done.signal });
    running.postMessage({ id, sides, rate: sound.sampleRate } satisfies SongSamples, sides.map((s) => s.buffer));
  });
}

/** The whole file of a song that `canMeasure` says can be read. */
export async function readSongFile(track: LocalTrack): Promise<ArrayBuffer> {
  if (isDemoMode()) {
    const url = await demoSongUrl(track);
    return fetch(url).then((res) => res.arrayBuffer()).finally(() => URL.revokeObjectURL(url));
  }
  await invoke("prepare_local_track", { path: track.path });
  const res = await fetch(convertFileSrc(track.path));
  if (!res.ok) throw new Error(`Reading the song failed (${res.status})`);
  return res.arrayBuffer();
}

/** One at a time, or several songs would be in memory at once. */
let last: Promise<unknown> = Promise.resolve();

/** Finds out a song's tempo, loudness and shape, and keeps them. False when Glint can't use the song. */
export function measureSong(track: LocalTrack): Promise<boolean> {
  const mine = last.then(async () => {
    let file: ArrayBuffer;
    try {
      file = await readSongFile(track);
    } catch (err) {
      // Its drive may only be away right now, so it's tried again another time
      console.warn("Reading a song to measure it failed:", err);
      return false;
    }
    try {
      const sound = await new OfflineAudioContext(2, 1, RATE).decodeAudioData(file);
      await saveMeasured(track, await listenThrough(sound));
      return true;
    } catch (err) {
      console.warn("Measuring a song failed:", err);
      await saveMeasured(track, UNREADABLE);
      return false;
    }
  });
  last = mine;
  return mine;
}
