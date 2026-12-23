import { normalizeText } from "@/lib/local/libraryIndex";
import type { LocalTrack } from "@/lib/local/types";

/** Enough detail to find a song again after its file moves. */
export type TrackRef = Pick<LocalTrack, "path" | "title" | "artist" | "album" | "durationMs">;

export interface Playlist {
  id: string;
  name: string;
  createdAt: number;
  tracks: TrackRef[];
}

export interface PlaylistFile {
  favorites: TrackRef[];
  playlists: Playlist[];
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

/** Finds library songs for saved entries: by path first, then by title, artist, album and length. */
export class TrackFinder {
  private byPath = new Map<string, LocalTrack>();
  private bySignature = new Map<string, LocalTrack[]>();

  constructor(tracks: LocalTrack[]) {
    for (const track of tracks) {
      this.byPath.set(track.path, track);
      const key = signature(track);
      const same = this.bySignature.get(key);
      if (same) same.push(track);
      else this.bySignature.set(key, [track]);
    }
  }

  find(ref: TrackRef): LocalTrack | null {
    return (
      this.byPath.get(ref.path) ??
      this.bySignature.get(signature(ref))?.find((t) => Math.abs(t.durationMs - ref.durationMs) <= 2000) ??
      null
    );
  }

  resolve(refs: TrackRef[]): ResolvedRef[] {
    return refs.map((ref) => ({ ref, track: this.find(ref) }));
  }
}

/** Adds songs to the end, leaving out ones that are already there. */
export function addRefs(refs: TrackRef[], tracks: LocalTrack[]): TrackRef[] {
  const seen = new Set(refs.map((r) => r.path));
  const added: TrackRef[] = [];
  for (const track of tracks) {
    if (seen.has(track.path)) continue;
    seen.add(track.path);
    added.push(toRef(track));
  }
  return added.length > 0 ? [...refs, ...added] : refs;
}

export function moveItem<T>(items: T[], from: number, to: number): T[] {
  if (from === to || !(from in items) || !(to in items)) return items;
  const next = [...items];
  next.splice(to, 0, next.splice(from, 1)[0]);
  return next;
}
