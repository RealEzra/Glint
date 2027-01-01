// deskthing-app uses this file too, so it can't import anything with "@/".
import { compact, type NamedSong, readSongNames, readVersion, sameVersion, scriptFits } from "../songName";
import { shiftLines, shiftWords, type TimedLine, type TimedWord } from "./computerLyrics";

export type LyricLine = TimedLine;

export interface LyricsResult {
  id: number;
  trackName: string;
  artistName: string;
  instrumental: boolean;
  syncedLines: LyricLine[];
  plainLyrics: string | null;
  /** Where they came from. LRCLIB when left out. */
  source?: "file" | "tags" | "server" | "own";
}

/** One search result, before anyone picked it. */
export interface LyricsVersion {
  id: number;
  title: string;
  artist: string;
  album: string;
  durationMs: number;
  instrumental: boolean;
  synced: boolean;
  /** With times in front of the lines when it's synced. */
  text: string;
  firstLines: string;
}

interface LrcLibResponse {
  id: number;
  trackName: string;
  artistName: string;
  albumName?: string | null;
  duration?: number;
  instrumental: boolean;
  plainLyrics: string | null;
  syncedLyrics: string | null;
}

const LRC_TIME = /^\s*\[(\d{1,3}):(\d{2})(?:[.:](\d{1,3}))?\]/;
/** Shifts every line, in milliseconds. Positive values show the words earlier. */
const LRC_OFFSET = /^\s*\[offset:\s*([+-]?\d+)\s*\]/im;
/** The time of each word, which some files add inside the line. */
const LRC_WORD_TIME = /<(\d{1,3}):(\d{2})(?:[.:](\d{1,3}))?>/g;
/** Word times may start this much before their line. Anything earlier belongs to something else. */
const EARLY_MS = 500;

const toMs = (minutes: string, seconds: string, fraction = "0") =>
  Number(minutes) * 60_000 + Number(seconds) * 1000 + Number(fraction.padEnd(3, "0"));

/**
 * Reads "<00:12.00>Two <00:12.50>words<00:13.00>". A time without words after it ends the word before it.
 * Gives nothing when the times can't be right, so the line is still shown with a guess.
 */
function readWords(line: string, lineMs: number): TimedWord[] | undefined {
  // The words before the first time begin with the line. After that come minutes, seconds, fraction and words.
  const [before, ...rest] = line.split(LRC_WORD_TIME);
  const pieces = [{ timeMs: lineMs, text: before }];
  for (let i = 0; i < rest.length; i += 4) pieces.push({ timeMs: toMs(rest[i], rest[i + 1], rest[i + 2]), text: rest[i + 3] });
  if (!before.trim()) pieces.shift();

  const words: TimedWord[] = [];
  let latest = lineMs - EARLY_MS;
  for (const piece of pieces) {
    const last = words[words.length - 1];
    let text = piece.text.replace(/\s+/g, " ");
    if (!last || last.text.endsWith(" ")) text = text.trimStart();
    if (!last && !text) continue;
    if (piece.timeMs < latest) return undefined;
    latest = piece.timeMs;
    if (piece.text.trim()) words.push({ timeMs: piece.timeMs, text });
    else {
      last.endMs ??= piece.timeMs;
      last.text += text;
    }
  }
  const last = words[words.length - 1];
  if (!last) return undefined;
  last.text = last.text.trimEnd();
  const timed = words.length > 1 ? latest > words[0].timeMs : last.endMs !== undefined && last.endMs > last.timeMs;
  return timed ? words : undefined;
}

export function parseSyncedLrc(lrc: string): LyricLine[] {
  const offsetMs = Number(lrc.match(LRC_OFFSET)?.[1] ?? 0);
  const lines: LyricLine[] = [];
  for (const rawLine of lrc.split(/\r?\n/)) {
    // A line that repeats, like a chorus, can start with several times
    const times: number[] = [];
    let rest = rawLine;
    for (let match = rest.match(LRC_TIME); match; match = rest.match(LRC_TIME)) {
      times.push(toMs(match[1], match[2], match[3]));
      rest = rest.slice(match[0].length);
    }
    const text = rest.replace(LRC_WORD_TIME, "").replace(/\s+/g, " ").trim() || "♪";
    // The words are timed for one of the repeats, and sung the same way in the others
    const [, minutes, seconds, fraction] = rest.split(LRC_WORD_TIME);
    const firstWord = minutes ? toMs(minutes, seconds, fraction) : 0;
    const sungAt = times.reduce((best, time) => (Math.abs(time - firstWord) < Math.abs(best - firstWord) ? time : best), times[0]);
    const words = minutes && times.length > 0 ? readWords(rest, sungAt) : undefined;
    for (const time of times) {
      const line = { timeMs: time, text, ...(words && { words: shiftWords(words, sungAt - time) }) };
      lines.push(...shiftLines([line], offsetMs));
    }
  }
  return lines.sort((a, b) => a.timeMs - b.timeMs);
}

function toLyricsResult(data: LrcLibResponse): LyricsResult {
  return {
    id: data.id,
    trackName: data.trackName,
    artistName: data.artistName,
    instrumental: Boolean(data.instrumental),
    syncedLines: data.syncedLyrics ? parseSyncedLrc(data.syncedLyrics) : [],
    plainLyrics: data.plainLyrics?.trim() || null,
  };
}

/** Whether LRCLIB really has nothing, rather than being down or busy. */
const hasNoMatch = (res: Response) => res.status === 404 || res.status === 400;

const lrclibError = (res: Response) => new Error(`LRCLIB answered with an error (${res.status}).`);

async function askLrclib(path: "get" | "search", words: Record<string, string>): Promise<Response> {
  return fetch(`https://lrclib.net/api/${path}?${new URLSearchParams(words)}`, { headers: { "Lrclib-Client": "Glint" } });
}

async function searchFor({ title, artist }: NamedSong): Promise<LrcLibResponse[]> {
  const res = await askLrclib("search", { track_name: title, artist_name: artist });
  if (!res.ok && !hasNoMatch(res)) throw lrclibError(res);
  const found: unknown = res.ok ? await res.json() : [];
  return Array.isArray(found) ? (found as LrcLibResponse[]) : [];
}

/** Two versions this far apart may still have the same words, but not at the same times. */
const SAME_WORDS_SEC = 12;
const SAME_TIMES_SEC = 3;

const hasWords = (v: LrcLibResponse) => Boolean(v.syncedLyrics?.trim() || v.plainLyrics?.trim());

/** A title without what's in brackets or after a dash. */
const baseTitle = (title: string) => compact(title.replace(/\s*[([（［【].*$/, "").replace(/\s+[-–—]\s+.*$/, "")) || compact(title);

interface Wanted {
  /** As the player says it, to tell which version it is. */
  title: string;
  album?: string;
  durationMs?: number;
}

/** The entry that fits best, without its times when those belong to another version. Null when none surely is this song. */
function chooseLyrics(found: LrcLibResponse[], name: NamedSong, wanted: Wanted): LyricsResult | null {
  const artist = compact(name.artist);
  // The artist's name isn't about the version, as with the band called Live
  const version = readVersion(wanted.title.split(name.artist).join(" "), wanted.album);
  const off = (v: LrcLibResponse) => (wanted.durationMs && v.duration ? Math.abs(v.duration - wanted.durationMs / 1000) : 0);
  // Players that name the album play the song itself, only shortened by a crossfade. Videos often have an intro.
  const slack = wanted.album && !version.live ? SAME_WORDS_SEC : SAME_TIMES_SEC;

  const fitting = found.flatMap((v) => {
    const by = compact(v.artistName ?? "");
    if (!artist || !by || (!by.includes(artist) && !artist.includes(by))) return [];
    const title = v.trackName ?? "";
    if (compact(title) !== compact(name.title) && baseTitle(title) !== baseTitle(name.title)) return [];
    const theirs = readVersion(title, v.albumName ?? "");
    if (!sameVersion(theirs, version) || off(v) > SAME_WORDS_SEC) return [];
    if (!scriptFits(name.title, `${v.syncedLyrics ?? ""}${v.plainLyrics ?? ""}`)) return [];
    // A concert can have the studio version's length by chance, but it's never sung at the same times
    const timed = Boolean(v.syncedLyrics) && off(v) <= slack && theirs.live === version.live;
    return [{ v, timed }];
  });
  const rank = ({ v, timed }: (typeof fitting)[number]) => (timed ? 0 : hasWords(v) ? 1 : 2);
  const best = fitting.sort((a, b) => rank(a) - rank(b) || off(a.v) - off(b.v))[0];
  if (!best) return null;
  const lyrics = toLyricsResult(best.v);
  if (best.timed || lyrics.syncedLines.length === 0) return lyrics;
  return { ...lyrics, syncedLines: [], plainLyrics: lyrics.plainLyrics ?? lyrics.syncedLines.map((l) => l.text).join("\n") };
}

/** Null means there are no lyrics, which gets saved. Throws when LRCLIB couldn't say. */
export async function fetchLyrics(params: {
  trackName: string;
  /** Empty when unknown. Then only titles that name the artist are looked up. */
  artistName: string;
  albumName?: string;
  durationMs?: number;
}): Promise<LyricsResult | null> {
  const { trackName: title, artistName: artist, albumName: album, durationMs } = params;
  const names = readSongNames(title, artist, album);
  /** Fine to show when there's nothing better. */
  let words: LyricsResult | null = null;
  let translated: LyricsResult | null = null;
  let error: Error | null = null;

  if (artist) {
    const res = await askLrclib("get", {
      track_name: title,
      artist_name: artist,
      ...(album && { album_name: album }),
      ...(durationMs && { duration: String(Math.round(durationMs / 1000)) }),
    });
    if (res.ok) {
      const exact = (await res.json()) as LrcLibResponse;
      const lyrics = toLyricsResult(exact);
      if (!scriptFits(title, `${exact.syncedLyrics ?? ""}${exact.plainLyrics ?? ""}`)) translated = lyrics;
      else if (lyrics.instrumental || lyrics.syncedLines.length > 0) return lyrics;
      else if (lyrics.plainLyrics) words = lyrics;
    } else if (!hasNoMatch(res)) error = lrclibError(res);
    names.unshift({ title, artist });
  }

  // The player's own names first, then what they may really mean
  const asked = new Set<string>();
  for (const name of names) {
    const key = `${name.title}|${name.artist}`.toLowerCase();
    if (asked.has(key)) continue;
    asked.add(key);
    try {
      const lyrics = chooseLyrics(await searchFor(name), name, { title, album, durationMs });
      if (lyrics?.syncedLines.length) return lyrics;
      words ??= lyrics;
    } catch (err) {
      error ??= err instanceof Error ? err : new Error(String(err));
      break;
    }
  }
  if (words ?? translated) return words ?? translated;
  // The exact lookup can know songs that the search misses
  if (error) throw error;
  return null;
}

/** Every version LRCLIB finds. */
export async function searchLyrics({ title, artist }: { title: string; artist: string }): Promise<LyricsVersion[]> {
  const query = new URLSearchParams({ track_name: title, ...(artist ? { artist_name: artist } : {}) });
  const res = await fetch(`https://lrclib.net/api/search?${query}`, { headers: { "Lrclib-Client": "Glint" } });
  if (!res.ok) throw lrclibError(res);
  const found = (await res.json()) as LrcLibResponse[];
  return found.map((v) => {
    const synced = Boolean(v.syncedLyrics?.trim());
    const text = (synced ? v.syncedLyrics : v.plainLyrics) ?? "";
    const words = synced ? parseSyncedLrc(text).map((l) => l.text) : text.split(/\r?\n/);
    return {
      id: v.id,
      title: v.trackName,
      artist: v.artistName,
      album: v.albumName ?? "",
      durationMs: Math.round((v.duration ?? 0) * 1000),
      instrumental: Boolean(v.instrumental),
      synced,
      text,
      firstLines: words.map((w) => w.trim()).filter((w) => w && w !== "♪").slice(0, 2).join(" / "),
    };
  });
}
