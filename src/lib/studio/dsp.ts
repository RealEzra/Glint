/** The math behind the Studio's meters. Nothing here knows about the page, so it can all be tested with plain tones. */

/** Quieter than this counts as silence. */
export const SILENCE_DB = -120;

export const toDb = (amplitude: number) => (amplitude > 1e-6 ? 20 * Math.log10(amplitude) : SILENCE_DB);
export const powerToDb = (power: number) => (power > 1e-12 ? 10 * Math.log10(power) : SILENCE_DB);
export const clamp = (v: number, min: number, max: number) => Math.max(min, Math.min(max, v));

/** What a knob goes through on its way around. */
export interface KnobRange {
  min: number;
  max: number;
  step: number;
  /** Equal turns multiply instead of adding, so short times and low frequencies are easy to set. */
  multiply?: boolean;
}
/** How far around a knob is, from 0 to 1. */
export const knobPart = (value: number, { min, max, multiply }: KnobRange) => clamp(multiply ? Math.log(value / min) / Math.log(max / min) : (value - min) / (max - min), 0, 1);
export function knobValue(part: number, { min, max, step, multiply }: KnobRange): number {
  const at = clamp(part, 0, 1);
  const raw = multiply ? min * (max / min) ** at : min + at * (max - min);
  return clamp(Number((Math.round(raw / step) * step).toFixed(4)), min, max);
}

// ---------------------------------------------------------------- Spectrum

const turns = new Map<number, { cos: Float64Array; sin: Float64Array }>();

function turnsFor(size: number) {
  let table = turns.get(size);
  if (!table) {
    table = { cos: new Float64Array(size / 2), sin: new Float64Array(size / 2) };
    for (let i = 0; i < size / 2; i++) {
      table.cos[i] = Math.cos((2 * Math.PI * i) / size);
      table.sin[i] = -Math.sin((2 * Math.PI * i) / size);
    }
    turns.set(size, table);
  }
  return table;
}

/** A Fourier transform in place. The length has to be a power of two. */
export function fft(re: Float32Array, im: Float32Array) {
  const size = re.length;
  const { cos, sin } = turnsFor(size);
  for (let i = 1, j = 0; i < size; i++) {
    let bit = size >> 1;
    for (; j & bit; bit >>= 1) j ^= bit;
    j ^= bit;
    if (i < j) {
      const r = re[i], m = im[i];
      re[i] = re[j]; im[i] = im[j];
      re[j] = r; im[j] = m;
    }
  }
  for (let length = 2; length <= size; length *= 2) {
    const half = length / 2;
    const step = size / length;
    for (let start = 0; start < size; start += length) {
      for (let k = 0; k < half; k++) {
        const c = cos[k * step], s = sin[k * step];
        const a = start + k, b = a + half;
        const r = re[b] * c - im[b] * s, m = re[b] * s + im[b] * c;
        re[b] = re[a] - r; im[b] = im[a] - m;
        re[a] += r; im[a] += m;
      }
    }
  }
}

/** Turns the latest samples of both sides into one spectrum. A full-scale sine on both sides reads 0 dB. */
export class SpectrumMeter {
  /** Power for each step of `sampleRate / size` hertz. */
  readonly power: Float32Array;
  private re: Float32Array;
  private im: Float32Array;
  private window: Float32Array;

  constructor(readonly size = 8192) {
    this.power = new Float32Array(size / 2);
    this.re = new Float32Array(size);
    this.im = new Float32Array(size);
    this.window = new Float32Array(size);
    for (let i = 0; i < size; i++) this.window[i] = 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / size);
  }

  measure(left: Float32Array, right: Float32Array): Float32Array {
    const { size, re, im, window, power } = this;
    for (let i = 0; i < size; i++) {
      re[i] = left[i] * window[i];
      im[i] = right[i] * window[i];
    }
    fft(re, im);
    // Both sides went through at once, as the real and imaginary part. Their powers add up without taking them apart.
    const scale = 2 / (size / 2) ** 2;
    power[0] = 0;
    for (let k = 1; k < size / 2; k++) {
      const n = size - k;
      power[k] = ((re[k] ** 2 + im[k] ** 2 + re[n] ** 2 + im[n] ** 2) * scale) / 2;
    }
    return power;
  }
}

export const LOWEST_HZ = 20;
export const HIGHEST_HZ = 20_000;

/** Where a frequency sits on a scale on which every octave is equally wide, from 0 to 1. */
export const hertzToPart = (hertz: number) => Math.log(hertz / LOWEST_HZ) / Math.log(HIGHEST_HZ / LOWEST_HZ);
export const partToHertz = (part: number) => LOWEST_HZ * (HIGHEST_HZ / LOWEST_HZ) ** part;

/** Reads a spectrum in `out.length` equal steps of the scale above, in decibels. */
export function readSpectrum(power: Float32Array, sampleRate: number, out: Float32Array) {
  const perHertz = (power.length * 2) / sampleRate;
  let from = partToHertz(0) * perHertz;
  for (let i = 0; i < out.length; i++) {
    const to = partToHertz((i + 1) / out.length) * perHertz;
    let most = 0;
    if (to - from < 2) {
      // Low tones share a step, so glide from one to the next instead of drawing stairs
      const at = clamp((from + to) / 2, 0, power.length - 2);
      const low = Math.floor(at);
      const part = at - low;
      most = Math.exp((1 - part) * Math.log(power[low] + 1e-12) + part * Math.log(power[low + 1] + 1e-12));
    } else {
      const end = Math.min(power.length, Math.ceil(to));
      for (let k = Math.floor(from); k < end; k++) if (power[k] > most) most = power[k];
    }
    out[i] = powerToDb(most);
    from = to;
  }
}

// ---------------------------------------------------------------- Filters

export interface Biquad {
  b0: number; b1: number; b2: number; a1: number; a2: number;
}

/** One filter for one side of the sound. */
export class BiquadFilter {
  private x1 = 0;
  private x2 = 0;
  constructor(public set: Biquad) {}

  next(x: number): number {
    const { b0, b1, b2, a1, a2 } = this.set;
    const y = b0 * x + this.x1;
    this.x1 = b1 * x - a1 * y + this.x2;
    this.x2 = b2 * x - a2 * y;
    return y;
  }
}

/** The same filter as the equalizer's bands. */
export function peaking(hertz: number, db: number, q: number, sampleRate: number): Biquad {
  const w = (2 * Math.PI * hertz) / sampleRate;
  const a = 10 ** (db / 40);
  const alpha = Math.sin(w) / (2 * q);
  const a0 = 1 + alpha / a;
  const middle = (-2 * Math.cos(w)) / a0;
  return { b0: (1 + alpha * a) / a0, b1: middle, b2: (1 - alpha * a) / a0, a1: middle, a2: (1 - alpha / a) / a0 };
}

/** The two filters that make a meter hear like a person: more of the highs, less of the deepest bass (ITU-R BS.1770). */
export function kWeighting(sampleRate: number): [Biquad, Biquad] {
  const shelf = () => {
    const k = Math.tan((Math.PI * 1681.974450955533) / sampleRate);
    const q = 0.7071752369554196;
    const high = 10 ** (3.999843853973347 / 20);
    const band = high ** 0.4996667741545416;
    const a0 = 1 + k / q + k * k;
    return {
      b0: (high + (band * k) / q + k * k) / a0,
      b1: (2 * (k * k - high)) / a0,
      b2: (high - (band * k) / q + k * k) / a0,
      a1: (2 * (k * k - 1)) / a0,
      a2: (1 - k / q + k * k) / a0,
    };
  };
  const highPass = () => {
    const k = Math.tan((Math.PI * 38.13547087602444) / sampleRate);
    const q = 0.5003270373238773;
    const a0 = 1 + k / q + k * k;
    return { b0: 1, b1: -2, b2: 1, a1: (2 * (k * k - 1)) / a0, a2: (1 - k / q + k * k) / a0 };
  };
  return [shelf(), highPass()];
}

// ---------------------------------------------------------------- VU

/** A real VU needle gets to 99% of a steady tone in 300 ms and swings a little past it. */
const VU_DAMPING = 0.81;
const VU_SPEED = 4.03 / 0.3;

/** The needle of one side. */
export class VuNeedle {
  /** The average level. A sine wave reads its own amplitude. */
  level = 0;
  private speed = 0;
  private counted = 0;
  private sum = 0;

  constructor(private sampleRate = 48_000) {}

  add(samples: Float32Array, sampleRate = this.sampleRate) {
    this.sampleRate = sampleRate;
    // The needle is far slower than the sound, so moving it every millisecond is plenty
    const every = Math.max(1, Math.round(sampleRate / 1000));
    const dt = every / sampleRate;
    for (let i = 0; i < samples.length; i++) {
      this.sum += Math.abs(samples[i]);
      if (++this.counted < every) continue;
      const target = ((this.sum / this.counted) * Math.PI) / 2;
      this.sum = this.counted = 0;
      this.speed += (VU_SPEED ** 2 * (target - this.level) - 2 * VU_DAMPING * VU_SPEED * this.speed) * dt;
      this.level = Math.max(0, this.level + this.speed * dt);
    }
  }
}

const KNOCK_SPEED = 30;
const KNOCK_DAMPING = 0.16;
const KNOCK_STEP = 0.002;

/** How far a needle shakes after someone taps its glass, as a part of the scale. */
export class Knock {
  private at = 0;
  private speed = 0;

  hit() {
    this.speed += 4;
  }

  /** Whether it still shakes enough to see. */
  get moving() {
    return Math.abs(this.at) > 0.001 || Math.abs(this.speed) > 0.03;
  }

  next(seconds: number): number {
    for (let left = seconds; left > 0 && this.moving; left -= KNOCK_STEP) {
      this.speed -= (KNOCK_SPEED ** 2 * this.at + 2 * KNOCK_DAMPING * KNOCK_SPEED * this.speed) * KNOCK_STEP;
      this.at += this.speed * KNOCK_STEP;
    }
    if (!this.moving) this.at = this.speed = 0;
    return this.at;
  }
}

/** Where a VU scale has a mark, from 0 (left) to 1 (+3). The needle follows the voltage, so quiet marks crowd together. */
export const vuPart = (db: number) => 10 ** ((db - 3) / 20);

// ---------------------------------------------------------------- Loudness

/** A quarter of a gating block. Each block is 400 ms and starts 100 ms after the one before. */
const STEP_SECONDS = 0.1;
const MOMENTARY_STEPS = 4;
const SHORT_STEPS = 30;
const GATE_LUFS = -70;
const RELATIVE_GATE = -10;
/** Blocks are kept in steps of 0.1 LU, so an evening of music takes no more room than a song. */
const BINS = 800;

const loudness = (power: number) => (power > 0 ? -0.691 + 10 * Math.log10(power) : -Infinity);

/** Loudness as streaming services and broadcasters measure it (ITU-R BS.1770 and EBU R 128). */
export class LoudnessMeter {
  /** Over the last 400 ms, 3 s, and everything since the start. -Infinity for silence. */
  momentary = -Infinity;
  shortTerm = -Infinity;
  integrated = -Infinity;
  /** The highest short-term value. */
  loudest = -Infinity;
  /** The highest level between and on the samples, in dBTP. */
  peakDb = SILENCE_DB;
  /** Seconds measured, without silence. */
  seconds = 0;

  private filters: BiquadFilter[] = [];
  private sampleRate = 0;
  private steps: number[] = [];
  private sum = 0;
  private counted = 0;
  private counts = new Uint32Array(BINS);
  private powers = new Float64Array(BINS);
  private peaks = [new TruePeak(), new TruePeak()];

  /** `onStep` runs after every 100 ms of sound. */
  add(left: Float32Array, right: Float32Array, sampleRate: number, onStep?: () => void) {
    if (sampleRate !== this.sampleRate) this.tune(sampleRate);
    const perStep = Math.round(sampleRate * STEP_SECONDS);
    const [l1, l2, r1, r2] = this.filters;
    for (let i = 0; i < left.length; i++) {
      const l = l2.next(l1.next(left[i]));
      const r = r2.next(r1.next(right[i]));
      this.sum += l * l + r * r;
      if (++this.counted < perStep) continue;
      this.step(this.sum / this.counted);
      this.sum = this.counted = 0;
      onStep?.();
    }
    this.peakDb = Math.max(this.peakDb, toDb(Math.max(this.peaks[0].add(left), this.peaks[1].add(right))));
  }

  reset() {
    this.momentary = this.shortTerm = this.integrated = this.loudest = -Infinity;
    this.peakDb = SILENCE_DB;
    this.seconds = this.sum = this.counted = 0;
    this.steps = [];
    this.counts.fill(0);
    this.powers.fill(0);
  }

  private tune(sampleRate: number) {
    this.sampleRate = sampleRate;
    const [shelf, highPass] = kWeighting(sampleRate);
    this.filters = [shelf, highPass, shelf, highPass].map((set) => new BiquadFilter(set));
    this.sum = this.counted = 0;
  }

  private step(power: number) {
    this.steps.push(power);
    if (this.steps.length > SHORT_STEPS) this.steps.shift();
    if (loudness(power) > GATE_LUFS) this.seconds += STEP_SECONDS;
    const mean = (steps: number[]) => steps.reduce((a, b) => a + b, 0) / steps.length;
    if (this.steps.length >= MOMENTARY_STEPS) {
      const block = mean(this.steps.slice(-MOMENTARY_STEPS));
      this.momentary = loudness(block);
      if (this.momentary > GATE_LUFS) {
        const bin = clamp(Math.floor((this.momentary - GATE_LUFS) * 10), 0, BINS - 1);
        this.counts[bin]++;
        this.powers[bin] += block;
        this.integrated = this.gated();
      }
    }
    if (this.steps.length === SHORT_STEPS) {
      this.shortTerm = loudness(mean(this.steps));
      this.loudest = Math.max(this.loudest, this.shortTerm);
    }
  }

  /** The mean of all blocks, leaving out the ones far quieter than the rest. */
  private gated(): number {
    const from = (first: number) => {
      let count = 0, power = 0;
      for (let i = first; i < BINS; i++) {
        count += this.counts[i];
        power += this.powers[i];
      }
      return count ? loudness(power / count) : -Infinity;
    };
    return from(clamp(Math.floor((from(0) + RELATIVE_GATE - GATE_LUFS) * 10), 0, BINS - 1));
  }
}

const PEAK_PHASES = 4;
const PEAK_TAPS = 12;

/** For each of three points between two samples: how much of the samples around it to take. */
const between = Array.from({ length: PEAK_PHASES - 1 }, (_, p) => {
  const shift = (p + 1) / PEAK_PHASES;
  const taps = Array.from({ length: PEAK_TAPS }, (_, i) => {
    const x = i - (PEAK_TAPS / 2 - 1) - shift;
    const sinc = Math.sin(Math.PI * x) / (Math.PI * x);
    return sinc * Math.cos((Math.PI * x) / (PEAK_TAPS + 1)) ** 2;
  });
  const sum = taps.reduce((a, b) => a + b, 0);
  return Float64Array.from(taps, (t) => t / sum);
});

/** Finds peaks that only appear between samples, once a speaker draws the wave through them. */
export class TruePeak {
  private before = new Float32Array(PEAK_TAPS - 1);
  private joined = new Float32Array(0);

  /** The highest level in this block. */
  add(samples: Float32Array): number {
    const kept = PEAK_TAPS - 1;
    const length = samples.length + kept;
    if (this.joined.length < length) this.joined = new Float32Array(length);
    const all = this.joined.subarray(0, length);
    all.set(this.before);
    all.set(samples, kept);
    let most = 0;
    for (let i = 0; i < samples.length; i++) {
      most = Math.max(most, Math.abs(samples[i]));
      for (const taps of between) {
        let sum = 0;
        for (let t = 0; t < PEAK_TAPS; t++) sum += all[i + t] * taps[t];
        most = Math.max(most, Math.abs(sum));
      }
    }
    this.before.set(all.subarray(all.length - kept));
    return most;
  }
}

// ---------------------------------------------------------------- Stereo and waves

/** How alike both sides are: 1 for the same, 0 for nothing in common, -1 for exactly opposite. Null for silence. */
export function correlation(left: Float32Array, right: Float32Array): number | null {
  let lr = 0, ll = 0, rr = 0;
  for (let i = 0; i < left.length; i++) {
    lr += left[i] * right[i];
    ll += left[i] ** 2;
    rr += right[i] ** 2;
  }
  const size = Math.sqrt(ll * rr);
  if (ll + rr < 1e-8 * left.length) return null;
  // Sound on one side only has nothing to compare it to
  return size < 1e-9 ? 0 : clamp(lr / size, -1, 1);
}

/**
 * Finds where to start drawing a wave so it stands still: the moment it comes up through the middle before its
 * highest swing. Looks at samples from 0 to `range`. 0 when there's nothing to hold on to.
 */
export function findTrigger(samples: Float32Array, range: number, sampleRate: number): number {
  // Only the deep part counts, or every little wiggle would be a new start
  const smooth = 1 - Math.exp((-2 * Math.PI * 180) / sampleRate);
  // Until then the smoothing still follows where it started
  const settled = Math.min(range / 4, sampleRate * 0.005);
  let low = samples[0], lower = samples[0];
  let crossed = -1;
  let swing = 0;
  let best = 0;
  let highest = 1e-4;
  for (let i = 1; i < samples.length; i++) {
    const before = lower;
    low += smooth * (samples[i] - low);
    lower += smooth * (low - lower);
    if (before <= 0 && lower > 0 && i > settled) {
      crossed = i;
      swing = 0;
    }
    if (crossed < 0 || crossed >= range) continue;
    swing = Math.max(swing, lower);
    // Has to be clearly higher, so equal swings don't take turns
    if (swing > highest * 1.05) {
      highest = swing;
      best = crossed;
    }
  }
  return best;
}

/** The browser hands out sound in pieces of this size. */
const QUANTUM = 128;

/**
 * How many samples at the end of `window` are new, when `tail` was the end last time. `expected` comes from the
 * clock, which can be a few pieces off, and a wrong guess would put a click into every meter.
 */
export function freshSamples(window: Float32Array, tail: Float32Array, expected: number): number {
  const fits = (fresh: number) => {
    const from = window.length - fresh - tail.length;
    if (fresh < 0 || from < 0) return false;
    for (let i = 0; i < tail.length; i++) if (window[from + i] !== tail[i]) return false;
    return true;
  };
  for (let off = 0; off <= QUANTUM * 16; off += QUANTUM) {
    if (fits(expected + off)) return expected + off;
    if (fits(expected - off)) return expected - off;
  }
  return Math.min(expected, window.length);
}

// ---------------------------------------------------------------- Tempo

/** A longer wait starts over. */
export const TAP_PAUSE_MS = 2200;

/** The tempo of taps at these times, in milliseconds. Null until there are enough. */
export function tapTempo(taps: number[]): number | null {
  if (taps.length < 3) return null;
  const gaps = taps.slice(1).map((at, i) => at - taps[i]);
  const middle = [...gaps].sort((a, b) => a - b)[Math.floor(gaps.length / 2)];
  // One slip doesn't count
  const steady = gaps.filter((gap) => Math.abs(gap - middle) < middle * 0.25);
  const bpm = 60_000 / (steady.reduce((a, b) => a + b, 0) / steady.length);
  return bpm >= 30 && bpm <= 320 ? bpm : null;
}

/** Adds a tap, starting over after a pause. */
export function addTap(taps: number[], at: number): number[] {
  const last = taps[taps.length - 1];
  return last !== undefined && at - last > TAP_PAUSE_MS ? [at] : [...taps.slice(-11), at];
}

// ---------------------------------------------------------------- Tape

/** How far the tape is wound on each side, as part of the largest spool. The length of tape stays the same. */
export function spools(progress: number, core = 0.42): { left: number; right: number } {
  const p = clamp(progress, 0, 1);
  const size = (part: number) => Math.sqrt(core ** 2 + part * (1 - core ** 2));
  return { left: size(1 - p), right: size(p) };
}
