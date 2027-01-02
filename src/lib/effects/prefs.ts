import { create } from "zustand";
import type { Snap } from "@/lib/local/road";

const KEY = "glint_effects_v1";

interface Saved {
  /** What moving up on the pad does. */
  padUp: "echo" | "reverb";
  /** Leaves the pad's effects on after letting go. */
  padKeeps: boolean;
  /** How much of the singer karaoke takes away. */
  karaoke: number;
  /** Where a hand on the song ahead puts things. */
  snap: Snap;
  /** How many beats of it are shown. */
  ahead: number;
}

interface EffectPrefs extends Saved {
  /** Speed up a little after each loop. Not saved, because loops aren't either. */
  climbing: boolean;
  set: (patch: Partial<Saved>) => void;
  setClimbing: (on: boolean) => void;
}

export const MIN_KARAOKE = 0.3;
export const USUAL_AHEAD = 32;
const [LEAST_AHEAD, MOST_AHEAD] = [8, 128];
export const aheadIn = (beats: number) => Math.max(LEAST_AHEAD, Math.min(MOST_AHEAD, beats));

function read(): Saved {
  let saved: Partial<Saved> = {};
  try {
    saved = JSON.parse(localStorage.getItem(KEY) ?? "{}") ?? {};
  } catch {
    // Start over
  }
  const { karaoke, ahead } = saved;
  return {
    padUp: saved.padUp === "reverb" ? "reverb" : "echo",
    padKeeps: saved.padKeeps === true,
    karaoke: typeof karaoke === "number" && karaoke >= MIN_KARAOKE && karaoke <= 1 ? karaoke : 0.9,
    snap: saved.snap === "beat" ? "beat" : "bar",
    ahead: typeof ahead === "number" && ahead > 0 ? aheadIn(ahead) : USUAL_AHEAD,
  };
}

export const useEffectPrefs = create<EffectPrefs>((set, get) => ({
  ...read(),
  climbing: false,
  set: (patch) => {
    set(patch);
    const { padUp, padKeeps, karaoke, snap, ahead } = get();
    try {
      localStorage.setItem(KEY, JSON.stringify({ padUp, padKeeps, karaoke, snap, ahead }));
    } catch {
      // It still works until Glint closes
    }
  },
  setClimbing: (climbing) => set({ climbing }),
}));
