import { getDemoLyrics } from "@/lib/demo/demoData";
import { getDemoLibraryLyrics } from "@/lib/demo/demoLibrary";
import { isDemoMode } from "@/lib/runtime";

export interface LyricLine {
  timeMs: number;
  text: string;
}

export interface LyricsResult {
  id: number;
  trackName: string;
  artistName: string;
  instrumental: boolean;
  syncedLines: LyricLine[];
  plainLyrics: string | null;
  /** Where they came from. LRCLIB when left out. */
  source?: "file" | "tags" | "own";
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
const LRC_WORD_TIME = /<\d{1,3}:\d{2}(?:[.:]\d{1,3})?>/g;

export function parseSyncedLrc(lrc: string): LyricLine[] {
  const offsetMs = Number(lrc.match(LRC_OFFSET)?.[1] ?? 0);
  const lines: LyricLine[] = [];
  for (const rawLine of lrc.split(/\r?\n/)) {
    // A line that repeats, like a chorus, can start with several times
    const times: number[] = [];
    let rest = rawLine;
    for (let match = rest.match(LRC_TIME); match; match = rest.match(LRC_TIME)) {
      const fraction = Number((match[3] ?? "0").padEnd(3, "0"));
      times.push(Math.max(0, Number(match[1]) * 60_000 + Number(match[2]) * 1000 + fraction - offsetMs));
      rest = rest.slice(match[0].length);
    }
    const text = rest.replace(LRC_WORD_TIME, "").replace(/\s+/g, " ").trim() || "♪";
    for (const timeMs of times) lines.push({ timeMs, text });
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

/** Null means there are no lyrics, which gets saved. Throws when LRCLIB couldn't say. */
export async function fetchLyrics(params: {
  trackName: string;
  artistName: string;
  albumName?: string;
  durationMs?: number;
}): Promise<LyricsResult | null> {
  if (isDemoMode()) {
    const demo =
      getDemoLyrics(params.trackName, params.artistName) ??
      getDemoLibraryLyrics(params.trackName, params.artistName);
    if (demo) return demo;
  }

  const query = new URLSearchParams({
    track_name: params.trackName,
    artist_name: params.artistName,
  });
  if (params.albumName) query.set("album_name", params.albumName);
  if (params.durationMs) query.set("duration", String(Math.round(params.durationMs / 1000)));

  const res = await fetch(`https://lrclib.net/api/get?${query.toString()}`, {
    headers: { "Lrclib-Client": "Glint" },
  });

  if (res.ok) {
    return toLyricsResult((await res.json()) as LrcLibResponse);
  }

  const searchParams = new URLSearchParams({
    track_name: params.trackName,
    artist_name: params.artistName,
  });
  const searchRes = await fetch(`https://lrclib.net/api/search?${searchParams.toString()}`, {
    headers: { "Lrclib-Client": "Glint" },
  });

  if (!searchRes.ok && !hasNoMatch(searchRes)) throw lrclibError(searchRes);
  const found: unknown = searchRes.ok ? await searchRes.json() : [];
  const candidates = Array.isArray(found) ? (found as LrcLibResponse[]) : [];

  const normArtist = params.artistName.toLowerCase().trim();
  const normTrack = params.trackName.toLowerCase().trim();
  const targetDurationSec = params.durationMs ? params.durationMs / 1000 : null;

  // Filter to candidates that actually match the artist (avoid wrong-song / wrong-language matches)
  const matching = candidates.filter((c) => {
    const cArtist = (c.artistName ?? "").toLowerCase();
    const artistMatch =
      !normArtist || cArtist.includes(normArtist) || normArtist.includes(cArtist);
    if (!artistMatch) return false;
    if (targetDurationSec && typeof c.duration === "number" && c.duration > 0) {
      if (Math.abs(c.duration - targetDurationSec) > 12) return false;
    }
    return true;
  });

  if (matching.length === 0) {
    // The exact lookup can know songs that the search misses
    if (!hasNoMatch(res)) throw lrclibError(res);
    return null;
  }

  const exactTitle = matching.filter(
    (c) => (c.trackName ?? "").toLowerCase().trim() === normTrack
  );
  const pool = exactTitle.length > 0 ? exactTitle : matching;
  const best = pool.find((c) => Boolean(c.syncedLyrics)) ?? pool[0];
  return toLyricsResult(best);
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
