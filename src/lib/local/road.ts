/** The road ahead: what a whole song looks like, where its bars begin, and where it gets big. Times are in seconds of the song. */
import { BEATS_PER_BAR, findBars, placeAt } from "@/lib/local/bars";
import { studySong } from "@/lib/local/songStudy";
import type { LocalTrack } from "@/lib/local/types";

const STEP_SECONDS = 0.02;
/** Kick and bass are below this. They're what comes back on a drop. */
const LOW_HERTZ = 150;
/** Other work gets a turn after this much of a song. */
const CHUNK = Math.round(20 / STEP_SECONDS);

/** What comes after a drop is heard for this long, and what's before it for one of these. In beats. */
const AFTER = 8;
const BEFORE = [4, 8];
/** How much bigger it has to get, and how big it has to be then. 1 is as big as the song gets. */
const LEAST_JUMP = 0.16;
const LEAST_SIZE = 0.6;
/** Two drops are at least this many beats apart. */
const APART = 16;
/** Bars are counted from wherever the clearest changes are. */
const CLEAREST = 6;

/** A drop closer than this is too soon to build up to, and one further away than that is another story. In beats. */
const SOONEST = 3;
const FURTHEST = 32;
/** Without one, this many beats and the rest of the bar. */
const USUAL = 8;
/** Someone who lets go this late meant the bar that just began, in seconds as heard. */
export const LATE_SECONDS = 0.15;

export interface Road {
  /** How loud each step is, from 0 to 1, and how much of that is low. */
  shape: Float32Array;
  low: Float32Array;
  step: number;
  /** Every beat. Empty when there's no clear one. */
  beats: number[];
  /** Which of the first beats begins a bar. */
  first: number;
  /** Beats on which the song gets big. */
  drops: number[];
}

type Sound = Parameters<typeof studySong>[0];

export async function studyRoad(sound: Sound, track: Pick<LocalTrack, "bpm">, wait = () => new Promise<void>((then) => setTimeout(then))): Promise<Road> {
  const { shape, low } = await shapeOf(sound, wait);
  const study = await studySong(sound, track, wait);
  const seconds = sound.length / sound.sampleRate;
  const lines = (await findBars(study, seconds, 0, wait)) ?? [];
  const beats = lines.slice(0, -1).flatMap((at, i) => Array.from({ length: BEATS_PER_BAR }, (_, k) => at + ((lines[i + 1] - at) * k) / BEATS_PER_BAR));
  if (lines.length > 0) beats.push(lines[lines.length - 1]);
  return { shape, low, step: STEP_SECONDS, beats, ...findDrops(beats, shape, low) };
}

async function shapeOf(sound: Sound, wait: () => Promise<void>) {
  const hop = Math.round(sound.sampleRate * STEP_SECONDS);
  const count = Math.floor(sound.length / hop);
  const [shape, low] = [new Float32Array(count), new Float32Array(count)];
  const sides = Array.from({ length: Math.min(2, sound.numberOfChannels) }, (_, c) => sound.getChannelData(c));
  const follow = 1 - Math.exp((-2 * Math.PI * LOW_HERTZ) / sound.sampleRate);
  let [once, twice] = [0, 0];
  for (let h = 0; h < count; h++) {
    let [all, deep] = [0, 0];
    for (let i = h * hop; i < (h + 1) * hop; i++) {
      let v = 0;
      for (const side of sides) v += side[i];
      once += (v - once) * follow;
      twice += (once - twice) * follow;
      all += v * v;
      deep += twice * twice;
    }
    shape[h] = Math.sqrt(all / hop);
    low[h] = Math.sqrt(deep / hop);
    if (h % CHUNK === CHUNK - 1) await wait();
  }
  for (const part of [shape, low]) {
    // One loud hit shouldn't make everything else small
    const top = [...part].sort((a, b) => a - b)[Math.floor(count * 0.98)] || 1;
    for (let h = 0; h < count; h++) part[h] = Math.min(1, part[h] / top);
  }
  return { shape, low };
}

/** Where a bar begins is a guess: the song changes most clearly there. */
export function findDrops(beats: number[], shape: Float32Array, low: Float32Array): { first: number; drops: number[] } {
  if (beats.length < BEATS_PER_BAR * 4) return { first: 0, drops: [] };
  const sizes = beats.slice(0, -1).map((at, i) => {
    const [from, to] = [Math.floor(at / STEP_SECONDS), Math.max(Math.floor(at / STEP_SECONDS) + 1, Math.floor(beats[i + 1] / STEP_SECONDS))];
    let sum = 0;
    for (let h = from; h < to; h++) sum += (shape[h] ?? 0) + (low[h] ?? 0);
    return sum / (to - from) / 2;
  });
  const mean = (from: number, to: number) => {
    const part = sizes.slice(Math.max(0, from), to);
    return part.reduce((sum, v) => sum + v, 0) / Math.max(1, part.length);
  };
  const top = Math.max(0.0001, ...sizes.map((_, i) => mean(i, i + AFTER)));
  const jumps = sizes.map((_, i) => {
    const after = mean(i, i + AFTER) / top;
    // A short silence before it makes a drop too
    const before = i === 0 ? after : Math.min(...BEFORE.map((count) => mean(i - count, i))) / top;
    return { at: i, after, jump: after - before };
  });
  const byBar = Array.from({ length: BEATS_PER_BAR }, (_, first) => {
    const own = jumps.filter(({ at }) => at % BEATS_PER_BAR === first).map(({ jump }) => jump).sort((a, b) => b - a);
    return own.slice(0, CLEAREST).reduce((sum, jump) => sum + Math.max(0, jump), 0);
  });
  const first = byBar.indexOf(Math.max(...byBar));
  const drops: number[] = [];
  for (const { at, jump, after } of jumps.filter(({ at }) => at % BEATS_PER_BAR === first).sort((a, b) => b.jump - a.jump)) {
    if (jump < LEAST_JUMP) break;
    if (after >= LEAST_SIZE && drops.every((other) => Math.abs(other - at) >= APART)) drops.push(at);
  }
  return { first, drops: drops.sort((a, b) => a - b) };
}

export const beginsBar = ({ first }: Pick<Road, "first">, beat: number) => beat >= first && (beat - first) % BEATS_PER_BAR === 0;

/** The first beat that isn't over yet. */
export const beatFrom = ({ beats }: Pick<Road, "beats">, at: number) => {
  const last = placeAt(beats, at);
  return last >= 0 && beats[last] === at ? last : last + 1;
};

const barFrom = (road: Road, beat: number) => {
  let bar = beat;
  while (!beginsBar(road, bar)) bar++;
  return bar < road.beats.length ? bar : null;
};

/** Which beat a build-up should lead to: the next drop, or the start of a bar. Null when the song is over before that. */
export function nextLanding(road: Road, at: number): number | null {
  const now = beatFrom(road, at);
  const drop = road.drops.find((beat) => beat - now >= SOONEST && beat - now <= FURTHEST);
  return drop ?? barFrom(road, now + USUAL);
}

/** Every place worth landing on from here, for someone who wants another one. */
export function landings(road: Road, at: number): number[] {
  const now = beatFrom(road, at);
  return road.beats.map((_, beat) => beat).filter((beat) => beat - now >= SOONEST && beat - now <= FURTHEST && beginsBar(road, beat));
}

/** Where it comes back when someone lets go now. `late` is how late they can be, in seconds of the song. */
export function barToLandOn(road: Road, at: number, late: number): number | null {
  const last = placeAt(road.beats, at);
  if (last >= 0 && beginsBar(road, last) && at - road.beats[last] <= late) return last;
  return barFrom(road, beatFrom(road, at));
}

/** The beat that's closest to a place. */
export function beatNear(road: Pick<Road, "beats">, at: number): number {
  const after = beatFrom(road, at);
  return after > 0 && at - road.beats[after - 1] < (road.beats[after] ?? Infinity) - at ? after - 1 : after;
}

/** There's still time to build up to this beat. */
export const canLandOn = (road: Pick<Road, "beats">, at: number, beat: number) => beat < road.beats.length && beat - beatFrom(road, at) >= SOONEST;

/** What a hand on the song ahead puts things on. */
export type Snap = "bar" | "beat";

/** The closest beat, or the closest one that begins a bar. */
export function snapTo(road: Pick<Road, "beats" | "first">, at: number, snap: Snap): number {
  const near = Math.min(road.beats.length - 1, beatNear(road, at));
  if (snap === "beat") return near;
  let best = near;
  for (let beat = Math.max(0, near - BEATS_PER_BAR); beat <= near + BEATS_PER_BAR && beat < road.beats.length; beat++) {
    if (beginsBar(road, beat) && (!beginsBar(road, best) || Math.abs(road.beats[beat] - at) < Math.abs(road.beats[best] - at))) best = beat;
  }
  return best;
}

/** The place someone points at, if there's still time to build up to it. */
export function landingNear(road: Road, at: number, pointed: number, snap: Snap): number | null {
  const beat = snapTo(road, pointed, snap);
  return canLandOn(road, at, beat) ? beat : null;
}
