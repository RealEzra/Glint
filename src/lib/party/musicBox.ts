import { type MusicKey, wrap12 } from "@/lib/studio/musicKey";

/** What the hidden track plays. Every tune is old enough to belong to everyone, and only has notes of C major or A minor. */

/** A note in half tones, where 60 is the C in the middle, and how many beats it lasts. */
type Note = readonly [note: number, beats: number];
export interface Tune {
  beatMs: number;
  notes: readonly Note[];
}

/** Brahms's lullaby. */
export const LULLABY: Tune = {
  beatMs: 760,
  notes: [
    [64, 0.5], [64, 0.5], [67, 2], [64, 0.5], [64, 0.5], [67, 2],
    [64, 0.5], [67, 0.5], [72, 1], [71, 1], [69, 1], [69, 1], [67, 1],
    [62, 0.5], [64, 0.5], [65, 1], [62, 1], [62, 0.5], [64, 0.5], [65, 2],
    [62, 0.5], [65, 0.5], [71, 0.5], [69, 0.5], [67, 1], [71, 1], [72, 3],
  ],
};

const AH_VOUS = [60, 60, 67, 67, 69, 69] as const;
const DOWN = [65, 65, 64, 64, 62, 62] as const;
const each = (notes: readonly number[], beats = 1): Note[] => notes.map((note) => [note, beats]);

/** One for each day, from Sunday on. */
export const TUNES: readonly Tune[] = [
  LULLABY,
  // Ah! vous dirai-je, maman, which most people know as a star
  { beatMs: 560, notes: [...each(AH_VOUS), [67, 2], ...each(DOWN), [60, 2], ...each([67, 67, 65, 65, 64, 64]), [62, 2], ...each(AH_VOUS), [67, 2], ...each(DOWN), [60, 3]] },
  // Frère Jacques
  { beatMs: 560, notes: [...each([60, 62, 64, 60, 60, 62, 64, 60, 64, 65]), [67, 2], ...each([64, 65]), [67, 2], ...each([67, 69, 67, 65], 0.5), ...each([64, 60]), ...each([67, 69, 67, 65], 0.5), ...each([64, 60, 60, 55]), [60, 2], ...each([60, 55]), [60, 3]] },
  // Greensleeves
  {
    beatMs: 480,
    notes: [
      [69, 1], [72, 2], [74, 1], [76, 1.5], [77, 0.5], [76, 1], [74, 2], [71, 1], [67, 1.5], [69, 0.5], [71, 1], [72, 2], [69, 1], [69, 1.5], [67, 0.5], [69, 1], [71, 2], [67, 1], [64, 2],
      [69, 1], [72, 2], [74, 1], [76, 1.5], [77, 0.5], [76, 1], [74, 2], [71, 1], [67, 1.5], [69, 0.5], [71, 1], [72, 1.5], [71, 0.5], [69, 1], [67, 1], [64, 1], [67, 1], [69, 4],
    ],
  },
  // Beethoven's ode to joy
  { beatMs: 520, notes: [...each([64, 64, 65, 67, 67, 65, 64, 62, 60, 60, 62, 64]), [64, 1.5], [62, 0.5], [62, 2], ...each([64, 64, 65, 67, 67, 65, 64, 62, 60, 60, 62, 64]), [62, 1.5], [60, 0.5], [60, 3]] },
  // Au clair de la lune
  { beatMs: 540, notes: [...each([60, 60, 60, 62]), [64, 2], [62, 2], ...each([60, 64, 62, 62]), [60, 3], ...each([62, 62, 62, 62]), [57, 2], [57, 2], ...each([62, 60, 59, 57]), [55, 3], ...each([60, 60, 60, 62]), [64, 2], [62, 2], ...each([60, 64, 62, 62]), [60, 4]] },
  // Grieg's Morning Mood
  { beatMs: 420, notes: [...each([67, 64, 62, 60, 62, 64, 67, 64, 62, 60]), ...each([62, 64, 62, 64], 0.5), ...each([67, 64, 67, 69, 64, 69, 67, 64, 62, 60, 62, 64, 67, 64, 62]), [60, 4]] },
];

/** Who heard the first one twice already gets another for each day of the week. */
const ALWAYS_THE_SAME = 2;

/** The notes of one night, as the small comb of a music box plays them, and how long each is waited for in milliseconds. */
export function boxTune(times: number, now: Date, key: MusicKey | null): { note: number; ms: number }[] {
  const { beatMs, notes } = times < ALWAYS_THE_SAME ? LULLABY : TUNES[now.getDay()];
  // In December it sounds like snow
  const snow = now.getMonth() === 11;
  // A minor key has the same notes as the major one three half tones above it. The shorter way there, up or down.
  const up = key ? wrap12(key.root + (key.minor ? 3 : 0)) : 0;
  const shift = (up > 6 ? up - 12 : up) + (snow ? 24 : 12);
  return notes.map(([note, beats]) => ({ note: note + shift, ms: beats * beatMs * (snow ? 1.3 : 1) }));
}

const KEY = "glint_hidden_track_v1";

export function timesHeard(): number {
  try {
    return Number(localStorage.getItem(KEY)) || 0;
  } catch {
    return 0;
  }
}

export function countHeard() {
  try {
    localStorage.setItem(KEY, String(timesHeard() + 1));
  } catch {
    // Then it's the first time once more
  }
}
