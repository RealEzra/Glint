import { create } from "zustand";
import type { Moment } from "@/lib/foryou/moments";
import { type ReelPart, type ReelState, startReel, stepReel } from "@/lib/foryou/reel";
import type { LocalTrack } from "@/lib/local/types";
import { useMessageStore } from "@/store/messageStore";
import { usePlayerStore } from "@/store/playerStore";

const LOOK_MS = 200;

interface ReelStore {
  /** The moments being played, or an empty list. */
  playing: Moment[];
  index: number;
  /** With `goOn`, a song that was playing already isn't paused at the end. */
  play: (songs: { moment: Moment; track: LocalTrack }[], goOn?: boolean) => Promise<void>;
  /** Lets go of the player. The music goes on. */
  stop: () => void;
}

/** Plays moments back to back with the main player, and lets go as soon as someone does something else with it. */
export const useReelStore = create<ReelStore>((set, get) => {
  let parts: ReelPart[] = [];
  let state: ReelState | null = null;
  let timer = 0;
  let pausesAtEnd = true;

  const stop = () => {
    window.clearInterval(timer);
    state = null;
    if (get().playing.length > 0) set({ playing: [], index: 0 });
  };

  const look = () => {
    if (!state) return;
    const player = usePlayerStore.getState();
    const at = Date.now();
    const seen = {
      path: player.localPlaying()?.path ?? null,
      positionMs: player.progressMs + (player.isPlaying ? (at - player.progressUpdatedAt) * player.speed : 0),
      isPlaying: player.isPlaying,
      speed: player.speed,
      at,
    };
    const result = stepReel(parts, state, seen);
    state = result.state;
    if (state.index !== get().index) set({ index: state.index });
    const seekToPart = () => void usePlayerStore.getState().seek(parts[result.state.index].startMs);
    switch (result.move) {
      case "seek":
        seekToPart();
        break;
      case "next":
        void player.nextTrack().then(seekToPart);
        break;
      case "finish":
        stop();
        if (player.isPlaying && pausesAtEnd) void player.togglePlay();
        break;
      case "fail":
        useMessageStore.getState().showError("Glint couldn't get to that moment. The song may still be loading.");
        stop();
        break;
      case "let-go":
        stop();
        break;
    }
  };

  return {
    playing: [],
    index: 0,
    play: async (songs, goOn = false) => {
      stop();
      if (songs.length === 0) return;
      parts = songs.map(({ moment: m, track }) => ({ path: track.path, startMs: m.startMs, endMs: m.startMs + m.lengthMs }));
      const player = usePlayerStore.getState();
      const isOn = songs.length === 1 && player.localPlaying()?.path === parts[0].path;
      pausesAtEnd = !(goOn && isOn);
      // One part of the song that's on doesn't need a new queue
      if (!isOn) await player.playLocalTracks(songs.map((s) => s.track), { startIndex: 0, shuffle: false });
      else if (!player.isPlaying) await player.togglePlay();
      state = startReel(Date.now());
      set({ playing: songs.map((s) => s.moment), index: 0 });
      void usePlayerStore.getState().seek(parts[0].startMs);
      timer = window.setInterval(look, LOOK_MS);
    },
    stop,
  };
});
