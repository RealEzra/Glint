import type { TimedLine } from "../../src/lib/lyrics/computerLyrics";
import { fetchLyrics } from "../../src/lib/lyrics/lrclib";
import { mainArtist } from "../../src/lib/songName";

interface Song {
  title: string;
  artist: string;
  album: string;
  durationMs: number;
}

const MAX_SAVED = 200;
/** Someone may add the lyrics tomorrow, so a song without any is only remembered for a day. */
const MISSING_FOR_MS = 24 * 60 * 60 * 1000;

const saved = new Map<string, { lines: TimedLine[]; at: number }>();

/** The timed lines Glint itself would find on LRCLIB. Empty when there are none. Throws when LRCLIB couldn't say, which isn't saved. */
export async function findOnlineLyrics({ title, artist, album, durationMs }: Song): Promise<TimedLine[]> {
  const key = JSON.stringify([title, artist, album, Math.round(durationMs / 1000)]);
  const known = saved.get(key);
  if (known && (known.lines.length > 0 || Date.now() - known.at < MISSING_FOR_MS)) return known.lines;

  const found = await fetchLyrics({ trackName: title, artistName: mainArtist(artist), albumName: album || undefined, durationMs: durationMs || undefined });
  const lines = found?.syncedLines ?? [];
  saved.delete(key);
  saved.set(key, { lines, at: Date.now() });
  if (saved.size > MAX_SAVED) saved.delete(saved.keys().next().value!);
  return lines;
}
