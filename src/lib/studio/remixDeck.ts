import { create } from "zustand";
import type { HoldEffect } from "@/lib/local/effects";
import type { PadBoard } from "@/lib/local/padBoard";
import type { LocalTrack } from "@/lib/local/types";
import { jumped, type Remix, type RemixCut, type RemixEffects, type RemixMove, RemixReader, RemixRecording } from "@/lib/studio/remix";
import { useEffectsStore } from "@/store/effectsStore";
import { useMessageStore } from "@/store/messageStore";
import { usePlayerStore } from "@/store/playerStore";
import { useRemixStore } from "@/store/remixStore";

/** The song starts a little before the remix does. */
const LEAD_MS = 1500;
const LOOK_MS = 10;
/** Pads are started this early, so they come exactly on time. */
const AHEAD_MS = 90;

interface RemixDeckStore {
  /** "opening" is while the pads are cut again. */
  mode: "idle" | "recording" | "opening" | "playing";
  /** The remix that plays. */
  id: string | null;
}

export const useRemixDeck = create<RemixDeckStore>(() => ({ mode: "idle", id: null }));

/** Ends what goes on now. */
let end: ((leaving: boolean) => void) | null = null;

/** Ends a recording and saves it, or stops a remix that plays. `leaving` when its list can't be seen anymore. */
export function stopRemix(leaving = false) {
  end?.(leaving);
}

/** Looks at the song all the time, until it jumps, changes or goes away. */
function follow(board: PadBoard, song: string, look: (ms: number, playing: boolean) => void, onJump: (from: number, to: number | null) => void): () => void {
  let before = board.positionMs;
  let at = performance.now();
  const timer = window.setInterval(() => {
    const { localPlaying, pads, isPlaying } = usePlayerStore.getState();
    if (pads() !== board || localPlaying()?.path !== song) return onJump(before, null);
    const [last, lastAt] = [before, at];
    before = board.positionMs;
    at = performance.now();
    if (jumped(last, before, at - lastAt, board.rate)) onJump(last, before);
    else look(before, isPlaying);
  }, LOOK_MS);
  return () => window.clearInterval(timer);
}

const startMusic = () => {
  const { isPlaying, togglePlay } = usePlayerStore.getState();
  if (!isPlaying) void togglePlay();
};

/** Writes down everything someone does to the song from now on. */
export function recordRemix() {
  stopRemix();
  const { pads, localPlaying } = usePlayerStore.getState();
  const board = pads();
  const track = localPlaying();
  if (!board || !track) return;
  const { effects, held } = useEffectsStore.getState();
  const recording = new RemixRecording(board.positionMs, { effects, held, cut: board.cutNow });

  board.remixing = true;
  board.onMove = (move) => recording.add(move);
  const offEffects = useEffectsStore.subscribe((now, before) => {
    if (now.effects !== before.effects) recording.setEffects(board.positionMs, now.effects);
    if (now.held !== before.held) recording.add({ at: board.positionMs, hold: now.held });
  });
  let last = board.positionMs;
  const offSong = follow(board, track.path, (ms) => {
    last = ms;
    if (recording.full) stopRemix();
  }, (from, to) => {
    // The rest belongs to another place or another song
    last = from;
    stopRemix(to === null);
  });

  end = (leaving) => {
    end = null;
    board.remixing = false;
    board.onMove = () => {};
    offEffects();
    offSong();
    useRemixDeck.setState({ mode: "idle", id: null });
    if (recording.moved) save(track, recording, last, leaving);
    else if (!leaving) useMessageStore.getState().show("You didn't change anything, so there's no remix to save");
  };
  useRemixDeck.setState({ mode: "recording", id: null });
  startMusic();
}

function save(track: LocalTrack, recording: RemixRecording, atMs: number, tell: boolean) {
  try {
    const { name } = useRemixStore.getState().add(track, recording.finish(atMs));
    // Nobody sees it in the list when they've left the Studio
    if (tell) useMessageStore.getState().show(`Saved “${name}” of “${track.title}”`);
  } catch (e) {
    useMessageStore.getState().showError((e as Error).message);
  }
}

/** Cuts the pads of a remix again, the first ones last, because they're needed first. */
async function cutAgain(board: PadBoard, moves: RemixMove[], still: () => boolean) {
  const cuts = new Map<string, RemixCut>();
  for (const move of moves) if ("cut" in move) cuts.set(JSON.stringify(move.cut), move.cut);
  for (const { beats, start, each, words } of [...cuts.values()].reverse()) {
    if (!still()) return;
    await board.cut(beats, { start, each }, words);
  }
}

/** Plays the song with everything that was done to it. The buttons and knobs move along. */
export async function playRemix(remix: Remix) {
  stopRemix();
  const { pads, localPlaying } = usePlayerStore.getState();
  const board = pads();
  const song = localPlaying()?.path;
  if (!board || !song) return;
  const { setEffects, press, release, releaseAll, effects } = useEffectsStore.getState();
  const { compressor: _, ...before } = effects;
  let held: HoldEffect | null = null;
  let offSong = () => {};
  let going = true;
  let tapeTimer: number | undefined;

  end = () => {
    end = null;
    going = false;
    window.clearTimeout(tapeTimer);
    offSong();
    if (useRemixDeck.getState().mode === "playing") {
      board.stop();
      releaseAll();
      setEffects(before);
      board.remixing = false;
    }
    useRemixDeck.setState({ mode: "idle", id: null });
  };
  useRemixDeck.setState({ mode: "opening", id: remix.id });
  await cutAgain(board, remix.moves, () => going);
  if (!going) return;
  if (usePlayerStore.getState().localPlaying()?.path !== song) return stopRemix();

  const hold = (next: HoldEffect | null, forMs?: number) => {
    if (next === held) return;
    window.clearTimeout(tapeTimer);
    tapeTimer = forMs === undefined ? undefined : window.setTimeout(() => hold(null), forMs);
    const last = held;
    held = next;
    // The new one first, or the song would come back for a moment
    if (next) press(next);
    if (last) release(last);
  };
  const reader = new RemixReader(remix);
  const land = (ms: number) => {
    board.stop();
    const state = reader.jump(ms);
    setEffects(state ? (state.fx as RemixEffects) : before);
    // A stopped tape would stay stopped here
    hold(state?.hold && state.hold !== "tape-stop" ? state.hold : null);
    if (state?.cut) board.use(state.cut);
  };
  const play = (move: RemixMove) => {
    if ("fx" in move) setEffects(move.fx);
    else if ("hold" in move) {
      // The clock says when a stopped tape goes on, because the song can get there a little earlier
      if (move.hold || tapeTimer === undefined) hold(move.hold, move.forMs);
    } else if ("cut" in move) board.use(move.cut);
    else if ("up" in move) board.release(move.up, move.at);
    else board.press(move.pad, { repeat: move.repeat === true, backwards: move.backwards === true, atMs: move.at });
  };

  useRemixDeck.setState({ mode: "playing" });
  releaseAll();
  board.remixing = true;
  const start = Math.max(0, remix.fromMs - LEAD_MS);
  void usePlayerStore.getState().seek(start);
  land(start);
  let wasPlaying = true;
  offSong = follow(board, song, (ms, playing) => {
    if (ms >= remix.toMs) return stopRemix();
    // A repeating pad would go on alone
    if (wasPlaying && !playing) board.stop();
    wasPlaying = playing;
    if (playing) for (const move of reader.due(ms, AHEAD_MS * board.rate)) play(move);
  }, (_, to) => {
    if (to === null || to >= remix.toMs) stopRemix();
    else land(to);
  });
  startMusic();
}
