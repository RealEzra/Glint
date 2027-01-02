/** Held keys played one after another, in time with the song. */
import { fits, type MusicKey } from "@/lib/studio/musicKey";

export const ARP_ORDERS = [
  { id: "up", name: "Up" },
  { id: "down", name: "Down" },
  { id: "both", name: "Up and down" },
  { id: "random", name: "Random" },
] as const;
export type ArpOrder = (typeof ARP_ORDERS)[number]["id"];

/** How many beats each note has. */
export const ARP_STEPS = [
  { beats: 1, name: "1/4" },
  { beats: 0.5, name: "1/8" },
  { beats: 0.25, name: "1/16" },
] as const;
export type ArpBeats = (typeof ARP_STEPS)[number]["beats"];

/** One key is enough: it gets the chord that the song's key has there. Several keys stay as they are. */
export function arpNotes(held: readonly number[], key: MusicKey | null): number[] {
  const notes = [...new Set(held)].sort((a, b) => a - b);
  if (notes.length !== 1) return notes;
  const [first] = notes;
  // A fifth and an octave go with anything
  if (!key || !fits(key, first)) return [first, first + 7, first + 12];
  const scale = Array.from({ length: 12 }, (_, i) => first + i).filter((n) => fits(key, n));
  return [first, scale[2], scale[4], first + 12];
}

/** Which of the notes comes at a step. `before` is the one from the step before, which chance doesn't repeat. */
export function arpAt(order: ArpOrder, count: number, step: number, before: number | null, random: () => number): number {
  if (count < 2) return 0;
  switch (order) {
    case "up":
      return step % count;
    case "down":
      return count - 1 - (step % count);
    case "both": {
      const turn = step % (2 * count - 2);
      return turn < count ? turn : 2 * count - 2 - turn;
    }
    case "random": {
      if (before === null || before >= count) return Math.floor(random() * count);
      const other = Math.floor(random() * (count - 1));
      return other >= before ? other + 1 : other;
    }
  }
}
