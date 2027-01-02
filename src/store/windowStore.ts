import { useEffect, useRef } from "react";
import { create } from "zustand";
import type { QuizMode } from "@/lib/foryou/quiz";

/** Windows and panels that search opens, although the player or a page draws them. */
export type AskedWindow = "queue" | "effects" | "sleep" | "alarm" | "practice" | "focus" | "notes" | "lyrics" | "card" | "credits" | "playlist" | "smartPlaylist" | "year" | "daily" | "map" | "crate" | "tape" | "type" | "catch" | `quiz-${QuizMode}`;

/** Longer than a page needs to appear. What nobody could open by then shouldn't pop up later. */
const GIVE_UP_MS = 2000;
let giveUp: ReturnType<typeof setTimeout> | undefined;

export const useWindowStore = create<{ asked: AskedWindow | null; ask: (window: AskedWindow) => void; take: (window: AskedWindow) => boolean }>((set, get) => ({
  asked: null,
  ask: (asked) => {
    clearTimeout(giveUp);
    giveUp = setTimeout(() => set({ asked: null }), GIVE_UP_MS);
    set({ asked });
  },
  /** True for the first one that opens it. */
  take: (window) => {
    if (get().asked !== window) return false;
    clearTimeout(giveUp);
    set({ asked: null });
    return true;
  },
}));

/** Opens a window when search asks for it. Not while `listening` is off, because something else that has the same windows is in front. */
export function useAskedWindow(open: Partial<Record<AskedWindow, () => void>>, listening = true) {
  const asked = useWindowStore((s) => s.asked);
  const latest = useRef(open);
  latest.current = open;
  useEffect(() => {
    if (!asked || !listening) return;
    const run = latest.current[asked];
    if (run && useWindowStore.getState().take(asked)) run();
  }, [asked, listening]);
}
