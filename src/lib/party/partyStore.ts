import { create } from "zustand";
import { readReached } from "@/lib/party/surprises";
import { useAppStore } from "@/store/appStore";

const REACHED_KEY = "glint_milestone_v1";

interface PartyStore {
  /** The cat sits on the player bar. */
  cat: boolean;
  callCat: () => void;
  sendCatAway: () => void;
  /** The song that has dust on its cover. */
  dusty: string | null;
  setDusty: (song: string | null) => void;
  /** The dust is off, and doesn't come back when the same song starts again. */
  cleanDust: () => void;
  /** The highest number of plays that was celebrated or passed. */
  reached: number;
  setReached: (reached: number) => void;
}

function savedReached(): number {
  try {
    return readReached(localStorage.getItem(REACHED_KEY));
  } catch {
    return 0;
  }
}

/** Songs that were wiped since Glint started. They may not have played for long enough to be in the history. */
const cleaned = new Set<string>();

export const usePartyStore = create<PartyStore>((set, get) => ({
  cat: false,
  callCat: () => {
    if (useAppStore.getState().surprises) set({ cat: true });
  },
  sendCatAway: () => set({ cat: false }),
  dusty: null,
  setDusty: (song) => set({ dusty: song && !cleaned.has(song) ? song : null }),
  cleanDust: () => {
    const { dusty } = get();
    if (dusty) cleaned.add(dusty);
    set({ dusty: null });
  },
  reached: savedReached(),
  setReached: (reached) => {
    set({ reached });
    try {
      localStorage.setItem(REACHED_KEY, String(reached));
    } catch {
      // Then it's only known until Glint closes
    }
  },
}));
