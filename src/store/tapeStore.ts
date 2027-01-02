import { create } from "zustand";
import { TrackFinder } from "@/lib/local/playlists";
import { everyTrack } from "@/lib/local/hiddenCopies";
import type { LocalTrack } from "@/lib/local/types";
import { keep } from "@/lib/keep";
import { type DeckSeen, mergeTapes, type Mixtape, readTapes, type Side, stepDeck, tapeSongs } from "@/lib/tape/mixtape";
import { useLibraryStore } from "@/store/libraryStore";
import { useMessageStore } from "@/store/messageStore";
import { usePlayerStore } from "@/store/playerStore";
import { useServerStore } from "@/store/serverStore";

const KEY = "glint_tapes_v1";
const DRAFTS_KEY = "glint_tape_drafts_v1";
const AUTO_KEY = "glint_tape_auto";
const LOOK_MS = 400;
/** A file from a music server can take a moment to start. */
const START_MS = 15_000;

function load(key: string): Mixtape[] {
  try {
    return readTapes(JSON.parse(localStorage.getItem(key) ?? "[]"));
  } catch {
    return [];
  }
}
function loadAuto(): boolean {
  try {
    return localStorage.getItem(AUTO_KEY) === "1";
  } catch {
    return false;
  }
}

interface TapeStore {
  /** Newest first. */
  tapes: Mixtape[];
  /** Tapes that someone began or changed and didn't save yet, newest first. One with the same id is a change to that tape. */
  drafts: Mixtape[];
  keepDraft: (tape: Mixtape) => void;
  dropDraft: (id: string) => void;
  /** The tape that plays, and whether it waits to be turned over. */
  deck: { id: string; side: Side; waiting: boolean } | null;
  /** Turns over by itself, as better tape decks did. */
  auto: boolean;
  /** Adds a tape or changes it. These throw when there's no room left to save. */
  save: (tape: Mixtape) => void;
  /** Returns a way to take it back. */
  remove: (id: string) => () => void;
  /** Adds tapes from a backup. */
  restore: (saved: Mixtape[]) => void;
  setAuto: (auto: boolean) => void;
  play: (id: string, side: Side) => Promise<void>;
  turnOver: () => void;
  /** Takes the tape out. The music goes on. */
  eject: () => void;
}

export const useTapeStore = create<TapeStore>((set, get) => {
  let timer = 0;
  const store = (tapes: Mixtape[]) => {
    try {
      localStorage.setItem(KEY, JSON.stringify(tapes));
    } catch {
      throw new Error("There's no room left to save mixtapes.");
    }
    set({ tapes });
  };
  const setDrafts = (drafts: Mixtape[]) => {
    keep(DRAFTS_KEY, drafts.length > 0 ? JSON.stringify(drafts) : null);
    set({ drafts });
  };
  const eject = () => {
    window.clearInterval(timer);
    if (get().deck) set({ deck: null });
  };

  const follow = (songs: LocalTrack[]) => {
    window.clearInterval(timer);
    let before: DeckSeen | null = null;
    let begun = false;
    const startedAt = Date.now();
    timer = window.setInterval(() => {
      const { deck, tapes, auto } = get();
      const tape = tapes.find((t) => t.id === deck?.id);
      if (!deck || !tape) return eject();
      const player = usePlayerStore.getState();
      const seen: DeckSeen = {
        path: player.localPlaying()?.path ?? null,
        isPlaying: player.isPlaying,
        positionMs: player.progressMs + (player.isPlaying ? (Date.now() - player.progressUpdatedAt) * player.speed : 0),
        left: Math.max(0, player.localUpNext().length - 1),
      };
      if (deck.waiting) {
        if (!seen.isPlaying) return;
        // Something else plays now, or the last song once more
        if (seen.path !== songs[songs.length - 1].path) return eject();
        before = seen;
        return set({ deck: { ...deck, waiting: false } });
      }
      // The song from before can still be there for a moment
      if (!begun) {
        if (songs.some((t) => t.path === seen.path)) begun = true;
        else if (Date.now() - startedAt > START_MS) return eject();
        else return;
      }
      const move = stepDeck(songs, before, seen);
      before = seen;
      if (move === "let-go") return eject();
      if (move === "wait") return;
      // A repeating queue has begun again by now
      if (player.isPlaying) void player.togglePlay();
      if (deck.side === 1 || tape.sides[1].length === 0) return eject();
      if (auto) void get().play(deck.id, 1);
      else set({ deck: { ...deck, waiting: true } });
    }, LOOK_MS);
  };

  return {
    tapes: load(KEY),
    drafts: load(DRAFTS_KEY),
    keepDraft: (tape) => setDrafts([tape, ...get().drafts.filter((t) => t.id !== tape.id)]),
    dropDraft: (id) => get().drafts.some((t) => t.id === id) && setDrafts(get().drafts.filter((t) => t.id !== id)),
    deck: null,
    auto: loadAuto(),
    save: (tape) => {
      const { tapes } = get();
      store(tapes.some((t) => t.id === tape.id) ? tapes.map((t) => (t.id === tape.id ? tape : t)) : [tape, ...tapes]);
      get().dropDraft(tape.id);
    },
    remove: (id) => {
      const gone = get().tapes.filter((t) => t.id === id);
      get().dropDraft(id);
      if (get().deck?.id === id) eject();
      store(get().tapes.filter((t) => t.id !== id));
      return () => store(mergeTapes(get().tapes, gone));
    },
    restore: (saved) => store(mergeTapes(get().tapes, saved)),
    setAuto: (auto) => {
      keep(AUTO_KEY, auto ? "1" : null);
      set({ auto });
    },
    play: async (id, side) => {
      const tape = get().tapes.find((t) => t.id === id);
      if (!tape) return;
      // The other side would be taken for something else that plays
      window.clearInterval(timer);
      const finder = new TrackFinder(everyTrack(useLibraryStore.getState()), useServerStore.getState().server?.key ?? null);
      const songs = tapeSongs(tape.sides[side], finder).flatMap((t) => (t ? [t] : []));
      if (songs.length === 0) {
        eject();
        return useMessageStore.getState().show(`None of the songs on side ${side === 0 ? "A" : "B"} are in your library.`);
      }
      set({ deck: { id, side, waiting: false } });
      await usePlayerStore.getState().playLocalTracks(songs, { startIndex: 0, shuffle: false });
      follow(songs);
    },
    turnOver: () => {
      const { deck, play } = get();
      if (deck) void play(deck.id, deck.side === 0 ? 1 : 0);
    },
    eject,
  };
});
