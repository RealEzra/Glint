import type { DecksView, Side } from "@/lib/local/twoDecks";

/** This far from the exact middle of the slider still counts as the middle. */
const MIDDLE = 0.06;

export type BunnyMood = "sits" | "perky" | "dozes" | "together";

/** Whoever sits on the record that's heard is awake. With both in the middle and on one beat, they're happy together. */
export function bunnyMoods({ left, right, fader, synced }: Pick<DecksView, "fader" | "synced"> & Record<Side, { playing: boolean }>): Record<Side, BunnyMood> {
  const both = left.playing && right.playing;
  if (Math.abs(fader - 0.5) <= MIDDLE) return both && synced ? { left: "together", right: "together" } : { left: "sits", right: "sits" };
  const [heard, other] = fader < 0.5 ? (["left", "right"] as const) : (["right", "left"] as const);
  const moods: Record<Side, BunnyMood> = { left: "sits", right: "sits" };
  moods[heard] = (heard === "left" ? left : right).playing ? "perky" : "sits";
  moods[other] = "dozes";
  return moods;
}
