import { create } from "zustand";
import { normalizeText } from "@/lib/local/libraryIndex";
import type { LocalTrack } from "@/lib/local/types";
import { usePlayerStore } from "@/store/playerStore";

/** A song with something to say about it while it plays. */
export interface ProgramSong {
  track: LocalTrack;
  /** Short, like "11:42 PM" or "A year ago this week". */
  title: string;
  text: string;
}

interface ProgramStore {
  name: string;
  songs: ProgramSong[];
  /** Which of them plays, or -1 for a song from elsewhere. */
  place: number;
  play: (name: string, songs: ProgramSong[]) => Promise<void>;
  /** The music goes on without the words. */
  stop: () => void;
}

/** One song from elsewhere can be someone's wish. After this many, other music is on. */
const MOST_OTHERS = 3;

const keyOf = ({ title, artist }: { title: string; artist: string }) => normalizeText(`${title}|${artist}`);

/** Where a program is, by the song that plays. A song can be in it twice, so the next place counts first. */
export function placeOf(keys: readonly string[], place: number, key: string): number {
  if (keys[place] === key) return place;
  const next = keys.indexOf(key, place + 1);
  return next >= 0 ? next : keys.lastIndexOf(key, Math.max(0, place));
}

/** Songs in an order that was made for them, such as an evening from the history, with a line about each. */
export const useProgramStore = create<ProgramStore>((set, get) => {
  let stopWatching: (() => void) | null = null;
  let turn = 0;
  const stop = () => {
    turn++;
    stopWatching?.();
    stopWatching = null;
    if (get().songs.length > 0) set({ name: "", songs: [], place: -1 });
  };
  return {
    name: "",
    songs: [],
    place: -1,
    play: async (name, songs) => {
      stop();
      if (songs.length === 0) return;
      const mine = turn;
      const playing = usePlayerStore.getState().track;
      const before = playing && keyOf(playing);
      await usePlayerStore.getState().playLocalTracks(songs.map((s) => s.track), { startIndex: 0, shuffle: false });
      if (mine !== turn) return;
      const keys = songs.map((s) => keyOf(s.track));
      let last = 0;
      let others = 0;
      let heard: string | null = null;
      const look = () => {
        const { track } = usePlayerStore.getState();
        const key = track && keyOf(track);
        if (key === heard) return;
        // The song from before can still be there for a moment
        if (heard === null && key === before && key !== keys[0]) return;
        heard = key;
        if (!key) return set({ place: -1 });
        const place = placeOf(keys, last, key);
        others = place < 0 ? others + 1 : 0;
        if (others >= MOST_OTHERS) return stop();
        if (place >= 0) last = place;
        set({ place });
      };
      set({ name, songs });
      stopWatching = usePlayerStore.subscribe(look);
      look();
    },
    stop,
  };
});
