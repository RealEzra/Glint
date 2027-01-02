import type { JamMember } from "@/lib/jam/protocol";

/** Two people who listen together this long, just the two of them, share a pair of earphones. */
export const TOGETHER_MS = 20 * 60_000;
/** The computer slept through anything longer than this. */
const LONGEST_STEP_MS = 30_000;

/** The two people of a Jam for two. Someone who lost the connection keeps their place for a while, so that isn't leaving. */
export const jamPair = (members: readonly Pick<JamMember, "id">[]): string | null => (members.length === 2 ? members.map((m) => m.id).sort((a, b) => a - b).join() : null);

export interface PairWatch {
  pair: string | null;
  /** How long both of them heard the same music. */
  heardMs: number;
  at: number;
}

export const NO_PAIR: PairWatch = { pair: null, heardMs: 0, at: 0 };

/** Looked at every few seconds. `hearing` is whether both are there and a song plays. */
export function watchPair(watch: PairWatch, pair: string | null, hearing: boolean, at: number): PairWatch {
  if (pair !== watch.pair) return { pair, heardMs: 0, at };
  const step = Math.min(LONGEST_STEP_MS, Math.max(0, at - watch.at));
  return { pair, heardMs: watch.heardMs + (pair && hearing ? step : 0), at };
}

export const sharesEarphones = ({ pair, heardMs }: PairWatch) => pair !== null && heardMs >= TOGETHER_MS;
