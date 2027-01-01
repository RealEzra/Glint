/** Finds your own copy of a song that somebody else shared. */
import { normalizeText } from "@/lib/local/libraryIndex";
import type { LocalTrack } from "@/lib/local/types";
import type { JamSong } from "./protocol";

/** Copies from different places are a little longer or shorter. More than this is usually another version. */
const LENGTH_MS = 5000;

const GUEST = /\b(feat|ft|featuring|with)\b\.?\s.*$/;
/** Says nothing about which recording it is. "Live" and "Remix" do, so they stay. */
const SAME_RECORDING = /\b(re-?master(ed)?|mono|stereo|explicit|clean|album version|single version|original (mix|version)|deluxe|bonus track)\b/;

const plain = (text: string) => text.replace(/['’‘`]/g, "").replace(/&/g, " and ").replace(/[^\p{L}\p{M}\p{N}]+/gu, " ").trim();

/** "Song (feat. Someone) - 2011 Remaster" becomes "song". */
export function songTitle(title: string): string {
  let text = normalizeText(title);
  text = text.replace(/[([{]([^)\]}]*)[)\]}]/g, (all, inside: string) => (GUEST.test(`${inside} `) || SAME_RECORDING.test(inside) ? " " : all));
  const parts = text.split(/\s[-–—]\s/);
  text = parts.filter((part, i) => i === 0 || !(SAME_RECORDING.test(part) || GUEST.test(`${part} `))).join(" ");
  // Without brackets only the short forms count, or "Dancing with Myself" would lose its end
  text = text.replace(/\s(feat|ft|featuring)\b\.?\s.*$/, "");
  return plain(text) || plain(normalizeText(title));
}

/** Everyone who is named, since tags and Spotify list guests differently. */
export function artistNames(artist: string): string[] {
  // What the library shows for files without one, while the Jam shares nothing then
  if (/^unknown artist$/i.test(artist.trim())) return [];
  return normalizeText(artist)
    .split(/\s*(?:[,;/&+×]|\b(?:feat|ft|featuring|with|and|vs|x)\b\.?)\s*/)
    .map((name) => plain(name).replace(/^the /, ""))
    .filter(Boolean);
}

function sameArtist(a: string, b: string): boolean {
  const names = new Set(artistNames(a));
  return names.size === 0 || artistNames(b).length === 0 ? names.size === artistNames(b).length : artistNames(b).some((name) => names.has(name));
}

type Song = Pick<LocalTrack, "title" | "artist" | "durationMs">;

const lengthApart = (a: Song, b: Song) => (a.durationMs > 0 && b.durationMs > 0 ? Math.abs(a.durationMs - b.durationMs) : LENGTH_MS);

export const isSameSong = (a: Song, b: Song) =>
  lengthApart(a, b) <= LENGTH_MS && songTitle(a.title) === songTitle(b.title) && sameArtist(a.artist, b.artist);

/** Titles of a whole library, made once for each list. */
const indexes = new WeakMap<readonly LocalTrack[], Map<string, LocalTrack[]>>();

function indexOf(tracks: readonly LocalTrack[]) {
  let index = indexes.get(tracks);
  if (!index) {
    index = new Map();
    for (const track of tracks) {
      const key = songTitle(track.title);
      const same = index.get(key);
      if (same) same.push(track);
      else index.set(key, [track]);
    }
    indexes.set(tracks, index);
  }
  return index;
}

/** The copy whose length is closest, and from the same album if there's a choice. */
export function findCopy(tracks: readonly LocalTrack[], song: JamSong): LocalTrack | null {
  const album = plain(normalizeText(song.album));
  const otherAlbum = (t: LocalTrack) => Number(plain(normalizeText(t.album)) !== album);
  const [best] = (indexOf(tracks).get(songTitle(song.title)) ?? [])
    .filter((track) => !track.missing && isSameSong(track, song))
    .sort((a, b) => Math.round(lengthApart(a, song) / 1000) - Math.round(lengthApart(b, song) / 1000) || otherAlbum(a) - otherAlbum(b));
  return best ?? null;
}
