import { keyToCamelot } from "@/lib/history/statsRange";

export const NOTES = ["C", "C♯", "D", "D♯", "E", "F", "F♯", "G", "G♯", "A", "A♯", "B"] as const;
/** What keys are mostly called, since D♭ major is easier to read than C♯ major. */
const MAJOR_NAMES = ["C", "D♭", "D", "E♭", "E", "F", "F♯", "G", "A♭", "A", "B♭", "B"];
const MINOR_NAMES = ["C", "C♯", "D", "E♭", "E", "F", "F♯", "G", "G♯", "A", "B♭", "B"];

export interface MusicKey {
  /** From 0 for C to 11 for B. */
  root: number;
  minor: boolean;
}

export const wrap12 = (note: number) => ((note % 12) + 12) % 12;

export const nameKey = ({ root, minor }: MusicKey) => `${(minor ? MINOR_NAMES : MAJOR_NAMES)[root]} ${minor ? "minor" : "major"}`;

/** Reads "F# minor", "Am" or "8A". */
export function readKey(text: string | null | undefined): MusicKey | null {
  const found = keyToCamelot(text ?? undefined);
  if (!found) return null;
  const minor = found.camelot.endsWith("A");
  // One step on the Camelot wheel is a fifth. 8B is C major and 8A is A minor.
  return { root: wrap12((parseInt(found.camelot) - 8) * 7 + (minor ? 9 : 0)), minor };
}

const MAJOR_STEPS = [0, 2, 4, 5, 7, 9, 11];
const MINOR_STEPS = [0, 2, 3, 5, 7, 8, 10];

/** What a key plays when everything is moved by `transpose` half steps, and with `key` always something that fits. */
export function playedNote(shown: number, transpose: number, key: MusicKey | null): number {
  const note = Math.min(127, Math.max(0, shown + transpose));
  return key ? nearestFit(key, note) : note;
}

/** Whether a note belongs to a key. Notes are MIDI numbers, so 60 is the C in the middle. */
export const fits = ({ root, minor }: MusicKey, note: number) => (minor ? MINOR_STEPS : MAJOR_STEPS).includes(wrap12(note - root));

/** The nearest note of a key, the lower one when there are two. */
export function nearestFit(key: MusicKey, note: number): number {
  return [note, note - 1, note + 1].find((n) => fits(key, n)) ?? note;
}

/** Notes outside of this are mostly rumble or overtones. */
const LOWEST_HZ = 65;
const HIGHEST_HZ = 1800;
const QUIET_DB = -85;

/**
 * How strong each of the twelve notes is in a spectrum in decibels. `tune` is how many half steps everything is too
 * high, because a record that turns faster also sounds higher.
 */
export function chromaOf(spectrum: Float32Array, sampleRate: number, tune = 0): number[] {
  const chroma = new Array<number>(12).fill(0);
  const binHz = sampleRate / 2 / spectrum.length;
  const last = Math.min(spectrum.length - 2, Math.ceil(HIGHEST_HZ / binHz));
  for (let i = Math.max(1, Math.floor(LOWEST_HZ / binHz)); i <= last; i++) {
    const db = spectrum[i];
    // Only peaks, or every loud note would also count for its neighbors
    if (db < QUIET_DB || db < spectrum[i - 1] || db < spectrum[i + 1]) continue;
    const [a, c] = [spectrum[i - 1], spectrum[i + 1]];
    const bend = a - 2 * db + c;
    const at = i + (bend < 0 && Number.isFinite(bend) ? (0.5 * (a - c)) / bend : 0);
    const note = 69 + 12 * Math.log2((at * binHz) / 440) - tune;
    const nearest = Math.round(note);
    const off = Math.abs(note - nearest);
    if (off < 0.4) chroma[wrap12(nearest)] += 10 ** (db / 40) * (1 - off);
  }
  return chroma;
}

// How well each note fits a key for most listeners, as measured by Krumhansl and Kessler
const MAJOR_PROFILE = [6.35, 2.23, 3.48, 2.33, 4.38, 4.09, 2.52, 5.19, 2.39, 3.66, 2.29, 2.88];
const MINOR_PROFILE = [6.33, 2.68, 3.52, 5.38, 2.6, 3.53, 2.54, 4.75, 3.98, 2.69, 3.34, 3.17];

function alike(a: number[], b: number[]): number {
  const mean = (all: number[]) => all.reduce((sum, v) => sum + v, 0) / all.length;
  const [ma, mb] = [mean(a), mean(b)];
  let [ab, aa, bb] = [0, 0, 0];
  for (let i = 0; i < a.length; i++) {
    ab += (a[i] - ma) * (b[i] - mb);
    aa += (a[i] - ma) ** 2;
    bb += (b[i] - mb) ** 2;
  }
  return aa > 0 && bb > 0 ? ab / Math.sqrt(aa * bb) : 0;
}

/** Below this, it could be any key. */
const SURE_ENOUGH = 0.55;

/** The key that a song's notes sound most like. Null when it isn't clear, such as for drums alone. */
export function keyFrom(chroma: number[]): MusicKey | null {
  let best: MusicKey | null = null;
  let most = SURE_ENOUGH;
  for (let root = 0; root < 12; root++) {
    const turned = chroma.map((_, i) => chroma[(i + root) % 12]);
    for (const minor of [false, true]) {
      const fit = alike(turned, minor ? MINOR_PROFILE : MAJOR_PROFILE);
      if (fit > most) [best, most] = [{ root, minor }, fit];
    }
  }
  return best;
}

/** Moves a key by some half steps. What's left over, less than half of one, has to be tuned. */
export function moveKey({ root, minor }: MusicKey, by: number): { key: MusicKey; cents: number } {
  const whole = Math.round(by);
  return { key: { root: wrap12(root + whole), minor }, cents: Math.round((by - whole) * 100) };
}
