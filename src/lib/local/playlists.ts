import { normalizeText } from "@/lib/local/libraryIndex";
import type { SmartRules } from "@/lib/local/smartPlaylists";
import type { LocalTrack } from "@/lib/local/types";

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
export class TrackFinder<T extends TrackRef = LocalTrack> {
  private byPath = new Map<string, T>();
  private bySignature = new Map<string, T[]>();
  private byName: Map<string, T[]> | null = null;

  constructor(tracks: T[]) {
    for (const track of tracks) {
      this.byPath.set(track.path, track);
      const key = signature(track);
      const same = this.bySignature.get(key);
      if (same) same.push(track);
      else this.bySignature.set(key, [track]);
    }
  }

  find(ref: TrackRef): T | null {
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
