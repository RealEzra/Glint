import type { LocalTrack } from "@/lib/local/types";
import { type Mixtape, sideMs, sideRoom } from "@/lib/tape/mixtape";

/** A to B, back to A, and once more. */
export const TURNS_TO_C = 3;
/** Real tapes were never filled to the second. */
const BRIM_MS = 2 * 60_000;

/** Both sides are as full as sides get. */
export const isBrimful = ({ sides, minutes }: Pick<Mixtape, "sides" | "minutes">): boolean => sides.every((side) => sideRoom(minutes) - sideMs(side) <= BRIM_MS);

/** A song that could follow the last one on the tape, and isn't on it. Null when nothing else is there. */
export async function songForC(tape: Mixtape): Promise<LocalTrack | null> {
  const [{ prepareSongs }, { planMinutes, planQueue }] = await Promise.all([import("@/store/djStore"), import("@/lib/foryou/smartDj")]);
  const { songs } = await prepareSongs();
  const on = new Map(tape.sides.flat().map((song, i) => [song.path, i]));
  const before = songs.filter((s) => on.has(s.track.path)).sort((a, b) => on.get(a.track.path)! - on.get(b.track.path)!);
  // Room for exactly one
  const [song] = planQueue(songs, { arc: "steady", minutes: planMinutes(before) + 0.01, seed: Math.floor(Math.random() * 1e9), now: Date.now() }, before);
  return song?.track ?? null;
}
