import { normalizeText } from "@/lib/local/libraryIndex";
import type { Rating } from "@/lib/local/ratings";
import type { SmartRules } from "@/lib/local/smartPlaylists";
import type { LocalTrack } from "@/lib/local/types";
import { isOnServer, isServerPath } from "@/lib/server/serverSong";

/** Enough detail to find a song again after its file moves. */
export type TrackRef = Pick<LocalTrack, "path" | "title" | "artist" | "album" | "durationMs">;

export interface Playlist {
  id: string;
  name: string;
  createdAt: number;
  tracks: TrackRef[];
  /** Makes it a smart playlist, which finds its own songs. `tracks` stays empty. */
  rules?: SmartRules;
}

export interface PlaylistFile {
  favorites: TrackRef[];
  playlists: Playlist[];
  /** Missing in files from before 0.8. */
  ratings?: Rating[];
  /** Copies of songs that the library leaves out. Missing in files from before 0.8. */
  hidden?: TrackRef[];
}

export interface ResolvedRef {
  ref: TrackRef;
  /** The library song, or null when it's gone. */
  track: LocalTrack | null;
}

export function toRef({ path, title, artist, album, durationMs }: LocalTrack): TrackRef {
  // Android wants a whole number of milliseconds, and so does the saved file
  return { path, title, artist, album, durationMs: Math.max(0, Math.round(durationMs)) };
}

const signature = (t: TrackRef) => [t.title, t.artist, t.album].map(normalizeText).join("|");

/**
 * Finds library songs for saved entries: by path first, then by title, artist, album and length.
 * Songs on the connected music server are found too, but a file never stands in for one of them, or the other way around.
 */
export class TrackFinder<T extends TrackRef = LocalTrack> {
  private byPath = new Map<string, T>();
  private bySignature = new Map<string, T[]>();
  private byName: Map<string, T[]> | null = null;
  /** Made once for each song, so lists can tell that it's still the same one. */
  private onServer = new Map<string, T>();

  /** `server` is the key of the connected music server. */
  constructor(tracks: T[], private readonly server: string | null = null) {
    for (const track of tracks) {
      this.byPath.set(track.path, track);
      if (isServerPath(track.path)) continue;
      const key = signature(track);
      const same = this.bySignature.get(key);
      if (same) same.push(track);
      else this.bySignature.set(key, [track]);
    }
  }

  /** The whole library of a server isn't here, but saved entries have all that's needed to play a song. */
  private findOnServer(ref: TrackRef): T | null {
    if (!isOnServer(ref.path, this.server)) return null;
    let track = this.onServer.get(ref.path);
    if (!track) this.onServer.set(ref.path, (track = { ...ref } as T));
    return track;
  }

  find(ref: TrackRef): T | null {
    if (isServerPath(ref.path)) return this.byPath.get(ref.path) ?? this.findOnServer(ref);
    return (
      this.byPath.get(ref.path) ??
      this.bySignature.get(signature(ref))?.find((t) => Math.abs(t.durationMs - ref.durationMs) <= 2000) ??
      null
    );
  }

  /** A song known only by what was playing, such as one from the listening history. */
  findSong(title: string, artist: string, durationMs: number): T | null {
    if (!this.byName) {
      this.byName = new Map();
      for (const track of this.byPath.values()) {
        if (isServerPath(track.path)) continue;
        const key = `${normalizeText(track.title)}|${normalizeText(track.artist)}`;
        const same = this.byName.get(key);
        if (same) same.push(track);
        else this.byName.set(key, [track]);
      }
    }
    const matches = this.byName.get(`${normalizeText(title)}|${normalizeText(artist)}`);
    return matches?.find((t) => Math.abs(t.durationMs - durationMs) <= 2000) ?? null;
  }

  resolve(refs: TrackRef[]): { ref: TrackRef; track: T | null }[] {
    return refs.map((ref) => ({ ref, track: this.find(ref) }));
  }
}

/** The library songs that entries stand for when their own file isn't there anymore. */
function movedPaths(refs: TrackRef[], library: LocalTrack[]): string[] {
  const here = new Set(library.map((t) => t.path));
  const gone = refs.filter((r) => !here.has(r.path) && !isServerPath(r.path));
  if (gone.length === 0) return [];
  return new TrackFinder(library).resolve(gone).flatMap(({ track }) => (track ? [track.path] : []));
}

/** Adds songs to the end, leaving out ones that are already there, also under the path they had before they were moved. */
export function addRefs(refs: TrackRef[], tracks: LocalTrack[], library: LocalTrack[] = []): TrackRef[] {
  const seen = new Set([...refs.map((r) => r.path), ...movedPaths(refs, library)]);
  const added: TrackRef[] = [];
  for (const track of tracks) {
    if (seen.has(track.path)) continue;
    seen.add(track.path);
    added.push(toRef(track));
  }
  return added.length > 0 ? [...refs, ...added] : refs;
}

/** Puts removed entries back where they were in `before`, also when the list has changed since. */
export function restoreRefs(now: TrackRef[], before: TrackRef[], removed: number[]): TrackRef[] {
  const next = [...now];
  const copies = (refs: TrackRef[], path: string) => refs.filter((r) => r.path === path).length;
  for (const index of [...removed].sort((a, b) => a - b)) {
    const ref = before[index];
    // It may have been added again
    if (!ref || copies(next, ref.path) >= copies(before, ref.path)) continue;
    // Right after the entry it used to follow, or else before the first one that came later
    const earlier = before.slice(0, index).reverse().find((r) => next.includes(r));
    const later = before.slice(index + 1).find((r) => next.includes(r));
    const at = earlier ? next.indexOf(earlier) + 1 : later ? next.indexOf(later) : next.length;
    next.splice(at, 0, ref);
  }
  return next;
}

export function moveItem<T>(items: T[], from: number, to: number): T[] {
  if (from === to || !(from in items) || !(to in items)) return items;
  const next = [...items];
  next.splice(to, 0, next.splice(from, 1)[0]);
  return next;
}
