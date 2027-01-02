import { create } from "zustand";

/** Something goes back and forth in the song, so the next one may not blend in before its end. */
export const useSongHold = create<{ held: boolean }>(() => ({ held: false }));
