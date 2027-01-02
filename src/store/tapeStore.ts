import { create } from "zustand";
import { toRef, TrackFinder } from "@/lib/local/playlists";
import { everyTrack } from "@/lib/local/hiddenCopies";
import type { LocalTrack } from "@/lib/local/types";
import { keep } from "@/lib/keep";
import { type DeckSeen, mergeTapes, type Mixtape, readTapes, type Side, SIDE_NAMES, sideMs, sideRoom, stepDeck, type TapeSong, tapeSongs } from "@/lib/tape/mixtape";
import { isBrimful, songForC, TURNS_TO_C } from "@/lib/tape/sideC";
import { SideRecording } from "@/lib/tape/recording";
import { forgetTapeMusic, listTapeMusic } from "@/lib/tape/tapeMusic";
import { useAppStore } from "@/store/appStore";
import { useLibraryStore } from "@/store/libraryStore";
import { useMessageStore } from "@/store/messageStore";
import { usePlayerStore } from "@/store/playerStore";
import { useServerStore } from "@/store/serverStore";

const KEY = "glint_tapes_v1";
const DRAFTS_KEY = "glint_tape_drafts_v1";
const AUTO_KEY = "glint_tape_auto";
const LOOK_MS = 400;
/** While recording, so little is lost when Glint closes. */
const KEEP_EVERY_MS = 10_000;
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
  deck: { id: string; side: Side; waiting: boolean; /** The one song of side C, which plays instead. */ extra?: LocalTrack } | null;
  /** What plays is being recorded onto this side. */
  recording: { id: string; side: Side; leftMs: number } | null;
  /** Records everything Glint plays from now on. */
  record: (tape: Mixtape, side: Side) => void;
  stopRecording: () => void;
  /** Turns over by itself, as better tape decks did. */
  auto: boolean;
  /** Adds a tape or changes it. These throw when there's no room left to save. */
  save: (tape: Mixtape) => void;
  /** Returns a way to take it back. */
  remove: (id: string) => () => void;
  /** Adds tapes from a backup. */
  restore: (saved: Mixtape[]) => void;
  setAuto: (auto: boolean) => void;
  /** Songs that came with tapes and aren't in the library. */
  files: ReadonlySet<string>;
  /** Looks for them, only the first time. */
  findFiles: () => Promise<void>;
  addFiles: (paths: string[]) => void;
  /** Winds to one of its songs first, if there's an `index`. */
  play: (id: string, side: Side, index?: number) => Promise<void>;
  turnOver: () => void;
  /** Takes the tape out. The music goes on. */
  eject: () => void;
}

export const useTapeStore = create<TapeStore>((set, get) => {
  let timer = 0;
  let finding: Promise<void> | null = null;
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
  /** How often the tape was turned over since it was put in. */
  let turns = 0;
  const eject = () => {
    window.clearInterval(timer);
    turns = 0;
    if (get().deck) set({ deck: null });
  };

  const seenNow = () => {
    const player = usePlayerStore.getState();
    return {
      track: player.localPlaying(),
      isPlaying: player.isPlaying,
      positionMs: player.progressMs + (player.isPlaying ? (Date.now() - player.progressUpdatedAt) * player.speed : 0),
    };
  };

  let recordTimer = 0;
  /** Writes down the last song too. */
  let finish = () => {};
  const stopRecording = () => {
    window.clearInterval(recordTimer);
    if (get().recording) set({ recording: null });
  };

  const follow = (played: { track: LocalTrack; song: TapeSong }[]) => {
    const songs = played.map((p) => p.track);
    /** The last song that was wound to its place. */
    let placed: string | null = null;
    window.clearInterval(timer);
    const over = (deck: NonNullable<TapeStore["deck"]>, tape: Mixtape) => {
      // A repeating queue has begun again by now
      const player = usePlayerStore.getState();
      if (player.isPlaying) void player.togglePlay();
      if (deck.extra) return eject();
      try {
        store(get().tapes.map((t) => (t.id === tape.id ? { ...t, heard: (t.heard ?? 0) + 1 } : t)));
      } catch {
        // No room left, so it stays as new as it is
      }
      if (deck.side === 1 || tape.sides[1].length === 0) return eject();
      if (get().auto) void get().play(deck.id, 1);
      else set({ deck: { ...deck, waiting: true } });
    };
    let before: DeckSeen | null = null;
    let begun = false;
    const startedAt = Date.now();
    timer = window.setInterval(() => {
      const { deck, tapes } = get();
      const tape = tapes.find((t) => t.id === deck?.id);
      if (!deck || !tape) return eject();
      const player = usePlayerStore.getState();
      const { track, isPlaying, positionMs } = seenNow();
      const seen: DeckSeen = { path: track?.path ?? null, isPlaying, positionMs, left: Math.max(0, player.localUpNext().length - 1) };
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
      if (move === "over") return over(deck, tape);
      // Songs that were recorded live begin and end where they did then
      const at = songs.length - 1 - seen.left;
      const song = songs[at]?.path === seen.path ? played[at].song : null;
      if (!song) return;
      if (song.fromMs && placed !== `${at}` && seen.positionMs < song.fromMs) void player.seek(song.fromMs);
      placed = `${at}`;
      if (song.toMs && seen.isPlaying && seen.positionMs >= song.toMs - LOOK_MS / 2) {
        if (seen.left === 0) return over(deck, tape);
        before = null;
        player.nextTrack();
      }
    }, LOOK_MS);
  };

  return {
    tapes: load(KEY),
    drafts: load(DRAFTS_KEY),
    keepDraft: (tape) => setDrafts([tape, ...get().drafts.filter((t) => t.id !== tape.id)]),
    dropDraft: (id) => get().drafts.some((t) => t.id === id) && setDrafts(get().drafts.filter((t) => t.id !== id)),
    deck: null,
    recording: null,
    record: (tape, side) => {
      stopRecording();
      eject();
      const room = sideRoom(tape.minutes);
      const recording = new SideRecording(tape.sides[side], room);
      let count = tape.sides[side].length;
      let keptAt = Date.now();
      const keepIt = () => {
        const songs = recording.songs;
        count = songs.length;
        const now = get().drafts.find((t) => t.id === tape.id) ?? tape;
        get().keepDraft({ ...now, sides: side === 0 ? [songs, now.sides[1]] : [now.sides[0], songs] });
      };
      get().keepDraft(tape);
      set({ recording: { id: tape.id, side, leftMs: room - sideMs(tape.sides[side]) } });
      recordTimer = window.setInterval(() => {
        // Someone threw the tape away
        if (!get().drafts.some((t) => t.id === tape.id)) return stopRecording();
        const full = recording.hear(seenNow());
        const { songs } = recording;
        if (songs.length !== count || full || Date.now() - keptAt > KEEP_EVERY_MS) {
          keptAt = Date.now();
          keepIt();
        }
        const leftMs = Math.max(0, room - sideMs(songs));
        // Only what can be seen on the counter
        if (Math.ceil(leftMs / 1000) !== Math.ceil((get().recording?.leftMs ?? 0) / 1000)) set({ recording: { id: tape.id, side, leftMs } });
        if (!full) return;
        stopRecording();
        useMessageStore.getState().show(`Side ${SIDE_NAMES[side]} is full. ${side === 0 ? "Record side B, or write the label" : "Write the label and save the tape"} under Mixtapes.`);
      }, LOOK_MS);
      finish = keepIt;
    },
    stopRecording: () => {
      if (!get().recording) return;
      finish();
      stopRecording();
    },
    auto: loadAuto(),
    save: (tape) => {
      const { tapes } = get();
      // It may have been played while someone wrote on it
      store(tapes.some((t) => t.id === tape.id) ? tapes.map((t) => (t.id === tape.id ? { ...tape, ...(t.heard && { heard: t.heard }) } : t)) : [tape, ...tapes]);
      get().dropDraft(tape.id);
    },
    remove: (id) => {
      const gone = get().tapes.filter((t) => t.id === id);
      get().dropDraft(id);
      if (get().deck?.id === id) eject();
      store(get().tapes.filter((t) => t.id !== id));
      const hasFiles = gone.some((t) => t.sides.flat().some((s) => get().files.has(s.path)));
      // One after the other, or taking it back quickly could come first
      const forgotten = hasFiles ? forgetTapeMusic(id, true).catch(() => {}) : null;
      return () => {
        store(mergeTapes(get().tapes, gone));
        void forgotten?.then(() => forgetTapeMusic(id, false)).catch(() => {});
      };
    },
    restore: (saved) => store(mergeTapes(get().tapes, saved)),
    setAuto: (auto) => {
      keep(AUTO_KEY, auto ? "1" : null);
      set({ auto });
    },
    files: new Set(),
    findFiles: () =>
      (finding ??= listTapeMusic().then((paths) => get().addFiles(paths)).catch((err) => console.warn("The songs of mixtapes weren't found:", err))),
    addFiles: (paths) => {
      if (paths.length > 0) set({ files: new Set([...get().files, ...paths]) });
    },
    play: async (id, side, index = 0) => {
      await get().findFiles();
      const tape = get().tapes.find((t) => t.id === id);
      if (!tape) return;
      // The other side would be taken for something else that plays
      window.clearInterval(timer);
      if (get().deck?.id !== id) turns = 0;
      const finder = new TrackFinder(everyTrack(useLibraryStore.getState()), useServerStore.getState().server?.key ?? null);
      const songs = tapeSongs(tape.sides[side], finder, get().files).flatMap((track, i) => (track ? [{ track, song: tape.sides[side][i], i }] : []));
      const startIndex = Math.max(0, songs.findIndex((s) => s.i >= index));
      if (songs.length === 0) {
        eject();
        return useMessageStore.getState().show(`None of the songs on side ${side === 0 ? "A" : "B"} are in your library.`);
      }
      set({ deck: { id, side, waiting: false } });
      stopRecording();
      await usePlayerStore.getState().playLocalTracks(songs.map((s) => s.track), { startIndex, shuffle: false });
      follow(songs);
    },
    turnOver: () => {
      const { deck, play } = get();
      if (!deck) return;
      turns++;
      const other: Side = deck.side === 0 ? 1 : 0;
      const tape = get().tapes.find((t) => t.id === deck.id);
      if (!tape || turns !== TURNS_TO_C || !useAppStore.getState().surprises || !isBrimful(tape)) return void play(deck.id, other);
      void songForC(tape).catch(() => null).then((song) => {
        // Someone took it out or turned it again in the meantime
        if (get().deck !== deck) return;
        if (!song) return void play(deck.id, other);
        window.clearInterval(timer);
        // From here, the next turn leads back to side A
        set({ deck: { id: deck.id, side: 1, waiting: false, extra: song } });
        void usePlayerStore.getState().playLocalTracks([song], { shuffle: false }).then(() => get().deck?.extra === song && follow([{ track: song, song: toRef(song) }]));
      });
    },
    eject,
  };
});
