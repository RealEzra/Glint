/** Plays parts of songs back to back. This decides what to do next from what the player reports, and touches nothing itself. */

export interface ReelPart {
  path: string;
  startMs: number;
  endMs: number;
}

export interface ReelState {
  index: number;
  /** `aiming` until the player is really inside the part. */
  phase: "aiming" | "playing";
  /** When this part was asked for. */
  since: number;
  /** When the player was last told where to go. */
  soughtAt: number;
  tries: number;
  /** Since when the position has been right. */
  insideSince: number | null;
  last: { positionMs: number; at: number; isPlaying: boolean } | null;
}

export interface ReelSeen {
  /** What Glint plays, or null for nothing. */
  path: string | null;
  positionMs: number;
  isPlaying: boolean;
  speed: number;
  at: number;
}

/** `next` moves the player on and then seeks. `let-go` leaves the music alone, because someone took over. */
export type ReelMove = "wait" | "seek" | "next" | "finish" | "let-go" | "fail";

const SLACK_MS = 1500;
/** A bigger step than this wasn't the music playing on. */
const JUMP_MS = 2000;
const SETTLED_MS = 500;
const RETRY_MS = 700;
const GIVE_UP_MS = 15_000;

export const startReel = (now: number, index = 0): ReelState => ({
  index, phase: "aiming", since: now, soughtAt: now, tries: 0, insideSince: null, last: null,
});

export function stepReel(parts: ReelPart[], state: ReelState, seen: ReelSeen): { state: ReelState; move: ReelMove } {
  const part = parts[state.index];
  const stay = (change: Partial<ReelState> = {}): { state: ReelState; move: ReelMove } => ({ state: { ...state, ...change }, move: "wait" });
  const seek = (): { state: ReelState; move: ReelMove } => ({
    state: { ...state, phase: "aiming", soughtAt: seen.at, tries: state.tries + 1, insideSince: null, last: null },
    move: "seek",
  });
  const waited = seen.at - state.since;

  if (seen.path !== part.path) {
    // Skipping, or a part at the very end of its song, leads to the next part
    if (seen.path !== null && seen.path === parts[state.index + 1]?.path) return { state: startReel(seen.at, state.index + 1), move: "seek" };
    const changing = seen.path === null || state.index === 0 || seen.path === parts[state.index - 1].path;
    if (state.phase === "aiming" && changing && waited < GIVE_UP_MS) return stay();
    return { state, move: "let-go" };
  }

  const { positionMs, isPlaying, at } = seen;
  const inside = positionMs >= part.startMs - SLACK_MS && positionMs < part.endMs;

  if (state.phase === "aiming") {
    // A song that is still loading, or was paused, isn't lost
    if (!isPlaying) return stay({ since: at, insideSince: null });
    if (inside) {
      const insideSince = state.insideSince ?? at;
      return at - insideSince >= SETTLED_MS
        ? stay({ phase: "playing", insideSince, last: { positionMs, at, isPlaying } })
        : stay({ insideSince });
    }
    if (waited > GIVE_UP_MS) return { state, move: "fail" };
    return at - state.soughtAt >= RETRY_MS ? seek() : stay({ insideSince: null });
  }

  const { last } = state;
  const expected = last ? last.positionMs + (last.isPlaying ? (at - last.at) * seen.speed : 0) : positionMs;
  const jumped = Math.abs(positionMs - expected) > JUMP_MS;
  if (inside) return stay({ last: { positionMs, at, isPlaying } });
  // Files that load slowly begin at the start after all
  if (positionMs < SLACK_MS * 2 && part.startMs > SLACK_MS * 3 && waited < GIVE_UP_MS && state.tries < 5) return seek();
  if (jumped || positionMs < part.startMs) return { state, move: "let-go" };
  if (state.index === parts.length - 1) return { state, move: "finish" };
  return { state: startReel(at, state.index + 1), move: "next" };
}
