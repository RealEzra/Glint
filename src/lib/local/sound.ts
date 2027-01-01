import type { EvenVolume } from "@/lib/local/replayGain";
import type { TransitionStyle } from "@/lib/local/transitions";

/** How songs from the library sound. */
export interface SoundSettings {
  evenVolume: EvenVolume;
  /** 1 is the normal speed. */
  speed: number;
  /** Decibels for each of EQUALIZER_BANDS, or null when the equalizer is off. */
  equalizer: number[] | null;
  /** Seconds that songs blend into each other. Desktop only. */
  crossfade: number;
  /** How songs blend while `crossfade` isn't 0. */
  transition: TransitionStyle;
}

export const DEFAULT_SOUND: SoundSettings = { evenVolume: "off", speed: 1, equalizer: null, crossfade: 0, transition: "smooth" };

export const MIN_SPEED = 0.5;
export const MAX_SPEED = 2;

export function readSpeed(saved: unknown): number {
  return typeof saved === "number" && Number.isFinite(saved) ? Math.min(MAX_SPEED, Math.max(MIN_SPEED, saved)) : 1;
}

/** In hertz. Keep these and the filter in step with `Equalizer.kt`. */
export const EQUALIZER_BANDS = [31, 62, 125, 250, 500, 1000, 2000, 4000, 8000, 16000];
export const EQUALIZER_Q = 1.41;
export const MAX_BAND_DB = 12;

export const FLAT = EQUALIZER_BANDS.map(() => 0);

export const EQUALIZER_PRESETS = [
  { id: "flat", label: "Flat", gains: FLAT },
  { id: "bass", label: "More bass", gains: [6, 5, 4, 2, 0, 0, 0, 0, 0, 0] },
  { id: "treble", label: "More treble", gains: [0, 0, 0, 0, 0, 0, 2, 4, 5, 6] },
  { id: "vocals", label: "Vocals", gains: [-3, -2, -1, 1, 3, 4, 4, 3, 1, 0] },
  { id: "rock", label: "Rock", gains: [5, 4, 2, 0, -2, -1, 1, 3, 4, 4] },
  { id: "electronic", label: "Electronic", gains: [5, 4, 1, 0, -2, 1, 0, 1, 4, 5] },
  { id: "acoustic", label: "Acoustic", gains: [3, 3, 2, 1, 1, 1, 2, 2, 2, 1] },
  { id: "quiet", label: "Low volume", gains: [6, 5, 3, 1, 0, 0, 1, 2, 4, 5] },
];

export function readGains(saved: unknown): number[] {
  if (!Array.isArray(saved) || saved.length !== EQUALIZER_BANDS.length) return FLAT;
  return saved.map((db) => (Number.isFinite(db) ? Math.min(MAX_BAND_DB, Math.max(-MAX_BAND_DB, db)) : 0));
}

/** How much louder the equalizer makes a tone, in decibels. */
export function equalizerDb(gains: number[], hertz: number, sampleRate = 48_000): number {
  const at = (2 * Math.PI * hertz) / sampleRate;
  /** Squared size of 1 + x·z⁻¹ + y·z⁻² style polynomials. */
  const size = (a: number, b: number, c: number) =>
    (a + b * Math.cos(at) + c * Math.cos(2 * at)) ** 2 + (b * Math.sin(at) + c * Math.sin(2 * at)) ** 2;
  return gains.reduce((sum, db, i) => {
    const w = (2 * Math.PI * EQUALIZER_BANDS[i]) / sampleRate;
    const alpha = Math.sin(w) / (2 * EQUALIZER_Q);
    const a = 10 ** (db / 40);
    const middle = -2 * Math.cos(w);
    return sum + 10 * Math.log10(size(1 + alpha * a, middle, 1 - alpha * a) / size(1 + alpha / a, middle, 1 - alpha / a));
  }, 0);
}

/** How far everything has to be turned down so the loudest boost can't distort, in decibels. */
export function equalizerHeadroom(gains: number[]): number {
  let most = 0;
  for (let hertz = 20; hertz <= 20_000; hertz *= 1.06) most = Math.max(most, equalizerDb(gains, hertz));
  return most;
}
