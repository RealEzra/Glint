import { create } from "zustand";
import { getCachedBpm } from "@/lib/credits/bpmCache";
import type { Curve } from "@/lib/foryou/evening";
import { demoTempo } from "@/lib/foryou/demoTempo";
import {
  type Arc, type DjMinutes, type DjRequest, type DjSong, djSong, ENDLESS_BATCH, planMinutes, planQueue, rankEnergy, type Steer, steerRequest, swapSong,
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

/** An evening that was drawn as a line, while it plays. */
export interface EveningRun {
  curve: Curve;
  /** When it began, in milliseconds. */
  from: number;
  minutes: number;
  /** Where its songs are on the line. */
  dots: { part: number; energy: number; title: string }[];
}

interface DjStore {
  start: DjStart;
  arc: Arc;
  minutes: DjMinutes;
  plan: DjPlan | null;
  busy: boolean;
  /** An endless queue that's playing and gets more songs. */
  running: boolean;
  /** A mix is playing, so its mood can be changed. */
  steerable: boolean;
  steering: boolean;
  /** What was asked for last, and the song it begins with. */
  steered: { how: Steer | "drawn"; next: string } | null;
  evening: EveningRun | null;
  set: (change: Partial<Pick<DjStore, "start" | "arc" | "minutes">>) => void;
  create: () => Promise<void>;
  swap: (index: number) => void;
  /** Starts the plan, or adds it to the end of the queue. */
  play: (where: "now" | "end") => Promise<void>;
  /** Plans the songs after this one again, for another mood. Songs that someone added themselves stay. */
  steer: (how: Steer) => Promise<void>;
  /** Plays songs that were planned for a drawn line. */
  playEvening: (request: DjRequest & { curve: Curve; minutes: number }, songs: DjSong[]) => Promise<void>;
  /** Another line for the rest of the evening, and other songs for it. */
  redraw: (curve: Curve) => Promise<void>;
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

/** With less than this left, the next song may already be on its way in. */
const NEXT_IS_SET_MS = 25_000;

/** An evening has more or less music left than time, after skips and breaks. From here on it gets other songs. */
const DRIFT_MINUTES = 12;

const lengthOf = (songs: readonly { durationMs: number }[]) => songs.reduce((sum, t) => sum + (t.durationMs || 210_000), 0) / 60_000;
const minutesSince = (from: number) => (Date.now() - from) / 60_000;

/** Songs one after another on the line, from a minute of the evening on. */
function dotsFrom(songs: readonly DjSong[], minute: number, minutes: number): EveningRun["dots"] {
  let at = minute;
  return songs.map(({ track, energy }) => {
    const part = at / minutes;
    at += lengthOf([track]);
    return { part, energy, title: track.title };
  });
}

/** A mix that's playing. */
interface Run {
  request: DjRequest;
  /** What played and what's waiting. */
  songs: DjSong[];
  /** Which of them plays. A small library can bring one twice. */
  place: number;
  /** Songs that made room for others. Undo can bring them back. */
  dropped: Set<string>;
  /** Songs are being planned right now. */
  adding: boolean;
  /** The line was drawn again while songs for the last one were being picked. */
  again?: boolean;
  /** How many songs were waiting at the last look. */
  left: number;
  /** Looks at what plays. */
  look: () => Promise<void>;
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
  let run: Run | null = null;

  const stopWatch = () => {
    stopWatching?.();
    stopWatching = null;
    run = null;
    if (get().running || get().steerable) set({ running: false, steerable: false, steering: false, steered: null, evening: null });
  };

  /** The page shows the songs of the run, too. */
  const showRun = ({ request, songs }: Run, before: DjRequest) => {
    const { plan } = get();
    if (plan?.request === before) set({ plan: { ...plan, request, songs } });
  };

  /** Looks after a mix for as long as its own songs play. An endless one gets more of them. */
  const watch = (plan: Pick<DjPlan, "request" | "songs">, before: string | null) => {
    stopWatch();
    const endless = plan.request.minutes === null;
    const mix: Run = { request: plan.request, songs: plan.songs, place: 0, dropped: new Set(), adding: false, left: Infinity, look: async () => {} };
    run = mix;
    let playing: string | null = null;
    let begun = false;
    mix.look = async () => {
      const player = usePlayerStore.getState();
      const path = player.localPlaying()?.path ?? null;
      const { songs } = mix;
      if (mix.adding || path === playing) return;
      // Android's player takes a moment to begin, and until then the last song is still there
      if (!begun && path === before && path !== songs[0].track.path) return;
      playing = path;
      const next = songs.findIndex((s, i) => i >= mix.place && s.track.path === path);
      const place = next >= 0 ? next : songs.findIndex((s) => s.track.path === path);
      if (place < 0 && path && mix.dropped.has(path)) return;
      // Someone plays something else now
      if (place < 0) return stopWatch();
      mix.place = place;
      // At the start, Android may still have the last queue in its file
      const waiting = begun ? Math.max(0, player.localUpNext().length - 1) : songs.length - 1 - place;
      begun = true;
      // An emptied queue should stay empty
      if (waiting === 0 && mix.left > 2 && place < songs.length - 1) return stopWatch();
      mix.left = waiting;
      const { evening } = get();
      if (evening && place > 0) {
        const timeLeft = evening.minutes - minutesSince(evening.from);
        const musicLeft = lengthOf(player.localUpNext().length > 0 ? player.localUpNext() : songs.slice(place).map((s) => s.track));
        if (timeLeft > DRIFT_MINUTES && Math.abs(musicLeft - timeLeft) > DRIFT_MINUTES) void replan(null);
        return;
      }
      if (!endless || waiting > 4) return;
      mix.adding = true;
      const { songs: all } = await prepareSongs();
      // A small library starts over, but not with what was just heard
      const heard = songs.length + ENDLESS_BATCH > all.length * 0.8 ? songs.slice(-Math.floor(all.length / 3)) : songs;
      const more = planQueue(all, { ...mix.request, seed: mix.request.seed + songs.length }, heard);
      if (run !== mix) return;
      if (more.length > 0) {
        mix.songs = [...songs, ...more];
        await usePlayerStore.getState().queueLocalTracks(more.map((s) => s.track), "end");
        mix.left = waiting + more.length;
        showRun(mix, mix.request);
      }
      mix.adding = false;
    };
    stopWatching = usePlayerStore.subscribe((s, before) => {
      if (s.track !== before.track || s.localActive !== before.localActive) void mix.look();
    });
    set({ running: endless, steerable: true });
    void mix.look();
  };

  /** Other songs for the rest of a mix. Without `how`, it only gets as long as the time that's left. */
  const replan = async (how: Steer | "drawn" | null, drawn?: Curve) => {
    const mix = run;
    if (!mix) return;
    // The line stays as it was drawn, also while the songs for the one before are still on their way
    if (drawn) {
      const { evening } = get();
      if (!evening) return;
      mix.request = { ...mix.request, curve: drawn };
      set({ evening: { ...evening, curve: drawn } });
    }
    if (mix.adding) return void (mix.again = drawn ? true : mix.again);
    mix.adding = true;
    mix.again = false;
    set({ steering: true });
    try {
      const { songs: all, hidden } = await prepareSongs();
      if (run !== mix) return;
      const player = usePlayerStore.getState();
      const [now, ...waiting] = player.localUpNext();
      const { place } = mix;
      if (mix.songs[place]?.track.path !== now?.path) return;
      const planned = new Set(mix.songs.slice(place + 1).map((s) => s.track.path));
      const left = player.track && player.track.durationMs > 0 ? player.track.durationMs - player.progressMs : Infinity;
      const stays = waiting.filter((t, i) => !planned.has(t.path) || (i === 0 && left < NEXT_IS_SET_MS));
      const facts = new Map([...all, ...hidden, ...mix.songs].map((s) => [s.track.path, s]));
      const staying = stays.flatMap((t) => facts.get(t.path) ?? []);
      const heard = [...mix.songs.slice(0, place + 1), ...staying];
      const { evening } = get();
      // An evening goes by the clock, so that it ends at bedtime
      const songEnds = evening ? minutesSince(evening.from) + (Number.isFinite(left) ? left / 60_000 : 0) : 0;
      const at = evening ? songEnds + lengthOf(stays) : undefined;
      const asked = { ...mix.request, now: Date.now() };
      const request = how && how !== "drawn" ? steerRequest(asked, mix.songs[place], at ?? planMinutes(mix.songs.slice(0, place + 1)), how) : asked;
      // A short rest of a mix still gets a few songs to change something
      const minutes = evening || !request.minutes ? request.minutes : Math.max(request.minutes, planMinutes(heard) + 12);
      const again = minutes === null && heard.length + ENDLESS_BATCH > all.length * 0.8 ? heard.slice(-Math.ceil(all.length / 3)) : heard;
      // Another seed, or the same press twice would bring the same songs
      const more = planQueue(all, { ...request, minutes, at, seed: request.seed + Math.floor(Math.random() * 1e6) }, again);
      if (more.length === 0 && !(evening && at! >= evening.minutes)) return useMessageStore.getState().show("Your library has no other songs that fit here.");
      for (const t of waiting) if (!stays.includes(t)) mix.dropped.add(t.path);
      const before = mix.request;
      mix.request = request;
      mix.songs = [...heard, ...more];
      mix.left = stays.length + more.length;
      player.clearQueue();
      await player.queueLocalTracks([...stays, ...more.map((s) => s.track)], "end");
      showRun(mix, before);
      if (evening && run === mix) {
        const dots = [...evening.dots.filter((d) => d.part * evening.minutes < songEnds - 0.5), ...dotsFrom(staying, songEnds, evening.minutes), ...dotsFrom(more, at!, evening.minutes)];
        set({ evening: { ...evening, curve: mix.again ? get().evening!.curve : request.curve!, dots } });
      }
      if (how && more.length > 0) set({ steered: { how, next: more[0].track.title } });
    } finally {
      mix.adding = false;
      if (run === mix) {
        set({ steering: false });
        // The song may have changed meanwhile
        void mix.look();
        // Or the line
        if (mix.again) void replan("drawn", get().evening?.curve);
      }
    }
  };

  return {
    start: { kind: "surprise" },
    arc: "steady",
    minutes: 60,
    plan: null,
    busy: false,
    running: false,
    steerable: false,
    steering: false,
    steered: null,
    evening: null,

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
      watch(plan, before);
    },

    steer: (how) => replan(how),

    playEvening: async (request, songs) => {
      if (songs.length === 0) return;
      const player = usePlayerStore.getState();
      const before = player.localPlaying()?.path ?? null;
      await player.playLocalTracks(songs.map((s) => s.track), { startIndex: 0, shuffle: false });
      watch({ request, songs }, before);
      const { curve, minutes } = request;
      set({ evening: { curve, minutes, from: Date.now(), dots: dotsFrom(songs, 0, minutes) } });
    },

    redraw: (curve) => replan("drawn", curve),

    stopRunning: stopWatch,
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
