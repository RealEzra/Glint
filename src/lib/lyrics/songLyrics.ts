import { shiftLines, type TimedWord } from "@/lib/lyrics/computerLyrics";
import { readLocalLyrics } from "@/lib/lyrics/localLyrics";
import type { LyricLine, LyricsResult, LyricsVersion } from "@/lib/lyrics/lrclib";
import { compact, mainArtist, plainTitle } from "@/lib/songName";

/** Lyrics someone picked for a song. `none` hides them. */
export type ChosenLyrics =
  | { source: "lrclib"; id: number; text: string; instrumental: boolean }
  | { source: "own"; text: string }
  | { source: "none" };

/** What someone changed about one song's lyrics. */
export interface SongLyrics {
  durationMs: number;
  /** Positive shows the words earlier, on top of the timing for all songs. */
  offsetMs: number;
  lyrics: ChosenLyrics | null;
}

/** Songs by title and artist. A radio edit and the album version share a name, so each has its own entry. */
export type SongLyricsMap = Record<string, SongLyrics[]>;

export interface SongName {
  title: string;
  artist: string;
  durationMs: number;
}

/** Players round lengths differently. */
const SAME_LENGTH_MS = 3000;
export const MAX_SONG_OFFSET_MS = 60_000;

const keyOf = ({ title, artist }: SongName) => `${compact(title)}|${compact(mainArtist(artist))}`;

/** The name that 0.9.0 and older used, which left out the vowel signs of Hindi, Thai and Japanese. */
const oldKey = (key: string) => key.replace(/\p{M}/gu, "");

const sameLength = (a: number, b: number) => !a || !b || Math.abs(a - b) <= SAME_LENGTH_MS;

export function findSong(all: SongLyricsMap, song: SongName | null | undefined): SongLyrics | null {
  if (!song?.title) return null;
  const key = keyOf(song);
  const fits = (e: SongLyrics) => sameLength(e.durationMs, song.durationMs);
  return findList(all, key).find(fits) ?? findList(all, oldKey(key)).find(fits) ?? null;
}

/** Changes one song. An entry that no longer changes anything is removed. */
export function changeSong(all: SongLyricsMap, song: SongName, patch: Partial<Pick<SongLyrics, "offsetMs" | "lyrics">>): SongLyricsMap {
  const key = keyOf(song);
  const before = findSong(all, song);
  const next: SongLyrics = { durationMs: Math.round(song.durationMs), offsetMs: 0, lyrics: null, ...before, ...patch };
  next.offsetMs = Math.max(-MAX_SONG_OFFSET_MS, Math.min(MAX_SONG_OFFSET_MS, next.offsetMs));
  const changed = { ...all };
  const put = (name: string, entries: SongLyrics[]) => {
    if (entries.length > 0) changed[name] = entries;
    else delete changed[name];
  };
  // It moves over from its old name
  if (oldKey(key) !== key) put(oldKey(key), findList(all, oldKey(key)).filter((e) => e !== before));
  const others = findList(all, key).filter((e) => e !== before);
  put(key, next.offsetMs !== 0 || next.lyrics ? [...others, next] : others);
  return changed;
}

const findList = (all: SongLyricsMap, key: string) => (Object.hasOwnProperty.call(all, key) ? all[key] : []);

/** Adds songs from a backup. What's already set here stays. */
export function mergeSongLyrics(current: SongLyricsMap, saved: SongLyricsMap): SongLyricsMap {
  const merged = { ...current };
  for (const [name, entries] of Object.entries(saved)) {
    if (!Array.isArray(entries)) continue;
    // Names used to keep this kind of apostrophe
    const key = name.replace(/ʼ/g, "");
    const ours = findList(merged, key);
    const added = entries.filter((e) => !ours.some((o) => sameLength(o.durationMs, e.durationMs)));
    if (added.length > 0) merged[key] = [...ours, ...added];
  }
  return merged;
}

/** Null when they're hidden, or when the text has no words. */
export function readChosen(chosen: ChosenLyrics): LyricsResult | null {
  if (chosen.source === "none") return null;
  const id = chosen.source === "lrclib" ? chosen.id : 0;
  const base = { id, trackName: "", artistName: "", source: chosen.source === "own" ? ("own" as const) : undefined };
  if (chosen.source === "lrclib" && chosen.instrumental) return { ...base, instrumental: true, syncedLines: [], plainLyrics: null };
  const read = readLocalLyrics({ file: chosen.text, tags: null });
  return read && { ...read, ...base };
}

export function shiftLyrics(lyrics: LyricsResult | null, offsetMs: number): LyricsResult | null {
  if (!lyrics || offsetMs === 0 || lyrics.syncedLines.length === 0) return lyrics;
  return { ...lyrics, syncedLines: shiftLines(lyrics.syncedLines, offsetMs) };
}

/** Lyrics as text that can be edited, with times in front of synced lines, and of words that have their own. */
export function toLrc({ syncedLines, plainLyrics }: LyricsResult): string {
  if (syncedLines.length === 0) return plainLyrics ?? "";
  const clock = (timeMs: number) => {
    const hundredths = Math.round(timeMs / 10);
    const two = (n: number) => String(n).padStart(2, "0");
    return `${two(Math.floor(hundredths / 6000))}:${two(Math.floor(hundredths / 100) % 60)}.${two(hundredths % 100)}`;
  };
  // The end goes before the space, since a time in front of words starts them
  const word = ({ timeMs, text, endMs }: TimedWord) =>
    `<${clock(timeMs)}>${endMs === undefined ? text : `${text.trimEnd()}<${clock(endMs)}>${text.slice(text.trimEnd().length)}`}`;
  const line = ({ timeMs, text, words }: LyricLine) => `[${clock(timeMs)}]${text === "♪" ? "" : words ? words.map(word).join("") : text}`;
  return syncedLines.map(line).join("\n");
}

/** What to search for first. */
export const searchWords = ({ title, artist }: SongName) => ({ title: plainTitle(title), artist: mainArtist(artist) });

/** The right length first, then synced ones. LRCLIB often has the same lyrics under many albums, which are shown once. */
export function rankVersions(found: LyricsVersion[], durationMs: number): LyricsVersion[] {
  const off = (v: LyricsVersion) => (durationMs > 0 && v.durationMs > 0 ? Math.abs(v.durationMs - durationMs) : 0);
  const sorted = [...found].sort(
    (a, b) => Number(off(a) > SAME_LENGTH_MS) - Number(off(b) > SAME_LENGTH_MS) || Number(b.synced) - Number(a.synced) || off(a) - off(b)
  );
  const seen = new Set<string>();
  return sorted.filter((v) => {
    const same = v.instrumental ? "instrumental" : v.text.trim();
    if (!same || seen.has(same)) return false;
    seen.add(same);
    return true;
  });
}
