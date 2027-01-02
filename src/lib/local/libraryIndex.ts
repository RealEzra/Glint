import { isServerPath } from "../server/serverSong";
import type { LocalTrack } from "@/lib/local/types";

export type SongSort = "title" | "artist" | "album" | "added" | "duration" | "rating" | "type" | "size";

export type AlbumSort = "title" | "artist" | "year" | "added";

export interface LibraryAlbum {
  key: string;
  title: string;
  artist: string;
  year: number;
  tracks: LocalTrack[];
}

/** Songs that share an artist or a genre. */
export interface LibraryGroup {
  key: string;
  name: string;
  tracks: LocalTrack[];
  albumCount: number;
}

const collator = new Intl.Collator(undefined, { numeric: true, sensitivity: "base" });
/** "(Everything I Do)" belongs with the E, and "“Heroes”" with the H. */
const OPENING = /^[\s"'“‘(¿¡[]+/u;
const sortName = (name: string) => name.replace(OPENING, "") || name;
export const compareText = (a: string, b: string) => collator.compare(sortName(a), sortName(b)) || collator.compare(a, b);

/**
 * Marks that people leave out when they type: accents, and vowel signs in Arabic and Hebrew.
 * In scripts such as Hindi and Japanese they make another letter, so there they stay.
 */
const EXTRA_MARKS = /([\p{Script=Latin}\p{Script=Greek}\p{Script=Cyrillic}\p{Script=Arabic}\p{Script=Hebrew}]|[^\p{L}\p{M}\p{Cf}])\p{M}+/gu;

/** Lowercase without accents and with straight quotes, so "beyonce" finds "Beyoncé" and "don't" finds "Don’t". */
export function normalizeText(text: string): string {
  return text.normalize("NFD").replace(EXTRA_MARKS, "$1").replace(/[‘’ʼ]/g, "'").replace(/[“”]/g, '"').toLowerCase();
}

const isVarious = (name: string) => /^(various( artists)?|va)$/i.test(name.trim());

const parentOf = (path: string) => path.slice(0, Math.max(0, path.lastIndexOf("/"), path.lastIndexOf("\\")));

/** Albums with several discs often have a folder for each, such as "CD1" or "Disc 2". */
const DISC_FOLDER = /(?:^|[\\/])(?:cd|dis[ck]|disque|disco)[\s._-]*(\d{1,2})$/i;

function folderOf(path: string): string {
  const folder = parentOf(path);
  return DISC_FOLDER.test(folder) ? parentOf(folder) : folder;
}

const discOf = (track: LocalTrack) => track.discNumber || Number(DISC_FOLDER.exec(parentOf(track.path))?.[1]) || 1;

/**
 * Songs share an album when the title and album artist match. Without an album artist
 * the folder decides, whatever the disc, which keeps compilations together and same-named albums apart.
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
    discOf(a) - discOf(b) ||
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

export function buildArtists(tracks: LocalTrack[]): LibraryGroup[] {
  return [...groupBy(tracks, artistKey)]
    .map(([key, group]) => ({
      key,
      name: filedArtist(group[0]),
      tracks: group.sort((a, b) => (a.year ?? 0) - (b.year ?? 0) || compareText(a.album, b.album) || byAlbumOrder(a, b)),
      albumCount: countAlbums(group),
    }))
    .sort((a, b) => compareText(a.name, b.name));
}

const countAlbums = (tracks: LocalTrack[]) => new Set(tracks.map(albumKey).filter(Boolean)).size;

/** Files can name several genres, as in "Rock; Indie". The song is then in each of them. */
export function buildGenres(tracks: LocalTrack[]): LibraryGroup[] {
  const genres = new Map<string, { name: string; tracks: Set<LocalTrack> }>();
  for (const track of tracks) {
    for (const part of (track.genre ?? "").split(/[;\0]/)) {
      const name = part.trim();
      if (!name) continue;
      const key = normalizeText(name);
      const genre = genres.get(key);
      if (genre) genre.tracks.add(track);
      else genres.set(key, { name, tracks: new Set([track]) });
    }
  }
  return [...genres]
    .map(([key, { name, tracks: songs }]) => ({ key, name, tracks: sortSongs([...songs], "artist"), albumCount: countAlbums([...songs]) }))
    .sort((a, b) => compareText(a.name, b.name));
}

export function sortAlbums(albums: LibraryAlbum[], sort: AlbumSort): LibraryAlbum[] {
  const byTitle = (a: LibraryAlbum, b: LibraryAlbum) => compareText(a.title, b.title) || compareText(a.artist, b.artist);
  if (sort === "title") return [...albums].sort(byTitle);
  if (sort === "artist") return [...albums].sort((a, b) => compareText(a.artist, b.artist) || a.year - b.year || byTitle(a, b));
  if (sort === "year") return [...albums].sort((a, b) => b.year - a.year || byTitle(a, b));
  const added = new Map(albums.map((a) => [a, a.tracks.reduce((latest, t) => Math.max(latest, t.addedAt ?? 0), 0)]));
  return [...albums].sort((a, b) => added.get(b)! - added.get(a)! || byTitle(a, b));
}

export interface Letter {
  letter: string;
  /** The first entry that starts with it. */
  index: number;
}

function letterOf(name: string): string {
  const [first = ""] = normalizeText(sortName(name));
  // There are thousands of these, so they share one place
  if (/\p{Script=Han}/u.test(first)) return "漢";
  return /\p{L}/u.test(first) ? first.toUpperCase() : "#";
}

/** Where each letter begins in a sorted list of names. */
export function findLetters(names: string[]): Letter[] {
  const letters = new Map<string, number>();
  names.forEach((name, index) => {
    const letter = letterOf(name);
    if (!letters.has(letter)) letters.set(letter, index);
  });
  return [...letters].map(([letter, index]) => ({ letter, index }));
}

/** "FLAC" or "MP3", from the end of the file's name. Empty when nobody can tell, as for songs on a music server. */
export function fileType({ path }: Pick<LocalTrack, "path">): string {
  if (isServerPath(path)) return "";
  return /[^\\/]\.([a-z0-9]{1,5})$/i.exec(path)?.[1].toUpperCase() ?? "";
}

export const megabytes = (bytes: number) => `${(bytes / 1_000_000).toFixed(1)} MB`;

/** `starsOf` is only needed to sort by rating. */
export function sortSongs(tracks: LocalTrack[], sort: SongSort, starsOf: (path: string) => number = () => 0): LocalTrack[] {
  const byTitle = (a: LocalTrack, b: LocalTrack) => compareText(a.title, b.title) || compareText(a.artist, b.artist);
  const types = new Map(sort === "type" ? tracks.map((t) => [t, fileType(t)]) : []);
  const compare: Record<SongSort, (a: LocalTrack, b: LocalTrack) => number> = {
    title: byTitle,
    artist: (a, b) => compareText(a.artist, b.artist) || compareText(a.album, b.album) || byAlbumOrder(a, b),
    album: (a, b) => compareText(a.album, b.album) || compareText(albumKey(a), albumKey(b)) || byAlbumOrder(a, b),
    added: (a, b) => (b.addedAt ?? 0) - (a.addedAt ?? 0) || byTitle(a, b),
    duration: (a, b) => a.durationMs - b.durationMs || byTitle(a, b),
    rating: (a, b) => starsOf(b.path) - starsOf(a.path) || byTitle(a, b),
    // What nobody knows comes last
    type: (a, b) => {
      const [x, y] = [types.get(a) ?? "", types.get(b) ?? ""];
      return Number(!x) - Number(!y) || compareText(x, y) || byTitle(a, b);
    },
    size: (a, b) => (b.size ?? 0) - (a.size ?? 0) || byTitle(a, b),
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
