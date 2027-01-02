import { create } from "zustand";
import { LOOP_BOOK_KEY, type LoopSet, readLoopBook } from "@/lib/studio/loopBook";

function load(): LoopSet[] {
  try {
    return readLoopBook(JSON.parse(localStorage.getItem(LOOP_BOOK_KEY) ?? "[]"));
  } catch {
    return [];
  }
}

interface LoopBookStore {
  sets: LoopSet[];
  /** False when there's no room left. Then everything stays as it was. */
  save: (sets: LoopSet[]) => boolean;
  /** A backup can have added some. */
  look: () => void;
}

/** Loops that someone kept on this device. */
export const useLoopBook = create<LoopBookStore>((set) => ({
  sets: load(),
  save: (sets) => {
    try {
      localStorage.setItem(LOOP_BOOK_KEY, JSON.stringify(sets));
    } catch {
      return false;
    }
    set({ sets });
    return true;
  },
  look: () => set({ sets: load() }),
}));
