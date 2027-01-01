import { albumKey, artistKey, filedArtist, normalizeText, songMatcher } from "@/lib/local/libraryIndex";
import type { LocalTrack } from "@/lib/local/types";

export interface FoundGroup {
  key: string;
  name: string;
  /** The artist, for albums. */
  detail: string;
  songs: number;
  /** One of its songs, for the cover. */
  track: LocalTrack;
}

interface Named<T> {
  item: T;
  /** What it's called, ready to compare. */
  name: string;
  /** Everything it can be found by. */
  text: string;
}

export interface SearchIndex {
  songs: Named<LocalTrack>[];
  albums: Named<FoundGroup>[];
  artists: Named<FoundGroup>[];
}

/** Gathers albums and artists in one pass. Nothing is sorted, since only the best few are ever shown. */
export function buildSearchIndex(tracks: readonly LocalTrack[]): SearchIndex {
  const albums = new Map<string, FoundGroup>();
  const artists = new Map<string, FoundGroup>();
  const songs: Named<LocalTrack>[] = [];
  const count = (groups: Map<string, FoundGroup>, key: string, name: string, detail: string, track: LocalTrack) => {
    if (!key) return;
    const group = groups.get(key);
    if (group) group.songs++;
    else groups.set(key, { key, name, detail, songs: 1, track });
  };
  for (const track of tracks) {
    if (track.missing) continue;
    songs.push({ item: track, name: normalizeText(track.title), text: "" });
    count(albums, albumKey(track), track.album, track.albumArtist || track.artist, track);
    count(artists, artistKey(track), filedArtist(track), "", track);
  }
  const named = (groups: Map<string, FoundGroup>) =>
    [...groups.values()].map((item) => ({ item, name: normalizeText(item.name), text: normalizeText(`${item.name} ${item.detail}`) }));
  return { songs, albums: named(albums), artists: named(artists) };
}

/** 0 when the name starts with what was typed, 1 when one of its words does, 2 when it's anywhere in the name, 3 otherwise. */
export function matchRank(name: string, query: string): number {
  const at = name.indexOf(query);
  if (at === 0) return 0;
  if (at < 0) return 3;
  return name.includes(` ${query}`) ? 1 : 2;
}

/** The best few, in the order they came within each rank. Stops as soon as nothing better can follow. */
function best<T>(entries: readonly Named<T>[], query: string, matches: (entry: Named<T>) => boolean, max: number): T[] {
  const ranked: T[][] = [[], [], [], []];
  for (const entry of entries) {
    if (!matches(entry)) continue;
    const rank = ranked[matchRank(entry.name, query)];
    if (rank.length < max) rank.push(entry.item);
    if (ranked[0].length >= max) break;
  }
  return ranked.flat().slice(0, max);
}

export interface LibraryResults {
  songs: LocalTrack[];
  albums: FoundGroup[];
  artists: FoundGroup[];
}

export function searchLibrary(index: SearchIndex, typed: string, max: { songs: number; groups: number }): LibraryResults {
  const query = normalizeText(typed).trim();
  if (!query) return { songs: [], albums: [], artists: [] };
  const words = query.split(/\s+/);
  const isSong = songMatcher(query);
  const inGroup = ({ text }: Named<FoundGroup>) => words.every((word) => text.includes(word));
  return {
    songs: best(index.songs, query, (e) => isSong(e.item), max.songs),
    albums: best(index.albums, query, inGroup, max.groups),
    artists: best(index.artists, query, inGroup, max.groups),
  };
}

/** The same order for short lists, such as pages and actions. `words` are other ways to look for one. */
export function searchNamed<T extends { name: string; words?: string }>(items: readonly T[], typed: string, max: number): T[] {
  const query = normalizeText(typed).trim();
  if (!query) return [];
  const words = query.split(/\s+/);
  const entries = items.map((item) => ({ item, name: normalizeText(item.name), text: normalizeText(`${item.name} ${item.words ?? ""}`) }));
  return best(entries, query, ({ text }) => words.every((word) => ` ${text}`.includes(` ${word}`)), max);
}
