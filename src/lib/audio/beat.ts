/** How suddenly the sound got louder at one moment. */
export interface Onset {
  /** In milliseconds. */
  at: number;
  strength: number;
}

export interface Beat {
  bpm: number;
  /** When one of the beats was, in milliseconds. The others follow from the BPM. */
  beatAt: number;
  /** How regular the sound is, from 0 to 1. */
  confidence: number;
}

const MIN_BPM = 60;
const MAX_BPM = 190;
/** Most songs are around this tempo, which decides between a tempo and its half or double. */
const USUAL_BPM = 125;
const WINDOW_MS = 10_000;
const MIN_HEARD_MS = 5000;
const GRID_MS = 20;
const MIN_CONFIDENCE = 0.3;

/** Compares two frames of levels. Bass counts more, because kick drums usually carry the beat. */
export function onsetStrength(before: number[], now: number[]): number {
  let sum = 0;
  let weights = 0;
  for (let i = 0; i < now.length; i++) {
    const weight = i < now.length / 4 ? 3 : 1;
    sum += Math.max(0, now[i] - (before[i] ?? 0)) * weight;
    weights += weight;
  }
  return weights ? sum / weights : 0;
}

/** Spreads the onsets over even steps, and takes away the average around each so only the peaks are left. */
function toGrid(onsets: Onset[]): Float64Array {
  const start = onsets[0].at;
  const size = Math.floor((onsets[onsets.length - 1].at - start) / GRID_MS) + 1;
  const even = new Float64Array(size);
  for (let i = 0, next = 1; i < size; i++) {
    const at = start + i * GRID_MS;
    while (next < onsets.length - 1 && onsets[next].at < at) next++;
    const [a, b] = [onsets[next - 1], onsets[next]];
    const part = b.at > a.at ? Math.min(1, Math.max(0, (at - a.at) / (b.at - a.at))) : 1;
    even[i] = a.strength * (1 - part) + b.strength * part;
  }
  const sums = new Float64Array(size + 1);
  for (let i = 0; i < size; i++) sums[i + 1] = sums[i] + even[i];
  const reach = 400 / GRID_MS;
  const peaks = even.map((value, i) => {
    const from = Math.max(0, i - reach);
    const to = Math.min(size, i + reach + 1);
    return Math.max(0, value - (sums[to] - sums[from]) / (to - from));
  });
  // One loud jump, like the music starting, shouldn't drown out the beats
  const usualPeak = peaks.slice().sort()[Math.floor(size * 0.95)];
  return peaks.map((value) => Math.min(value, usualPeak * 1.5));
}

/**
 * Estimates the tempo and where the beats fall from the last ten seconds.
 * Null when there's too little to go on or no steady beat.
 */
export function estimateBeat(all: Onset[]): Beat | null {
  if (all.length < 2) return null;
  const end = all[all.length - 1].at;
  const onsets = all.filter((o) => o.at >= end - WINDOW_MS);
  if (end - onsets[0].at < MIN_HEARD_MS) return null;
  const start = onsets[0].at;
  const grid = toGrid(onsets);
  const size = grid.length;
  const mean = grid.reduce((a, b) => a + b, 0) / size;
  const variance = grid.reduce((sum, v) => sum + (v - mean) ** 2, 0) / size;
  if (variance < 1e-7) return null;

  // How much the sound is like itself after each wait
  const longest = Math.min(Math.floor(size * 0.6), Math.ceil((4 * 60_000) / MIN_BPM / GRID_MS) + 1);
  const alike = Array.from({ length: longest + 1 }, (_, lag) => {
    let sum = 0;
    for (let i = lag; i < size; i++) sum += (grid[i] - mean) * (grid[i - lag] - mean);
    return sum / (size - lag) / variance;
  });
  const alikeAfter = (ms: number) => {
    const lag = ms / GRID_MS;
    const low = Math.floor(lag);
    return low + 1 > longest ? null : alike[low] * (1 - (lag - low)) + alike[low + 1] * (lag - low);
  };
  /** A real beat is still there after two, three and four beats. */
  const steadiness = (bpm: number) => {
    const found = [1, 2, 3, 4].map((beats) => alikeAfter((beats * 60_000) / bpm)).filter((v) => v !== null);
    return found.reduce((a, b) => a + b, 0) / found.length;
  };

  let bpm = 0;
  let best = 0;
  for (let tempo = MIN_BPM; tempo <= MAX_BPM; tempo += 0.5) {
    const score = steadiness(tempo) * Math.exp(-0.5 * (Math.log2(tempo / USUAL_BPM) / 0.9) ** 2);
    if (score > best) [bpm, best] = [tempo, score];
  }
  if (!bpm) return null;
  // Hits that are just as strong halfway are beats too
  if (bpm * 2 <= MAX_BPM && steadiness(bpm * 2) > steadiness(bpm) * 0.85) bpm *= 2;
  const confidence = Math.min(1, steadiness(bpm));
  if (confidence < MIN_CONFIDENCE) return null;

  // Find the wave that lines up best with the peaks. Later ones count more, so it recovers after a skip.
  const fit = (tempo: number) => {
    const turn = (2 * Math.PI * GRID_MS * tempo) / 60_000;
    let re = 0;
    let im = 0;
    for (let i = 0; i < size; i++) {
      const value = grid[i] * (0.4 + (0.6 * i) / size);
      re += value * Math.cos(turn * i);
      im += value * Math.sin(turn * i);
    }
    return { size: Math.hypot(re, im), phase: Math.atan2(im, re) / (2 * Math.PI) };
  };
  let exact = { tempo: bpm, ...fit(bpm) };
  for (let tempo = bpm * 0.97; tempo <= bpm * 1.03; tempo += 0.1) {
    const found = fit(tempo);
    if (found.size > exact.size) exact = { tempo, ...found };
  }
  return { bpm: exact.tempo, beatAt: start + (exact.phase * 60_000) / exact.tempo, confidence };
}

/** How far it is from one beat (0) to the next (1). */
export function beatPhase({ bpm, beatAt }: Pick<Beat, "bpm" | "beatAt">, now: number): number {
  const beats = ((now - beatAt) * bpm) / 60_000;
  return beats - Math.floor(beats);
}

export interface Levels {
  bands: number[];
  bass: number;
  energy: number;
}

/** Lifts the levels on each beat and lets them drop until the next. Silence stays silent. */
export function withBeat({ bands, bass, energy }: Levels, phase: number): Levels {
  const pulse = (1 - phase) ** 3;
  const lift = (level: number, amount: number) => Math.min(1, level * (1 - amount / 3 + pulse * amount));
  return {
    // Bass moves the most
    bands: bands.map((level, i) => lift(level, 0.55 - 0.3 * (i / Math.max(1, bands.length - 1)))),
    bass: lift(bass, 0.6),
    energy: lift(energy, 0.45),
  };
}

const CHECK_EVERY_MS = 1000;
const SILENCE_MS = 1500;
const SILENT_LEVEL = 0.01;

const near = (a: number, b: number) => Math.abs(a / b - 1) < 0.04;

/** Follows the beat while sound comes in. */
export class BeatTracker {
  private onsets: Onset[] = [];
  private last: { at: number; bands: number[] } | null = null;
  private heardAt = 0;
  private checkedAt = 0;
  private candidate: Beat | null = null;
  private tempos: number[] = [];
  /** The beat right now, or null when there's no steady one. */
  beat: Beat | null = null;

  /** The song's tempo so far. It stays through pauses and quiet parts. */
  get bpm(): number | null {
    if (this.tempos.length < 3) return null;
    const sorted = [...this.tempos].sort((a, b) => a - b);
    return Math.round(sorted[Math.floor(sorted.length / 2)]);
  }

  add(bands: number[], at: number) {
    if (bands.some((level) => level > SILENT_LEVEL)) this.heardAt = at;
    else if (at - this.heardAt > SILENCE_MS) return this.forgetBeat();

    // After a gap, like when the computer slept, it starts over
    if (this.last && at - this.last.at > SILENCE_MS) this.forgetBeat();

    if (this.last) {
      // The sound started somewhere between the two frames
      this.onsets.push({ at: (this.last.at + at) / 2, strength: onsetStrength(this.last.bands, bands) });
      while (this.onsets[0].at < at - WINDOW_MS) this.onsets.shift();
    }
    this.last = { at, bands };
    if (at - this.checkedAt < CHECK_EVERY_MS) return;
    this.checkedAt = at;

    const found = estimateBeat(this.onsets);
    // Two in a row have to agree, so noise doesn't pass for a beat
    this.beat = found && this.candidate && near(found.bpm, this.candidate.bpm) ? found : null;
    this.candidate = found;
    if (this.beat) this.tempos = [...this.tempos, this.beat.bpm].slice(-60);
  }

  /** For a new song. */
  reset() {
    this.forgetBeat();
    this.tempos = [];
  }

  private forgetBeat() {
    this.onsets = [];
    this.last = null;
    this.beat = null;
    this.candidate = null;
  }
}
