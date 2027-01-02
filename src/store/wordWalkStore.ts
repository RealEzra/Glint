import { create } from "zustand";
import type { LocalTrack } from "@/lib/local/types";

export interface WalkStep {
  track: LocalTrack;
  /** The word that led here. Null for where the walk began. */
  word: string | null;
}

interface WordWalkStore {
  on: boolean;
  /** Goes on by itself. */
  wanders: boolean;
  steps: WalkStep[];
  start: () => void;
  stop: () => void;
  setWanders: (wanders: boolean) => void;
  /** Adds a song. A walk that was left for other music begins anew with `from`. */
  step: (from: LocalTrack | null, track: LocalTrack, word: string) => void;
  clear: () => void;
}

/** A walk from song to song by their words. It stays while someone looks at another page. */
export const useWordWalkStore = create<WordWalkStore>((set, get) => ({
  on: false,
  wanders: false,
  steps: [],
  start: () => set({ on: true }),
  stop: () => set({ on: false, wanders: false }),
  setWanders: (wanders) => set({ wanders }),
  step: (from, track, word) => {
    const { steps } = get();
    const goesOn = from && steps[steps.length - 1]?.track.path === from.path;
    set({ steps: [...(goesOn ? steps : from ? [{ track: from, word: null }] : []), { track, word }] });
  },
  clear: () => set({ steps: [] }),
}));
