/** How loud a whole song sounds, measured like ReplayGain and streaming services do it (ITU-R BS.1770). */

/** ReplayGain turns songs up or down to this. */
const TARGET_LUFS = -18;
/** Quieter than this is silence. */
const SILENCE_LUFS = -70;
/** Parts this much quieter than the rest don't count. */
const QUIET_LU = 10;
/** Blocks are 0.4 seconds long and start every 0.1 seconds. */
const STEPS_IN_BLOCK = 4;

interface Filter {
  b: [number, number, number];
  a: [number, number];
}

/** Ears hear highs louder and hardly hear the lowest bass. */
function earFilters(rate: number): [Filter, Filter] {
  const k = Math.tan((Math.PI * 1681.974450955533) / rate), q = 0.7071752369554196;
  const high = 10 ** (3.999843853973347 / 20), band = high ** 0.4996667741545416;
  const all = 1 + k / q + k * k;
  const k2 = Math.tan((Math.PI * 38.13547087602444) / rate), q2 = 0.5003270373238773;
  const all2 = 1 + k2 / q2 + k2 * k2;
  return [
    { b: [(high + (band * k) / q + k * k) / all, (2 * (k * k - high)) / all, (high - (band * k) / q + k * k) / all], a: [(2 * (k * k - 1)) / all, (1 - k / q + k * k) / all] },
    { b: [1, -2, 1], a: [(2 * (k2 * k2 - 1)) / all2, (1 - k2 / q2 + k2 * k2) / all2] },
  ];
}

const toLufs = (energy: number) => -0.691 + 10 * Math.log10(energy);

/** In LUFS. Null for silence and for songs shorter than one block. One side alone plays on both speakers, so it counts twice. */
export function songLoudness(sides: Float32Array[], rate: number): number | null {
  const step = Math.round(rate / 10);
  const steps = new Float64Array(Math.floor((sides[0]?.length ?? 0) / step));
  const [shelf, pass] = earFilters(rate);
  for (const side of sides.slice(0, 2)) {
    let x1 = 0, x2 = 0, y1 = 0, y2 = 0, z1 = 0, z2 = 0;
    for (let s = 0; s < steps.length; s++) {
      let sum = 0;
      for (let i = s * step; i < (s + 1) * step; i++) {
        const x = side[i];
        const y = shelf.b[0] * x + shelf.b[1] * x1 + shelf.b[2] * x2 - shelf.a[0] * y1 - shelf.a[1] * y2;
        const z = y - 2 * y1 + y2 - pass.a[0] * z1 - pass.a[1] * z2;
        x2 = x1; x1 = x; y2 = y1; y1 = y; z2 = z1; z1 = z;
        sum += z * z;
      }
      steps[s] += ((sides.length === 1 ? 2 : 1) * sum) / step;
    }
  }
  const blocks: number[] = [];
  for (let s = 0; s + STEPS_IN_BLOCK <= steps.length; s++) blocks.push(steps.subarray(s, s + STEPS_IN_BLOCK).reduce((sum, v) => sum + v, 0) / STEPS_IN_BLOCK);
  const mean = (parts: number[]) => parts.reduce((sum, v) => sum + v, 0) / parts.length;
  const heard = blocks.filter((energy) => energy > 0 && toLufs(energy) > SILENCE_LUFS);
  if (heard.length === 0) return null;
  const quiet = toLufs(mean(heard)) - QUIET_LU;
  return toLufs(mean(heard.filter((energy) => toLufs(energy) > quiet)));
}

/** How much to turn a song up or down, in decibels, the way ReplayGain saves it. */
export const gainFor = (lufs: number) => TARGET_LUFS - lufs;

/** How loud several songs are together. Long songs count more. */
export function albumLoudness(songs: { lufs: number; durationMs: number }[]): number {
  const length = songs.reduce((sum, s) => sum + s.durationMs, 0);
  return 10 * Math.log10(songs.reduce((sum, s) => sum + 10 ** (s.lufs / 10) * s.durationMs, 0) / length);
}
