import { create } from "zustand";
import { effectsWork } from "@/lib/effects/available";
import { inPlan, type Spot, START, stepAlong, strollTo, type Walk, wayTo } from "@/lib/local/walk";
import { useEffectsStore } from "@/store/effectsStore";
import { usePlayerStore } from "@/store/playerStore";

export const STEP_MS = 80;
/** In parts of the map per second. The map is 100 wide. */
const WALK_SPEED = 22;
const STROLL_SPEED = 7;

interface WalkStore {
  /** Where everything is while it's off, or was before. */
  last: Walk;
  /** Goes from room to room by itself. */
  strolling: boolean;
  setOn: (on: boolean) => void;
  /** Goes there right away, such as under a finger. */
  moveTo: (spot: Spot) => void;
  /** Walks there, through the doors. */
  walkTo: (spot: Spot) => void;
  moveSpeaker: (spot: Spot) => void;
  setStrolling: (on: boolean) => void;
}

const now = () => useEffectsStore.getState().effects.walk;

/** Where you are on the map of the music. What's heard is in the effects, so remixes and "Reset all" know it too. */
export const useWalkStore = create<WalkStore>((set, get) => {
  let way: Spot[] = [];
  let timer: number | undefined;
  /** What this store set by itself, to notice when someone else moves you. */
  let mine: Walk | null = null;

  const put = (walk: Walk | null) => {
    mine = walk;
    if (walk) set({ last: walk });
    useEffectsStore.getState().setEffects({ walk });
  };
  const halt = () => {
    window.clearInterval(timer);
    timer = undefined;
    way = [];
    if (get().strolling) set({ strolling: false });
  };
  const step = () => {
    const { last, strolling } = get();
    if (strolling && !(usePlayerStore.getState().isPlaying && effectsWork())) return;
    if (strolling && way.length === 0) way = wayTo(last, strollTo(last));
    const next = stepAlong(last, way, ((strolling ? STROLL_SPEED : WALK_SPEED) * STEP_MS) / 1000);
    way = next.way;
    put({ ...last, ...inPlan(next.at) });
    if (way.length === 0 && !strolling) halt();
  };
  const start = () => {
    timer ??= window.setInterval(step, STEP_MS);
  };

  useEffectsStore.subscribe(({ effects: { walk } }) => {
    if (walk === mine) return;
    // A remix goes its own way, or everything was reset
    mine = walk;
    halt();
    if (walk) set({ last: walk });
  });

  return {
    last: START,
    strolling: false,
    setOn: (on) => {
      if (!on) halt();
      put(on ? get().last : null);
    },
    moveTo: (spot) => {
      halt();
      put({ ...get().last, ...inPlan(spot) });
    },
    walkTo: (spot) => {
      halt();
      if (!now()) put(get().last);
      way = wayTo(get().last, inPlan(spot));
      start();
    },
    moveSpeaker: (spot) => {
      const { x, y } = inPlan(spot);
      put({ ...get().last, speakerX: x, speakerY: y });
    },
    setStrolling: (on) => {
      halt();
      if (!on) return;
      set({ strolling: true });
      if (!now()) put(get().last);
      start();
    },
  };
});
