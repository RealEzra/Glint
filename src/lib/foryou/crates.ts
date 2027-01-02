import { seeded, shuffled } from "@/lib/foryou/random";
import { albumKey, byAlbumOrder, filedArtist } from "@/lib/local/libraryIndex";
import type { LocalTrack } from "@/lib/local/types";

/** A record in the crate. */
export interface CrateAlbum {
  key: string;
  title: string;
  artist: string;
  year: number | null;
  /** In the album's order. */
  tracks: LocalTrack[];
}

const MONTH_MS = 30 * 86_400_000;

/** In the first weeks nearly everything counts as never played, also what someone knows by heart from before. */
export const knowsLongAgo = (history: readonly { playedAt: number }[], now: number) => history.some((play) => now - play.playedAt > MONTH_MS);

/** One or two songs are a single, which isn't worth digging for. */
const MIN_TRACKS = 3;
export const SAMPLE_MS = 15_000;
/** Most songs have got going by then. */
const USUAL_PART = 0.35;

/** Whether there's any whole album, played or not. */
export function ownsAlbums(tracks: readonly LocalTrack[]): boolean {
  const songs = new Map<string, number>();
  return tracks.some((track) => {
    const key = track.missing ? "" : albumKey(track);
    if (!key) return false;
    songs.set(key, (songs.get(key) ?? 0) + 1);
    return songs.get(key)! >= MIN_TRACKS;
  });
}

/** Whole albums that are in the library but were never played, in another order each day. */
export function unplayedAlbums(tracks: readonly LocalTrack[], plays: (t: LocalTrack) => number, day: number): CrateAlbum[] {
  const albums = new Map<string, LocalTrack[]>();
  for (const track of tracks) {
    const key = track.missing ? "" : albumKey(track);
    if (!key) continue;
    const songs = albums.get(key);
    if (songs) songs.push(track);
    else albums.set(key, [track]);
  }
  const unplayed = [...albums].flatMap(([key, songs]): CrateAlbum[] => {
    if (songs.length < MIN_TRACKS || songs.some((t) => plays(t) > 0)) return [];
    const sorted = [...songs].sort(byAlbumOrder);
    return [{ key, title: sorted[0].album, artist: filedArtist(sorted[0]), year: sorted.find((t) => t.year)?.year ?? null, tracks: sorted }];
  });
  // Sorted first, so the order only depends on the day
  return shuffled(unplayed.sort((a, b) => (a.key < b.key ? -1 : 1)), seeded(day));
}

/** Where the liveliest stretch of a song begins, from 0 to 1. The very end is left out, since it often fades. */
export function bestPart(bars: readonly number[] | null, durationMs: number): number {
  if (!bars || bars.length < 8 || durationMs < SAMPLE_MS * 2) return USUAL_PART;
  const width = Math.max(1, Math.round((SAMPLE_MS / durationMs) * bars.length));
  const last = Math.floor(bars.length * 0.85) - width;
  let sum = bars.slice(0, width).reduce((a, b) => a + b, 0);
  let [best, at] = [sum, 0];
  for (let i = 1; i <= last; i++) {
    sum += bars[i + width - 1] - bars[i - 1];
    // Only when it's clearly louder, so the first chorus wins over the last
    if (sum > best * 1.02) [best, at] = [sum, i];
  }
  return at / bars.length;
}

/** The song to hear first: not the opening one, which is often an intro. */
export const firstSample = ({ tracks }: CrateAlbum) => Math.min(1, tracks.length - 1);
