import { create } from "zustand";

const KEY = "glint_effects_v1";

interface Saved {
  /** What moving up on the pad does. */
  padUp: "echo" | "reverb";
  /** Leaves the pad's effects on after letting go. */
  padKeeps: boolean;
  /** How much of the singer karaoke takes away. */
  karaoke: number;
}

interface EffectPrefs extends Saved {
  /** Speed up a little after each loop. Not saved, because loops aren't either. */
  climbing: boolean;
  set: (patch: Partial<Saved>) => void;
  setClimbing: (on: boolean) => void;
}

export const MIN_KARAOKE = 0.3;

function read(): Saved {
  let saved: Partial<Saved> = {};
  try {
    saved = JSON.parse(localStorage.getItem(KEY) ?? "{}") ?? {};
  } catch {
    // Start over
  }
  const { karaoke } = saved;
  return {
    padUp: saved.padUp === "reverb" ? "reverb" : "echo",
    padKeeps: saved.padKeeps === true,
    karaoke: typeof karaoke === "number" && karaoke >= MIN_KARAOKE && karaoke <= 1 ? karaoke : 0.9,
  };
}

export const useEffectPrefs = create<EffectPrefs>((set, get) => ({
  ...read(),
  climbing: false,
  set: (patch) => {
    set(patch);
    const { padUp, padKeeps, karaoke } = get();
    try {
      localStorage.setItem(KEY, JSON.stringify({ padUp, padKeeps, karaoke }));
    } catch {
      // It still works until Glint closes
    }
  },
  setClimbing: (climbing) => set({ climbing }),
}));
