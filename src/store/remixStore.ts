import { create } from "zustand";
import { toRef } from "@/lib/local/playlists";
import type { LocalTrack } from "@/lib/local/types";
import { mergeRemixes, nextName, readRemixes, type Remix, type RemixTake } from "@/lib/studio/remix";

const KEY = "glint_remixes_v1";

function load(): Remix[] {
  try {
    return readRemixes(JSON.parse(localStorage.getItem(KEY) ?? "[]"));
  } catch {
    return [];
  }
}

interface RemixStore {
  /** Newest first. */
  remixes: Remix[];
  /** These throw when there's no room left to save. */
  add: (track: LocalTrack, take: RemixTake) => Remix;
  rename: (id: string, name: string) => void;
  /** Returns a way to take it back. */
  remove: (id: string) => () => void;
  /** Adds remixes from a backup. */
  restore: (saved: Remix[]) => void;
}

export const useRemixStore = create<RemixStore>((set, get) => {
  const save = (remixes: Remix[]) => {
    try {
      localStorage.setItem(KEY, JSON.stringify(remixes));
    } catch {
      throw new Error("There's no room left to save remixes. Remove some you don't need anymore.");
    }
    set({ remixes });
  };
  return {
    remixes: load(),
    add: (track, take) => {
      const { remixes } = get();
      const name = nextName(remixes.filter((r) => r.path === track.path).map((r) => r.name));
      const made: Remix = { ...toRef(track), ...take, id: crypto.randomUUID(), name, createdAt: Date.now() };
      save([made, ...remixes]);
      return made;
    },
    rename: (id, name) => save(get().remixes.map((r) => (r.id === id ? { ...r, name } : r))),
    remove: (id) => {
      const gone = get().remixes.filter((r) => r.id === id);
      save(get().remixes.filter((r) => r.id !== id));
      return () => save(mergeRemixes(get().remixes, gone));
    },
    restore: (saved) => save(mergeRemixes(get().remixes, saved)),
  };
});
