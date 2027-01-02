import { exactTempo, findBeat, findTempo, nearTempo, type Onset } from "@/lib/local/beatMatch";
import type { LocalTrack } from "@/lib/local/types";

const HOP_SECONDS = 0.01;
/** Bars in the picture of a song. */
export const PICTURE_BARS = 160;
/** This much of the song on both sides of a place says where its beats are. */
const AROUND_SECONDS = 6;
/** The tempo is listened for at these places, because some parts have no drums. */
const PLACES = [0.2, 0.35, 0.5, 0.65, 0.8];
/** Beats are looked for this far apart to make the tempo exact. */
const LOOK_SECONDS = 4;
/** Other work gets a turn after this much of a song. */
const CHUNK = Math.round(20 / HOP_SECONDS);

/** What a whole song looks like and where its beats are. */
export interface SongStudy {
  /** How loud each part is, from 0 to 1. */
  bars: number[];
  bpm: number | null;
  /** Finds a beat near a place, in seconds. Null when there's no clear one. */
  beatNear: (at: number) => number | null;
}

type Sound = Pick<AudioBuffer, "sampleRate" | "length" | "numberOfChannels" | "getChannelData">;

/** How loud each hundredth of a second is. */
async function loudness(sound: Sound, wait: () => Promise<void>): Promise<Float32Array> {
  const hop = Math.round(sound.sampleRate * HOP_SECONDS);
  const loud = new Float32Array(Math.floor(sound.length / hop));
  const sides = Array.from({ length: Math.min(2, sound.numberOfChannels) }, (_, c) => sound.getChannelData(c));
  for (let h = 0; h < loud.length; h++) {
    let sum = 0;
    for (let i = h * hop; i < (h + 1) * hop; i++) {
      let v = 0;
      for (const side of sides) v += side[i];
      sum += v * v;
    }
    loud[h] = Math.sqrt(sum / hop) / sides.length;
    if (h % CHUNK === CHUNK - 1) await wait();
  }
  return loud;
}

/** `wait` lets the page go on in between. */
export async function studySong(sound: Sound, track: Pick<LocalTrack, "bpm">, wait = () => new Promise<void>((then) => setTimeout(then))): Promise<SongStudy> {
  const loud = await loudness(sound, wait);
  const each = loud.length / PICTURE_BARS;
  const bars = Array.from({ length: PICTURE_BARS }, (_, i) => {
    const from = Math.floor(i * each);
    const part = loud.subarray(from, Math.max(from + 1, Math.floor((i + 1) * each)));
    return part.reduce((sum, v) => sum + v, 0) / Math.max(1, part.length);
  });
  const top = Math.max(0.0001, ...bars);
  const around = (at: number): Onset[] => {
    const start = Math.max(1, Math.round((at - AROUND_SECONDS) / HOP_SECONDS));
    const end = Math.min(loud.length, Math.round((at + AROUND_SECONDS) / HOP_SECONDS));
    return Array.from({ length: Math.max(0, end - start) }, (_, i) => ({ at: (start + i + 0.5) * HOP_SECONDS, strength: Math.max(0, loud[start + i] - loud[start + i - 1]) }));
  };
  await wait();
  const seconds = loud.length * HOP_SECONDS;
  const parts = PLACES.map((place) => around(place * seconds));
  // What the file says is only a hint
  const about = track.bpm && track.bpm >= 40 && track.bpm <= 250 ? nearTempo(parts, track.bpm) : findTempo(parts);
  await wait();
  let bpm = about;
  if (about !== null) {
    const looks: (number | null)[] = [];
    for (let at = LOOK_SECONDS; at < seconds; at += LOOK_SECONDS) {
      const near = findBeat(around(at), about);
      looks.push(near === null ? null : near + Math.round((at - near) * (about / 60)) * (60 / about));
      if (looks.length % 12 === 0) await wait();
    }
    bpm = exactTempo(looks, about);
  }
  return { bars: bars.map((bar) => Math.round((bar / top) * 100) / 100), bpm, beatNear: (at) => (bpm === null ? null : findBeat(around(at), bpm)) };
}
