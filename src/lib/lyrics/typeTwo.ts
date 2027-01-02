import { type TypeGame, type TypeLine, typeText } from "@/lib/lyrics/typeAlong";

/** Two people on one keyboard: the lines take turns between whoever sits on the left and on the right. */
export type Side = 0 | 1;
export const SIDES = ["Left", "Right"] as const;

export interface Tally {
  hits: number;
  wrong: number;
  /** Whole lines. */
  done: number;
}
export type Tallies = readonly [Tally, Tally];

const NOTHING: Tally = { hits: 0, wrong: 0, done: 0 };
export const NO_TALLIES: Tallies = [NOTHING, NOTHING];

export const sideOf = (line: number): Side => (line % 2 === 0 ? 0 : 1);

/** The same as typing alone, and what was typed counts for whoever has the line. */
export function typeForTwo(lines: readonly TypeLine[], game: TypeGame, tallies: Tallies, text: string, atMs: number): { game: TypeGame; tallies: Tallies } {
  let now = game;
  const counts: [Tally, Tally] = [...tallies];
  // One by one, since a phone keyboard can send the end of one line with the start of the next
  for (const key of text.normalize("NFC")) {
    const next = typeText(lines, now, key, atMs);
    const side = sideOf(now.line);
    const { hits, wrong, done } = counts[side];
    counts[side] = { hits: hits + next.hits - now.hits, wrong: wrong + next.wrong - now.wrong, done: done + next.done - now.done };
    now = next;
  }
  return { game: now, tallies: now === game ? tallies : counts };
}

/** From 0 to 100: how much of their own lines each has typed. */
export function partsOf(lines: readonly TypeLine[], tallies: Tallies): [number, number] {
  const part = (side: Side) => {
    const all = lines.reduce((sum, l, i) => sum + (sideOf(i) === side ? l.letters.length : 0), 0);
    return all > 0 ? Math.floor((tallies[side].hits / all) * 100) : 0;
  };
  return [part(0), part(1)];
}

/** Who typed more. With the same part, fewer wrong keys win. Null when it's a tie. */
export function winnerOf(parts: readonly [number, number], tallies: Tallies): Side | null {
  if (parts[0] !== parts[1]) return parts[0] > parts[1] ? 0 : 1;
  if (tallies[0].wrong !== tallies[1].wrong) return tallies[0].wrong < tallies[1].wrong ? 0 : 1;
  return null;
}
