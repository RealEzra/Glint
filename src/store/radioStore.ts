import { create } from "zustand";
import { planHour, type RadioIdeas, radioIdeas, type RadioSong, swapRadioSong } from "@/lib/foryou/radioHour";
import { calendarNow } from "@/lib/clock";
import { TrackFinder } from "@/lib/local/playlists";
import { prepareSongs } from "@/store/djStore";
import { useExtrasStore } from "@/store/extrasStore";
import { type ProgramSong, useProgramStore } from "@/store/programStore";

interface RadioStore {
  hour: RadioSong[] | null;
  /** What goes to the player. The same list stays in `programStore` while it's on. */
  program: ProgramSong[] | null;
  busy: boolean;
  /** There was too little to say about the library. */
  failed: boolean;
  make: () => Promise<void>;
  swap: (index: number) => boolean;
  play: () => Promise<void>;
  close: () => void;
}

const NAME = "Your hour of radio";
let ideas: RadioIdeas = new Map();
const newSeed = () => Math.floor(Math.random() * 2 ** 31);

/** An hour made from the listening history. It stays while someone looks at other pages. */
export const useRadioStore = create<RadioStore>((set, get) => ({
  hour: null,
  program: null,
  busy: false,
  failed: false,
  make: async () => {
    if (get().busy) return;
    set({ busy: true });
    try {
      const { songs } = await prepareSongs();
      const finder = new TrackFinder(songs.map((s) => s.track));
      ideas = radioIdeas(songs, useExtrasStore.getState().listeningHistory, calendarNow().getTime(), (p) => finder.findSong(p.name, p.artist, p.durationMs));
      const hour = planHour(ideas, newSeed());
      set({ hour, program: null, failed: !hour });
    } finally {
      set({ busy: false });
    }
  },
  swap: (index) => {
    const { hour } = get();
    const next = hour && swapRadioSong(hour, index, ideas, newSeed());
    if (next) set({ hour: next });
    return Boolean(next);
  },
  play: async () => {
    const { hour } = get();
    if (!hour) return;
    const program = hour.map(({ song, title, text }) => ({ track: song.track, title, text }));
    set({ program });
    await useProgramStore.getState().play(NAME, program);
  },
  close: () => set({ hour: null, program: null, failed: false }),
}));
