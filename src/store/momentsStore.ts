import { create } from "zustand";
import { mergeMoments, type Moment, readMoments } from "@/lib/foryou/moments";
import { toRef } from "@/lib/local/playlists";
import type { LocalTrack } from "@/lib/local/types";

const KEY = "glint_moments_v1";

function load(): Moment[] {
  try {
    return readMoments(JSON.parse(localStorage.getItem(KEY) ?? "[]"));
  } catch {
    return [];
  }
}

interface MomentsStore {
  /** Newest first. */
  moments: Moment[];
  /** These throw when there's no room left to save. */
  add: (track: LocalTrack, part: Pick<Moment, "startMs" | "lengthMs" | "note">) => void;
  change: (id: string, part: Pick<Moment, "startMs" | "lengthMs" | "note">) => void;
  /** Returns a way to take it back. */
  remove: (id: string) => () => void;
  /** Adds moments from a backup. */
  restore: (saved: Moment[]) => void;
}

export const useMomentsStore = create<MomentsStore>((set, get) => {
  const save = (moments: Moment[]) => {
    try {
      localStorage.setItem(KEY, JSON.stringify(moments));
    } catch {
      throw new Error("There's no room left to save moments.");
    }
    set({ moments });
  };
  return {
    moments: load(),
    add: (track, part) => save([{ ...toRef(track), ...part, id: crypto.randomUUID(), createdAt: Date.now() }, ...get().moments]),
    change: (id, part) => save(get().moments.map((m) => (m.id === id ? { ...m, ...part } : m))),
    remove: (id) => {
      const gone = get().moments.filter((m) => m.id === id);
      save(get().moments.filter((m) => m.id !== id));
      return () => save(mergeMoments(get().moments, gone));
    },
    restore: (saved) => save(mergeMoments(get().moments, saved)),
  };
});
