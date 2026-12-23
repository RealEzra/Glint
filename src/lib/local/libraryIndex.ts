import type { LocalTrack } from "@/lib/local/types";

export type SongSort = "title" | "artist" | "album" | "added" | "duration";

export interface LibraryAlbum {
  key: string;
  title: string;
  artist: string;
  year: number;
  tracks: LocalTrack[];
}

export interface LibraryArtist {
  key: string;
  name: string;
  tracks: LocalTrack[];
  albumCount: number;
}

const collator = new Intl.Collator(undefined, { numeric: true, sensitivity: "base" });
export const compareText = collator.compare;

/** Lowercase without accents, so "beyonce" finds "Beyoncé". */
export function normalizeText(text: string): string {
  return text.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();
}

const isVarious = (name: string) => /^(various( artists)?|va)$/i.test(name.trim());

function folderOf(path: string): string {
  return path.slice(0, Math.max(path.lastIndexOf("/"), path.lastIndexOf("\\")));
}

/**
 * Songs share an album when the title and album artist match. Without an album artist
 * the folder decides, which keeps compilations together and same-named albums apart.
 */
export function albumKey(track: LocalTrack): string {
  if (!track.album) return "";
  return `${normalizeText(track.album)}|${track.albumArtist ? normalizeText(track.albumArtist) : folderOf(track.path)}`;
}

/** The artist a song is filed under: "Daft Punk", not "Daft Punk feat. Pharrell". */
export function filedArtist(track: LocalTrack): string {
  return track.albumArtist && !isVarious(track.albumArtist) ? track.albumArtist : track.artist;
}

export const artistKey = (track: LocalTrack) => normalizeText(filedArtist(track));

function groupBy(tracks: LocalTrack[], keyOf: (t: LocalTrack) => string): Map<string, LocalTrack[]> {
  const groups = new Map<string, LocalTrack[]>();
  for (const track of tracks) {
    const key = keyOf(track);
    if (!key) continue;
    const group = groups.get(key);
    if (group) group.push(track);
    else groups.set(key, [track]);
  }
  return groups;
}

export function byAlbumOrder(a: LocalTrack, b: LocalTrack): number {
  return (
    (a.discNumber || 1) - (b.discNumber || 1) ||
    (a.trackNumber || 0) - (b.trackNumber || 0) ||
    compareText(a.title, b.title)
  );
}

export function buildAlbums(tracks: LocalTrack[]): LibraryAlbum[] {
  return [...groupBy(tracks, albumKey)]
    .map(([key, group]) => {
      const sorted = group.sort(byAlbumOrder);
      const artists = new Set(sorted.map((t) => normalizeText(t.artist)));
      return {
        key,
        title: sorted[0].album,
        artist: sorted[0].albumArtist || (artists.size === 1 ? sorted[0].artist : "Various Artists"),
        year: Math.max(...sorted.map((t) => t.year ?? 0)),
        tracks: sorted,
      };
    })
    .sort((a, b) => compareText(a.title, b.title) || compareText(a.artist, b.artist));
}

export function buildArtists(tracks: LocalTrack[]): LibraryArtist[] {
  return [...groupBy(tracks, artistKey)]
    .map(([key, group]) => ({
      key,
      name: filedArtist(group[0]),
      tracks: group.sort((a, b) => (a.year ?? 0) - (b.year ?? 0) || compareText(a.album, b.album) || byAlbumOrder(a, b)),
      albumCount: new Set(group.map(albumKey).filter(Boolean)).size,
    }))
    .sort((a, b) => compareText(a.name, b.name));
}

export function sortSongs(tracks: LocalTrack[], sort: SongSort): LocalTrack[] {
  const byTitle = (a: LocalTrack, b: LocalTrack) => compareText(a.title, b.title) || compareText(a.artist, b.artist);
  const compare: Record<SongSort, (a: LocalTrack, b: LocalTrack) => number> = {
    title: byTitle,
    artist: (a, b) => compareText(a.artist, b.artist) || compareText(a.album, b.album) || byAlbumOrder(a, b),
    album: (a, b) => compareText(a.album, b.album) || compareText(albumKey(a), albumKey(b)) || byAlbumOrder(a, b),
    added: (a, b) => (b.addedAt ?? 0) - (a.addedAt ?? 0) || byTitle(a, b),
    duration: (a, b) => a.durationMs - b.durationMs || byTitle(a, b),
  };
  return [...tracks].sort(compare[sort]);
}

const haystacks = new WeakMap<LocalTrack, string>();

/** A test for songs containing every word of the query, in any order. */
export function songMatcher(query: string): (track: LocalTrack) => boolean {
  const words = normalizeText(query).split(/\s+/).filter(Boolean);
  return (track) => {
    let text = haystacks.get(track);
    if (text === undefined) {
      text = normalizeText(`${track.title} ${track.artist} ${track.albumArtist ?? ""} ${track.album} ${track.genre ?? ""}`);
      haystacks.set(track, text);
    }
    return words.every((word) => text.includes(word));
  };
}

export function textMatches(query: string, ...fields: string[]): boolean {
  const text = normalizeText(fields.join(" "));
  return normalizeText(query).split(/\s+/).every((word) => text.includes(word));
}
