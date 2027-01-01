import type { TrackRef } from "@/lib/local/playlists";
import type { LocalTrack } from "@/lib/local/types";

export interface SplitLibrary {
  /** What the library shows, searches and shuffles. */
  tracks: LocalTrack[];
  /** Copies someone hid. Playlists, favorites, stars and the history still find them. */
  hiddenTracks: LocalTrack[];
}

/** Takes the hidden copies out of the library. Only by path: another copy with the same names is the one that should stay. */
export function splitHidden(all: LocalTrack[], hidden: TrackRef[]): SplitLibrary {
  if (hidden.length === 0) return { tracks: all, hiddenTracks: [] };
  const paths = new Set(hidden.map((r) => r.path));
  const hiddenTracks = all.filter((t) => paths.has(t.path));
  return hiddenTracks.length > 0 ? { tracks: all.filter((t) => !paths.has(t.path)), hiddenTracks } : { tracks: all, hiddenTracks };
}

const joined = new WeakMap<LocalTrack[], { tracks: LocalTrack[]; all: LocalTrack[] }>();

/**
 * Every song, for finding saved ones. The hidden copies come last, so one that's only known by its name is a copy the
 * library shows. The list stays the same until the library changes.
 */
export function everyTrack({ tracks, hiddenTracks }: SplitLibrary): LocalTrack[] {
  if (hiddenTracks.length === 0) return tracks;
  let made = joined.get(hiddenTracks);
  if (made?.tracks !== tracks) joined.set(hiddenTracks, (made = { tracks, all: [...tracks, ...hiddenTracks] }));
  return made.all;
}

/** Adds hidden copies from a backup. A copy at another path is another copy. */
export function mergeHidden(current: TrackRef[], saved: TrackRef[]): TrackRef[] {
  const known = new Set(current.map((r) => r.path));
  const added = saved.filter((r) => !known.has(r.path));
  return added.length > 0 ? [...current, ...added] : current;
}
