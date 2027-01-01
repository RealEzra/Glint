/** The most a song's speed changes to match another's beat. More than this is easy to hear. */
export const MAX_TEMPO_CHANGE = 0.08;

/** Below this, there's no telling where the beats are. */
const MIN_CONFIDENCE = 0.25;
/** The most the speed is changed on top while the beats still drift, which nobody hears under another song. */
const MAX_NUDGE = 0.025;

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

/**
 * Where a beat is, in seconds of the song, when the tempo is known. It's the place where most sudden sounds line
 * up, so it's a good guess and not a fact: songs without drums, or whose tempo moves, can be off. Null without a clear beat.
 */
export function findBeat(onsets: { at: number; strength: number }[], bpm: number): number | null {
  const period = 60 / bpm;
  let [re, im, all] = [0, 0, 0];
  for (const { at, strength } of onsets) {
    const turn = (2 * Math.PI * at) / period;
    re += strength * Math.cos(turn);
    im += strength * Math.sin(turn);
    all += strength;
  }
  if (all <= 0 || Math.hypot(re, im) / all < MIN_CONFIDENCE) return null;
  return wrap((Math.atan2(im, re) / (2 * Math.PI)) * period, period);
}

/** A song's beats. `beatAt` is one of them, in seconds of the song, and `rate` is how fast it plays. */
export interface Grid {
  bpm: number;
  beatAt: number;
  rate: number;
}

const wrap = (value: number, period: number) => ((value % period) + period) % period;

/** Seconds between two beats, as heard. */
export const beatSeconds = ({ bpm, rate }: Grid) => 60 / bpm / rate;

/** How long to wait before `next` starts from its beginning, in seconds, so the beats fall together. */
export function waitForBeat(current: Grid, currentAt: number, next: Grid): number {
  const period = Math.min(beatSeconds(current), beatSeconds(next));
  return wrap((current.beatAt - currentAt) / current.rate - next.beatAt / next.rate, period);
}

/** How many seconds the beats of `next` come too late. Less than 0 when they're early. */
export function beatsLate(current: Grid, currentAt: number, next: Grid, nextAt: number): number {
  const period = Math.min(beatSeconds(current), beatSeconds(next));
  const late = wrap((currentAt - current.beatAt) / current.rate - (nextAt - next.beatAt) / next.rate, period);
  return late > period / 2 ? late - period : late;
}

/** The speed to multiply with until the beats fall together. */
export const nudge = (lateSeconds: number) => 1 + Math.max(-MAX_NUDGE, Math.min(MAX_NUDGE, lateSeconds * 1.5));
