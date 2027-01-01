import { create } from "zustand";
import { everyTrack, splitHidden } from "@/lib/local/hiddenCopies";
import { keepOnly, loadMeasured, measuredOf, withMeasured } from "@/lib/local/measured";
import { canMeasure, measureSong } from "@/lib/local/measureSong";
import { useLibraryStore } from "@/store/libraryStore";

/** The library shows what was found after this many songs, because every change makes it sort and draw everything again. */
const TELL_EVERY = 25;
/** Lets other work through between two songs. */
const REST_MS = 60;

interface MeasureStore {
  running: boolean;
  /** Songs measured since it started, and how many there are to do. */
  done: number;
  total: number;
  start: () => Promise<void>;
  stop: () => void;
}

/** Songs that weren't measured yet. */
export const songsLeft = (tracks = useLibraryStore.getState().tracks) => tracks.filter((track) => canMeasure(track) && !measuredOf(track));

const showMeasured = () => useLibraryStore.setState((s) => splitHidden(withMeasured(everyTrack(s)), s.hidden));

/** Finds the tempo and loudness of every song in the library, one after another. It can stop at any time and goes on where it was. */
export const useMeasureStore = create<MeasureStore>((set, get) => {
  /** Goes up with every start and stop, so an older round ends by itself. */
  let round = 0;
  return {
    running: false,
    done: 0,
    total: 0,
    start: async () => {
      if (get().running) return;
      const mine = ++round;
      set({ running: true, done: 0, total: 0 });
      await loadMeasured();
      const songs = songsLeft();
      if (mine !== round) return;
      set({ total: songs.length });
      for (const song of songs) {
        await measureSong(song);
        if (mine !== round) return;
        const done = get().done + 1;
        set({ done });
        if (done % TELL_EVERY === 0) showMeasured();
        await new Promise((then) => setTimeout(then, REST_MS));
        if (mine !== round) return;
      }
      await keepOnly(everyTrack(useLibraryStore.getState()));
      showMeasured();
      set({ running: false });
    },
    stop: () => {
      round++;
      set({ running: false });
      showMeasured();
    },
  };
});
