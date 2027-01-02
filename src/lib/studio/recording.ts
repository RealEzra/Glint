/** Puts together what was recorded from the instrument and from the song, which have clocks of their own. */

export interface Piece {
  /** Where it is in its clock, in samples. */
  frame: number;
  /** Left and right in turns. */
  samples: Int16Array;
}

/** A stretch in which a clock ran without a stop. */
export interface Stretch {
  /** How far its clock is ahead of the page's, in seconds. */
  ahead: number;
  pieces: Piece[];
}

/** A clock that was off by more than this stood still for a while. */
const STOPPED_SECONDS = 0.25;

/**
 * One recorded sound. Its clock moves in small jumps, so looking at it once isn't enough: it's right just after a jump,
 * which is when it's furthest ahead.
 */
export class Source {
  readonly stretches: Stretch[] = [];
  /** `delay` is how long it takes from there to someone's ears, in seconds. */
  constructor(readonly rate: number, public delay: number) {}

  /** Both are in seconds: the sound's own clock, and the page's. */
  look(clock: number, page: number) {
    const ahead = clock - page;
    const last = this.stretches[this.stretches.length - 1];
    if (!last || ahead < last.ahead - STOPPED_SECONDS) this.stretches.push({ ahead, pieces: [] });
    else last.ahead = Math.max(last.ahead, ahead);
  }

  add(piece: Piece) {
    this.stretches[this.stretches.length - 1]?.pieces.push(piece);
  }
}

/** Mixes everything that was heard between two moments of the page's clock, in seconds. 16 bits, left and right in turns. */
export function mix(sources: readonly Source[], from: number, to: number, rate: number, peak: number): Int16Array<ArrayBuffer> {
  const length = Math.max(0, Math.round((to - from) * rate));
  const sum = new Float32Array(length * 2);
  for (const { stretches, rate: own, delay } of sources) {
    const step = own / rate;
    for (const { ahead, pieces } of stretches) {
      // The same for a whole stretch, so nothing is left out or doubled between two pieces
      const start = Math.round((delay - ahead - from) * rate);
      for (const { frame, samples } of pieces) {
        const count = samples.length / 2;
        const last = count - 1;
        const first = Math.ceil(frame / step);
        for (let i = first; i * step < frame + count; i++) {
          const at = start + i;
          if (at < 0 || at >= length) continue;
          const exact = i * step - frame;
          const k = Math.floor(exact);
          const next = Math.min(last, k + 1);
          const part = exact - k;
          sum[at * 2] += samples[k * 2] * (1 - part) + samples[next * 2] * part;
          sum[at * 2 + 1] += samples[k * 2 + 1] * (1 - part) + samples[next * 2 + 1] * part;
        }
      }
    }
  }
  const most = sum.reduce((m, v) => Math.max(m, Math.abs(v)), 0);
  const gain = most > 0 ? (peak * 32767) / most : 1;
  const out = new Int16Array(length * 2);
  for (let i = 0; i < sum.length; i++) out[i] = Math.round(sum[i] * gain);
  return out;
}
