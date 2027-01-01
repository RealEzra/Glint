/** What played in the Jam, since the Jam itself only knows the song that plays now and the ones up next. It's only kept on this device. */
import { create } from "zustand";
import { findCopy, isSameSong } from "@/lib/jam/match";
import { type JamPlaying, type JamSong, readSong } from "@/lib/jam/protocol";
import { keep } from "@/lib/keep";
import type { LocalTrack } from "@/lib/local/types";
import { isMadeUpJam, isJamOn, useJamStore } from "@/store/jamStore";
import { usePlayerStore } from "@/store/playerStore";

/** A song counts after this long, or after half of a short one, so skipped ones are left out. */
const COUNTS_AFTER_MS = 20_000;
const MOST = 500;
const KEY = "glint_jam_played";

export interface PlayedSong extends JamSong {
  /** This person's own copy, for songs from a music server, which aren't in the library's list. */
  copy?: LocalTrack;
}

interface Played {
  /** The Jam it was. Null when there's nothing to keep. */
  code: string | null;
  startedAt: number;
  /** In the order they first played, each once. */
  songs: PlayedSong[];
}

const NOTHING: Played = { code: null, startedAt: 0, songs: [] };

export function readPlayed(saved: unknown): Played {
  const { code, startedAt, songs } = (saved ?? {}) as Partial<Played>;
  if (typeof code !== "string" || typeof startedAt !== "number" || !Array.isArray(songs)) return NOTHING;
  const read = songs.slice(0, MOST).flatMap((from): PlayedSong[] => {
    const song = readSong(from);
    if (!song) return [];
    const copy = (from as PlayedSong).copy;
    return [{ ...song, ...(typeof copy?.path === "string" && typeof copy.title === "string" && { copy }) }];
  });
  return read.length > 0 ? { code, startedAt, songs: read } : NOTHING;
}

function load(): Played {
  try {
    return readPlayed(JSON.parse(localStorage.getItem(KEY) ?? "null"));
  } catch {
    return NOTHING;
  }
}

export const useJamPlayed = create<Played & { forget: () => void }>((set) => ({
  ...load(),
  forget: () => {
    keep(KEY, null);
    set(NOTHING);
  },
}));

const change = (next: Played) => {
  useJamPlayed.setState(next);
  const { code, startedAt, songs } = next;
  // The demo's friends are made up, and so is what they played
  if (!isMadeUpJam()) keep(KEY, songs.length > 0 ? JSON.stringify({ code, startedAt, songs }) : null);
};

/** Notes each song of the Jam for as long as it runs. */
export function notePlayedSongs(): () => void {
  let current: { id: number; song: JamSong; isNew: boolean; heardMs: number; playing: boolean; since: number } | null = null;

  const heard = () => (current ? current.heardMs + (current.playing ? Date.now() - current.since : 0) : 0);
  const finish = () => {
    if (current?.isNew && heard() < Math.min(COUNTS_AFTER_MS, current.song.durationMs / 2)) {
      const { song } = current;
      const played = useJamPlayed.getState();
      change({ ...played, songs: played.songs.filter((s) => !isSameSong(s, song)) });
    }
    current = null;
  };
  const begin = ({ song: entry, playing }: JamPlaying, code: string) => {
    const played = useJamPlayed.getState();
    // Also after joining the same Jam again
    const before = played.code === code ? played : { code, startedAt: Date.now(), songs: [] };
    const song = readSong(entry);
    if (!song) return;
    const isNew = !before.songs.some((s) => isSameSong(s, song)) && before.songs.length < MOST;
    if (isNew || before !== played) change({ ...before, songs: isNew ? [...before.songs, song] : before.songs });
    current = { id: entry.id, song, isNew, heardMs: 0, playing, since: Date.now() };
  };
  const noteCopy = () => {
    const { source, has } = useJamStore.getState().follow;
    const copy = source === "server" && has === "yes" && current && usePlayerStore.getState().localPlaying();
    const song = current?.song;
    if (!copy || !song || !isSameSong(copy, song)) return;
    const played = useJamPlayed.getState();
    if (played.songs.some((s) => !s.copy && isSameSong(s, song))) change({ ...played, songs: played.songs.map((s) => (!s.copy && isSameSong(s, song) ? { ...s, copy } : s)) });
  };

  const look = () => {
    const { now, code } = useJamStore.getState();
    // Reconnecting keeps the song, and the music goes on meanwhile
    const on = isJamOn(useJamStore.getState()) && code !== null;
    if (current && (!on || now?.song.id !== current.id)) finish();
    if (!on || !now) return;
    if (!current) begin(now, code);
    else if (current.playing !== now.playing) {
      const { song, id, isNew } = current;
      current = { song, id, isNew, heardMs: heard(), playing: now.playing, since: Date.now() };
    }
    noteCopy();
  };
  look();
  const stop = useJamStore.subscribe((s, before) => {
    if (s.now !== before.now || s.code !== before.code || s.phase !== before.phase || s.follow !== before.follow) look();
  });
  return () => {
    stop();
    finish();
  };
}

/** Splits the songs into this person's own copies and the ones they don't have. */
export function sortPlayed(songs: PlayedSong[], library: LocalTrack[]): { have: LocalTrack[]; rest: JamSong[] } {
  const have: LocalTrack[] = [];
  const rest: JamSong[] = [];
  for (const song of songs) {
    const copy = findCopy(library, song) ?? song.copy;
    if (copy) have.push(copy);
    else rest.push(song);
  }
  return { have, rest };
}

/** One song on each line, to search for them somewhere else. */
export const playedAsText = (songs: JamSong[]) => songs.map(({ title, artist }) => (artist ? `${artist} - ${title}` : title)).join("\n");
