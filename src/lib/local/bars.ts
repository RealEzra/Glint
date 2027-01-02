/** A song cut into bars, and the order they're dealt in. Places and bars count from 0, and times are in seconds of the song. */
import type { SongStudy } from "@/lib/local/songStudy";

export const BEATS_PER_BAR = 4;
/** Fewer bars than this aren't worth shuffling. */
const LEAST_BARS = 4;
/** "A little" swaps bars inside groups of this many. */
const GROUP = 4;
/** Where a clear beat is looked for first, as parts of the song. */
const PLACES = [0.5, 0.35, 0.65, 0.2, 0.8];
/** A beat that's this much of a beat away from where it should be belongs to something else. */
const MOST_OFF = 0.2;
/** How much of being off is followed from bar to bar, because each look is only a guess. */
const FOLLOWS = 0.5;
/** So many looks in a row that agree, by this much of a beat, know better than the count so far. */
const SURE_LOOKS = 3;
const AGREE = 0.1;
/** Around half a beat off is the off-beat, which can be louder than the beat for a while. */
const OFF_BEAT = 0.4;
/** Other work gets a turn after this many bars. */
const CHUNK = 12;

/**
 * Where each bar starts, and where the last one ends. What's before and after them isn't a whole bar and stays where it
 * is. `from` moves all of it by that many beats, since nobody can hear for sure where a bar begins. Null without a clear beat.
 */
export async function findBars({ bpm, beatNear }: Pick<SongStudy, "bpm" | "beatNear">, seconds: number, from = 0, wait = () => new Promise<void>((then) => setTimeout(then))): Promise<number[] | null> {
  if (!bpm) return null;
  const beat = 60 / bpm;
  const closest = (at: number) => {
    const near = beatNear(at);
    return near === null ? null : near + Math.round((at - near) / beat) * beat;
  };
  const first = PLACES.map((place) => closest(place * seconds)).find((at) => at !== null);
  if (first === undefined || first === null) return null;
  const bar = beat * BEATS_PER_BAR;
  let looks = 0;
  const walk = async (by: 1 | -1) => {
    const lines: number[] = [];
    /** Looks in a row that were elsewhere, and the last line that was right. */
    let elsewhere: number[] = [];
    let right = -1;
    for (let at = first + by * bar; at >= -0.01 && at <= seconds + 0.01; at += by * bar) {
      const near = closest(at);
      const off = near === null ? null : near - at;
      if (off !== null && Math.abs(off) < beat * MOST_OFF) {
        at += off * FOLLOWS;
        elsewhere = [];
        right = lines.length;
      } else if (off !== null) {
        const same = Math.abs(off) < beat * OFF_BEAT && elsewhere.every((other) => Math.abs(other - off) < beat * AGREE);
        elsewhere = same ? [...elsewhere, off] : [];
      }
      lines.push(at);
      if (elsewhere.length >= SURE_LOOKS) {
        // It went wrong little by little since the last line that was right, which is usually a part without drums
        const [move, since] = [elsewhere[elsewhere.length - 1], lines.length - elsewhere.length];
        for (let i = right + 1; i < lines.length; i++) lines[i] += move * Math.min(1, (i - right) / Math.max(1, since - right));
        at += move;
        elsewhere = [];
        right = lines.length - 1;
      }
      if (++looks % CHUNK === 0) await wait();
    }
    return lines;
  };
  const before = await walk(-1);
  const lines = [...before.reverse(), first, ...(await walk(1))];
  // One beat later each time, and the bar that's lost at the end comes back at the start
  const moved = lines.map((at) => at + from * beat);
  if (from > 0 && moved[0] - bar >= 0) moved.unshift(moved[0] - bar);
  const inside = moved.filter((at) => at >= -0.01 && at <= seconds + 0.01).map((at) => Math.max(0, at));
  return inside.length > LEAST_BARS ? inside : null;
}

/** The place at a time, or -1 before the first one and the number of places after the last. */
export function placeAt(lines: number[], at: number): number {
  let [low, high] = [0, lines.length];
  while (low < high) {
    const middle = (low + high) >> 1;
    if (lines[middle] <= at) low = middle + 1;
    else high = middle;
  }
  return low - 1;
}

/** `bar` is which one is heard at each place. Locked places keep theirs. */
export interface Dealt {
  order: number[];
  locked: number[];
}
export const asItWas = (count: number): number[] => Array.from({ length: count }, (_, i) => i);
export const isAsItWas = (order: number[]): boolean => order.every((bar, place) => bar === place);

function shuffled<T>(list: T[], random: () => number): T[] {
  const mixed = [...list];
  for (let i = mixed.length - 1; i > 0; i--) {
    const k = Math.floor(random() * (i + 1));
    [mixed[i], mixed[k]] = [mixed[k], mixed[i]];
  }
  return mixed;
}

/** Puts other bars on some places. */
function fill(order: number[], places: number[], bars: number[]): number[] {
  const next = [...order];
  places.forEach((place, i) => (next[place] = bars[i]));
  return next;
}

export type Deal = "little" | "lot" | "backwards";

/** Deals anew. What's on a locked place stays there, and its bar isn't dealt a second time. */
export function deal(how: Deal, { order, locked }: Dealt, random: () => number = Math.random): number[] {
  const held = new Set(locked);
  const places = order.map((_, place) => place).filter((place) => !held.has(place));
  // Each free place has a bar of its own again, without the ones that are locked somewhere
  const taken = new Set(locked.map((place) => order[place]));
  const left = order.map((_, bar) => bar).filter((bar) => !taken.has(bar));
  // A bar locked onto two places leaves one too many
  const bars = left.slice(0, places.length);
  if (how === "backwards") return fill(order, places, [...bars].reverse());
  if (how === "lot") return fill(order, places, shuffled(bars, random));
  const groups = Array.from({ length: Math.ceil(bars.length / GROUP) }, (_, i) => bars.slice(i * GROUP, (i + 1) * GROUP));
  return fill(order, places, groups.flatMap((group) => shuffled(group, random)));
}

export function swap(order: number[], a: number, b: number): number[] {
  const next = [...order];
  [next[a], next[b]] = [next[b], next[a]];
  return next;
}

/** The bar on a place is heard once more on the next one. */
export const again = (order: number[], place: number): number[] => order.map((bar, i) => (i === place + 1 ? order[place] : bar));

/** The same order for a little more or fewer bars. */
export function refit({ order, locked }: Dealt, count: number): Dealt {
  const kept = order.filter((bar) => bar < count).slice(0, count);
  const used = new Set(kept);
  const missing = asItWas(count).filter((bar) => !used.has(bar));
  while (kept.length < count) kept.push(missing.shift()!);
  return { order: kept, locked: locked.filter((place) => place < count) };
}
