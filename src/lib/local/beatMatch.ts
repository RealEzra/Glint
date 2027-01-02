/** The most a song's speed changes to match another's beat. More than this is easy to hear. */
export const MAX_TEMPO_CHANGE = 0.08;

/** Below this, there's no telling where the beats are. */
const MIN_CLEAR = 1.6;
/** The most the speed is changed on top while the beats still drift, which nobody hears under another song. */
const MAX_NUDGE = 0.025;

const wrap = (value: number, period: number) => ((value % period) + period) % period;
const known = (bpm: number | null | undefined): bpm is number => typeof bpm === "number" && bpm >= 40 && bpm <= 250;

/** How fast to play `next` so its beat fits `current`, or fits every other beat. Null when they're too different. */
export function matchTempo(current: number | null | undefined, next: number | null | undefined): number | null {
  if (!known(current) || !known(next)) return null;
  const [closest] = [1, 0.5, 2].map((times) => (current * times) / next).sort((a, b) => Math.abs(Math.log(a)) - Math.abs(Math.log(b)));
  return Math.abs(closest - 1) <= MAX_TEMPO_CHANGE ? closest : null;
}

/** How much louder it got since the step before, for steps of `stepSeconds`. */
export function onsetsOf(samples: Float32Array, sampleRate: number, stepSeconds: number): number[] {
  const step = Math.max(1, Math.round(sampleRate * stepSeconds));
  const onsets: number[] = [];
  let before: number | null = null;
  for (let at = 0; at + step <= samples.length; at += step) {
    let sum = 0;
    for (let i = at; i < at + step; i++) sum += samples[i] ** 2;
    const loud = Math.sqrt(sum / step);
    onsets.push(before === null ? 0 : Math.max(0, loud - before));
    before = loud;
  }
  return onsets;
}

export interface Onset {
  /** In seconds of the song. */
  at: number;
  strength: number;
}

const SLOT_SECONDS = 0.01;
/** How much of a hit counts for the slots around it, since drums are never exactly on time. */
const BLUR = [0.14, 0.6, 1, 0.6, 0.14];

/** Lays all beats of a tempo over each other. `clear` is how much more happens at the best place than usual. */
function foldBeats(onsets: Onset[], bpm: number): { beatAt: number; clear: number } {
  const period = 60 / bpm;
  const slots = Math.max(8, Math.round(period / SLOT_SECONDS));
  const heard = new Float64Array(slots);
  const times = new Float64Array(slots);
  for (const { at, strength } of onsets) {
    const slot = Math.floor((wrap(at, period) / period) * slots) % slots;
    heard[slot] += strength;
    times[slot]++;
  }
  const level = Array.from(heard, (sum, i) => sum / Math.max(1, times[i]));
  const near = (i: number) => BLUR.reduce((sum, part, k) => sum + part * level[(i + k - 2 + slots) % slots], 0);
  const blurred = level.map((_, i) => near(i));
  const best = blurred.indexOf(Math.max(...blurred));
  const usual = blurred.reduce((sum, v) => sum + v, 0) / slots;
  if (usual <= 0) return { beatAt: 0, clear: 0 };
  // Between two slots, closer to the stronger one
  const [before, after] = [blurred[(best - 1 + slots) % slots], blurred[(best + 1) % slots]];
  const bend = before - 2 * blurred[best] + after;
  const between = bend < 0 ? (0.5 * (before - after)) / bend : 0;
  return { beatAt: wrap(((best + 0.5 + between) / slots) * period, period), clear: blurred[best] / usual };
}

/** One loud hit shouldn't count more than all the others. */
function capped(onsets: Onset[]): Onset[] {
  const most = onsets.map((o) => o.strength).sort((a, b) => b - a)[Math.floor(onsets.length * 0.01)] ?? 0;
  return onsets.map(({ at, strength }) => ({ at, strength: Math.min(most, strength) }));
}

/**
 * Where a beat is, in seconds of the song, when the tempo is known. It's the place where most sudden sounds line
 * up, so it's a good guess and not a fact: songs without drums, or whose tempo moves, can be off. Null without a clear beat.
 */
export function findBeat(onsets: Onset[], bpm: number): number | null {
  const { beatAt, clear } = foldBeats(capped(onsets), bpm);
  return clear < MIN_CLEAR ? null : beatAt;
}

const SLOWEST = 65;
const FASTEST = 180;
/** Most songs are around this tempo, which decides between a tempo and its half or double. */
const USUAL_BPM = 115;

/** The tempo that fits several parts of a song best. Parts of about 12 seconds are exact enough. Null without a clear beat. */
export function findTempo(parts: Onset[][]): number | null {
  const all = parts.filter((part) => part.length > 0).map(capped);
  if (all.length === 0) return null;
  let best = { bpm: 0, score: 0, clear: 0 };
  for (let bpm = SLOWEST; bpm <= FASTEST; bpm += 0.25) {
    const clear = all.reduce((sum, part) => sum + foldBeats(part, bpm).clear, 0) / all.length;
    const score = (clear - 1) * Math.exp(-0.5 * (Math.log2(bpm / USUAL_BPM) / 0.9) ** 2);
    if (score > best.score) best = { bpm, score, clear };
  }
  return best.clear < MIN_CLEAR ? null : best.bpm;
}

/** A tempo in a file is often rounded, or from another master of the song. This much to both sides is looked at. */
const HINT_OFF = 0.015;
const HINT_STEPS = 30;

/** The tempo close to `hint` that fits best. The hint itself when nothing is clear. */
export function nearTempo(parts: Onset[][], hint: number): number {
  const all = parts.filter((part) => part.length > 0).map(capped);
  const clearAt = (bpm: number) => all.reduce((sum, part) => sum + foldBeats(part, bpm).clear, 0) / Math.max(1, all.length);
  let best = { bpm: hint, clear: clearAt(hint) };
  if (best.clear === 0) return hint;
  for (let i = -HINT_STEPS; i <= HINT_STEPS; i++) {
    const bpm = hint * (1 + (i / HINT_STEPS) * HINT_OFF);
    const clear = clearAt(bpm);
    if (clear > best.clear) best = { bpm, clear };
  }
  return best.clear < MIN_CLEAR ? hint : best.bpm;
}

/** So many pairs of beats have to agree, and by this much of a beat, before the tempo is measured over them. */
const LEAST_PAIRS = 3;
const AGREE = 0.08;
/** Further off than this, nobody knows how many beats are in between. */
const MOST_UNSURE = 0.25;

/**
 * Makes a tempo exact by counting the beats between places far apart. `beats` are beats found at even distances, or null
 * where none was clear. It goes from near places to far ones, and stops where they don't agree, such as with a live drummer.
 */
export function exactTempo(beats: (number | null)[], bpm: number): number {
  let period = 60 / bpm;
  for (let apart = 1; apart < beats.length; apart *= 2) {
    const off: number[] = [];
    let counted = 0;
    for (let i = 0; i + apart < beats.length; i++) {
      const [from, to] = [beats[i], beats[i + apart]];
      if (from === null || to === null) continue;
      const count = (to - from) / period;
      off.push(count - Math.round(count));
      counted += Math.round(count);
    }
    if (off.length < LEAST_PAIRS) continue;
    const middle = median(off);
    if (Math.abs(middle) > MOST_UNSURE || median(off.map((v) => Math.abs(v - middle))) > AGREE) break;
    period *= 1 + middle / (counted / off.length);
  }
  return 60 / period;
}

function median(values: number[]): number {
  const sorted = [...values].sort((a, b) => a - b);
  const half = sorted.length >> 1;
  return sorted.length % 2 ? sorted[half] : (sorted[half - 1] + sorted[half]) / 2;
}

/** A song's beats. `beatAt` is one of them, in seconds of the song, and `rate` is how fast it plays. */
export interface Grid {
  bpm: number;
  beatAt: number;
  rate: number;
}

/** Seconds between two beats, as heard. */
export const beatSeconds = ({ bpm, rate }: Grid) => 60 / bpm / rate;

/** How long until the song's next beat is heard, in seconds. */
export const secondsToBeat = (grid: Grid, at: number): number => wrap((grid.beatAt - at) / grid.rate, beatSeconds(grid));

/** How long to wait before `next` starts from its beginning, in seconds, so the beats fall together. */
export function waitForBeat(current: Grid, currentAt: number, next: Grid): number {
  const period = Math.min(beatSeconds(current), beatSeconds(next));
  return wrap((current.beatAt - currentAt) / current.rate - next.beatAt / next.rate, period);
}

/** How many seconds the beats of `next` come too late. Less than 0 when they're early. */
export function beatsLate(current: Grid, currentAt: number, next: Grid, nextAt: number): number {
  const period = Math.min(beatSeconds(current), beatSeconds(next));
  // Counted in beats, because the seconds since a beat say nothing once one song is a little faster
  const beats = (grid: Grid, at: number) => ((at - grid.beatAt) / grid.rate / beatSeconds(grid)) * Math.round(beatSeconds(grid) / period);
  const late = wrap(beats(current, currentAt) - beats(next, nextAt), 1) * period;
  return late > period / 2 ? late - period : late;
}

/** The speed to multiply with until the beats fall together. */
export const nudge = (lateSeconds: number) => 1 + Math.max(-MAX_NUDGE, Math.min(MAX_NUDGE, lateSeconds * 1.5));
