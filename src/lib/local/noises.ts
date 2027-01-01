/** Sounds between songs, made from random numbers so Glint needs no files for them. */
export type NoiseKind = "static" | "backspin" | "needle";

type Random = () => number;

const MAKERS: Record<NoiseKind, (length: number, sampleRate: number, random: Random) => Float32Array<ArrayBuffer>> = {
  /** Someone turns the dial of a radio. */
  static(length, sampleRate, random) {
    const out = new Float32Array(length);
    let [low, whistleAt, crackle] = [0, 0, 0];
    for (let i = 0; i < length; i++) {
      const part = i / length;
      const seconds = i / sampleRate;
      const white = random() * 2 - 1;
      low += (white - low) * 0.35;
      if (random() < 14 / sampleRate) crackle = 1;
      crackle *= 0.997;
      // Stations whistle as the dial passes them
      whistleAt += (2 * Math.PI * (900 + 1300 * Math.abs(Math.sin(part * 5.5)))) / sampleRate;
      const whistle = Math.sin(whistleAt) * 0.05 * Math.max(0, Math.sin(part * Math.PI * 3)) ** 2;
      const drift = 0.72 + 0.28 * Math.sin(2 * Math.PI * 2.3 * seconds);
      out[i] = (low * 0.45 * drift + white * crackle * 0.18 + whistle) * swell(part, 0.08, 0.4);
    }
    return out;
  },

  /** A record that's pulled back under the needle: a rush that gets higher, then lower. */
  backspin(length, sampleRate, random) {
    const out = new Float32Array(length);
    let [band, low] = [0, 0];
    for (let i = 0; i < length; i++) {
      const part = i / length;
      const hertz = 350 + 2200 * Math.sin(Math.PI * Math.min(1, part * 1.15)) ** 1.5;
      const f = 2 * Math.sin((Math.PI * hertz) / sampleRate);
      const high = random() * 2 - 1 - low - 0.35 * band;
      band += f * high;
      low += f * band;
      out[i] = band * 0.24 * swell(part, 0.15, 0.35);
    }
    return out;
  },

  /** The needle lands with a soft thump, and dust crackles until the music covers it. */
  needle(length, sampleRate, random) {
    const out = new Float32Array(length);
    let [pop, rumble] = [0, 0];
    for (let i = 0; i < length; i++) {
      const seconds = i / sampleRate;
      const fade = (1 - i / length) ** 1.5;
      const white = random() * 2 - 1;
      rumble += (white - rumble) * 0.02;
      if (random() < 22 / sampleRate) pop = (random() * 2 - 1) * (0.1 + random() ** 3 * 0.4);
      pop *= 0.86;
      const thump = Math.sin(2 * Math.PI * 62 * seconds) * Math.exp(-seconds * 28) * 0.4 * Math.min(1, seconds * 400);
      out[i] = thump + (pop + rumble * 0.2 + white * 0.007) * fade;
    }
    return out;
  },
};

/** Rises and falls softly, so it doesn't click. */
const swell = (part: number, rise: number, fall: number) => Math.min(1, part / rise, (1 - part) / fall);

export const makeNoise = (kind: NoiseKind, ms: number, sampleRate: number, random: Random = Math.random) =>
  MAKERS[kind](Math.max(1, Math.round((ms / 1000) * sampleRate)), sampleRate, random);
