import { create } from "zustand";
import { getCachedBpm } from "@/lib/credits/bpmCache";
import { demoTempo } from "@/lib/foryou/demoTempo";
import {
  type Arc, type DjMinutes, type DjRequest, type DjSong, djSong, ENDLESS_BATCH, planQueue, rankEnergy, swapSong,
} from "@/lib/foryou/smartDj";
import type { ListeningRecord } from "@/lib/history/types";
import { everyTrack } from "@/lib/local/hiddenCopies";
import { normalizeText } from "@/lib/local/libraryIndex";
import { TrackFinder, type TrackRef } from "@/lib/local/playlists";
import { countPlays } from "@/lib/local/smartPlaylists";
import type { LocalTrack } from "@/lib/local/types";
import { isDemoMode } from "@/lib/runtime";
import { useExtrasStore } from "@/store/extrasStore";
import { useLibraryStore } from "@/store/libraryStore";
import { nameSongs, useMessageStore } from "@/store/messageStore";
import { type CompanionTrack, usePlayerStore } from "@/store/playerStore";

export type DjStart =
  | { kind: "surprise" }
  | { kind: "now" }
  | { kind: "song"; path: string; label: string }
  | { kind: "artist"; name: string }
  | { kind: "genre"; name: string };

export interface DjPlan {
  songs: DjSong[];
  request: DjRequest;
  start: DjStart;
  /** The first song was already playing, so only the rest is new. */
  followsPlaying: boolean;
  /** It's in the queue already, so changes here come too late. */
  started: boolean;
  /** Songs with a known tempo, out of all of them. */
  known: { tempo: number; key: number; all: number };
}

interface DjStore {
  start: DjStart;
  arc: Arc;
  minutes: DjMinutes;
  plan: DjPlan | null;
  busy: boolean;
  /** An endless queue that's playing and gets more songs. */
  running: boolean;
  set: (change: Partial<Pick<DjStore, "start" | "arc" | "minutes">>) => void;
  create: () => Promise<void>;
  swap: (index: number) => void;
  /** Starts the plan, or adds it to the end of the queue. */
  play: (where: "now" | "end") => Promise<void>;
  /** An endless queue stops getting songs. */
  stopRunning: () => void;
  close: () => void;
}

/** Long loops give the page time to draw this often. */
const WORK_MS = 12;
const pause = () => new Promise<void>((resolve) => window.setTimeout(resolve));

let prepared: { all: LocalTrack[]; favorites: TrackRef[]; history: ListeningRecord[]; songs: DjSong[]; hidden: DjSong[] } | null = null;

/**
 * Everything the planner knows about the library. Takes breaks, so a huge one doesn't freeze the page.
 * Hidden copies are only there to start from, such as one in a playlist.
 */
export async function prepareSongs(): Promise<{ songs: DjSong[]; hidden: DjSong[] }> {
  const library = useLibraryStore.getState();
  const { favorites } = library;
  const all = everyTrack(library);
  const history = useExtrasStore.getState().listeningHistory;
  if (prepared?.all === all && prepared.favorites === favorites && prepared.history === history) return prepared;
  await pause();
  const finder = new TrackFinder(all);
  await pause();
  const counts = countPlays(history, finder);
  const liked = new Set(finder.resolve(favorites).flatMap(({ track }) => (track ? [track.path] : [])));
  const lookUp = isDemoMode() ? demoTempo : (t: LocalTrack) => (t.bpm && t.key ? null : getCachedBpm(t.title, t.artist));
  const songs: DjSong[] = [];
  let since = performance.now();
  for (const track of all) {
    const found = lookUp(track);
    const count = counts.get(track.path);
    songs.push(djSong(track, {
      bpm: track.bpm ?? found?.bpm,
      key: track.key ?? found?.key,
      favorite: liked.has(track.path),
      plays: count?.plays ?? 0,
      last: count?.last ?? 0,
    }));
    if (songs.length % 100 === 0 && performance.now() - since > WORK_MS) {
      await pause();
      since = performance.now();
    }
  }
  const ranked = rankEnergy(songs);
  const shown = library.tracks.length;
  prepared = { all, favorites, history, songs: ranked.slice(0, shown), hidden: ranked.slice(shown) };
  return prepared;
}

/** The library's copy of what's playing, also when another app plays it. */
export function libraryCopy(track: CompanionTrack | null, finder: TrackFinder): LocalTrack | null {
  if (!track) return null;
  const local = usePlayerStore.getState().localPlaying();
  return (local && finder.find(local)) ?? finder.findSong(track.title, track.artist, track.durationMs);
}

export const useDjStore = create<DjStore>((set, get) => {
  /** Goes up with each new plan, so a slow answer for an older one is dropped. */
  let turn = 0;
  let stopWatching: (() => void) | null = null;

  const stopRunning = () => {
    stopWatching?.();
    stopWatching = null;
    if (get().running) set({ running: false });
  };

  /** Keeps an endless queue filled for as long as its own songs play. */
  const watch = (plan: DjPlan, before: string | null) => {
    stopRunning();
    let songs = plan.songs;
    let adding = false;
    let playing: string | null = null;
    let left = Infinity;
    let begun = false;
    const look = async () => {
      const player = usePlayerStore.getState();
      const path = player.localPlaying()?.path ?? null;
      if (adding || path === playing) return;
      // Android's player takes a moment to begin, and until then the last song is still there
      if (!begun && path === before && path !== songs[0].track.path) return;
      playing = path;
      const place = songs.findIndex((s) => s.track.path === path);
      // Someone plays something else now
      if (place < 0) return stopRunning();
      // At the start, Android may still have the last queue in its file
      const waiting = begun ? Math.max(0, player.localUpNext().length - 1) : songs.length - 1 - place;
      begun = true;
      // An emptied queue should stay empty
      if (waiting === 0 && left > 2 && place < songs.length - 1) return stopRunning();
      left = waiting;
      if (waiting > 4) return;
      adding = true;
      const mine = stopWatching;
      const { songs: all } = await prepareSongs();
      // A small library starts over, but not with what was just heard
      const heard = songs.length + ENDLESS_BATCH > all.length * 0.8 ? songs.slice(-Math.floor(all.length / 3)) : songs;
      const more = planQueue(all, { ...plan.request, seed: plan.request.seed + songs.length }, heard);
      if (mine !== stopWatching) return;
      if (more.length > 0) {
        songs = [...songs, ...more];
        await usePlayerStore.getState().queueLocalTracks(more.map((s) => s.track), "end");
        left = waiting + more.length;
        // The page shows the songs that were added, too
        if (get().plan?.request === plan.request) set({ plan: { ...get().plan!, songs } });
      }
      adding = false;
    };
    stopWatching = usePlayerStore.subscribe((s, before) => {
      if (s.track !== before.track || s.localActive !== before.localActive) void look();
    });
    set({ running: true });
    void look();
  };

  return {
    start: { kind: "surprise" },
    arc: "steady",
    minutes: 60,
    plan: null,
    busy: false,
    running: false,

    set: (change) => set(change),

    create: async () => {
      const mine = ++turn;
      const { start, arc, minutes } = get();
      set({ busy: true });
      try {
        const { songs, hidden } = await prepareSongs();
        if (mine !== turn) return;
        const byPath = (path?: string) => [...songs, ...hidden].find((s) => s.track.path === path);
        const seed = Math.floor(Math.random() * 1e9);
        const usable = songs.filter((s) => !s.track.missing);
        const request: DjRequest = { arc, minutes, seed, now: Date.now() };
        let followsPlaying = false;
        if (start.kind === "song") request.first = byPath(start.path);
        else if (start.kind === "now") {
          const { track, localActive } = usePlayerStore.getState();
          const path = libraryCopy(track, new TrackFinder(everyTrack(useLibraryStore.getState())))?.path;
          request.first = byPath(path);
          followsPlaying = localActive && Boolean(request.first);
        } else if (start.kind === "artist") {
          request.artist = normalizeText(start.name);
          const theirs = usable.filter((s) => s.artist === request.artist);
          request.first = theirs[seed % Math.max(1, theirs.length)];
        } else if (start.kind === "genre") {
          request.genres = [normalizeText(start.name)];
          request.genreWanted = true;
        } else {
          // Something they like is a better surprise than just anything
          const liked = usable.filter((s) => s.favorite || s.plays >= 3);
          const from = liked.length >= 5 ? liked : usable;
          request.first = arc === "steady" ? from[seed % Math.max(1, from.length)] : undefined;
        }
        request.genres ??= request.first?.genres;
        const plan = planQueue(songs, request);
        set({
          plan: {
            songs: plan, request, start, followsPlaying, started: false,
            known: { all: songs.length, tempo: songs.filter((s) => s.bpm !== null).length, key: songs.filter((s) => s.key !== null).length },
          },
        });
      } finally {
        if (mine === turn) set({ busy: false });
      }
    },

    swap: (index) => {
      const { plan } = get();
      if (!plan || !prepared) return;
      const refused = refusedFor(plan.request);
      const old = plan.songs[index];
      refused.add(old.track.path);
      const other = swapSong(prepared.songs, plan.songs, index, refused, Date.now());
      if (!other) return useMessageStore.getState().show("There's no other song that fits here.");
      set({ plan: { ...plan, songs: plan.songs.map((s, i) => (i === index ? other : s)) } });
    },

    play: async (where) => {
      const { plan } = get();
      if (!plan || plan.songs.length === 0) return;
      const player = usePlayerStore.getState();
      const tracks = plan.songs.map((s) => s.track);
      const before = player.localPlaying()?.path ?? null;
      const goesOn = plan.followsPlaying && before === tracks[0].path;
      if (where === "end") {
        const added = goesOn ? tracks.slice(1) : tracks;
        if (await player.queueLocalTracks(added, "end")) useMessageStore.getState().show(`Added ${nameSongs(added)} to the queue`);
        return;
      }
      if (goesOn) {
        // The song that's on plays to its end, and the plan comes after it
        player.clearQueue();
        await player.queueLocalTracks(tracks.slice(1), "end");
      } else await player.playLocalTracks(tracks, { startIndex: 0, shuffle: false });
      set({ plan: { ...plan, started: true } });
      if (plan.request.minutes === null) watch(plan, before);
      else stopRunning();
    },

    stopRunning,
    close: () => {
      turn++;
      set({ plan: null, busy: false });
    },
  };
});

/** Songs that were swapped out of a plan, so they don't come right back. */
const refusals = new WeakMap<DjRequest, Set<string>>();
function refusedFor(request: DjRequest): Set<string> {
  let refused = refusals.get(request);
  if (!refused) refusals.set(request, (refused = new Set()));
  return refused;
}

/** Plans a queue that begins with a song, and shows it. */
export function startDjFrom(track: LocalTrack) {
  const dj = useDjStore.getState();
  dj.set({ start: { kind: "song", path: track.path, label: track.title } });
  void dj.create();
}
