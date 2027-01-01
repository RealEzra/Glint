import type { LyricLine } from "@/lib/lyrics/lrclib";
import { readLocalLyrics } from "@/lib/lyrics/localLyrics";

/** Times of the first lines, in order. The next line to tap is the one after them. */
export type TapTimes = readonly number[];

/** LRC files count in hundredths of a second. */
const STEP_MS = 10;
/** Stepping back plays this much before the line. */
const LEAD_MS = 3000;
/** The player reports its position now and then, and may stop doing so. */
const MAX_AGE_MS = 2000;

export interface PlayingPosition {
  progressMs: number;
  progressUpdatedAt: number;
  isPlaying: boolean;
  speed: number;
}

/** Where the lyrics are right now: the song's position with the timing for all songs added, like the lyrics views do. */
export function lyricsPosition({ progressMs, progressUpdatedAt, isPlaying, speed }: PlayingPosition, offsetMs: number, now: number): number {
  const age = isPlaying ? Math.max(0, Math.min(MAX_AGE_MS, now - progressUpdatedAt)) : 0;
  return progressMs + age * speed + offsetMs;
}

/** The lines to tap, without empty ones and times. */
export function linesToTap(text: string): string[] {
  const read = readLocalLyrics({ file: text, tags: null });
  const lines = read && read.syncedLines.length > 0 ? read.syncedLines.map((l) => l.text) : (read?.plainLyrics ?? "").split("\n");
  return lines.map((l) => l.trim()).filter((l) => l && l !== "♪");
}

/** Times the next line. Unchanged when every line has a time, or when the song is before the last tap. */
export function tapLine(times: TapTimes, lineCount: number, atMs: number): TapTimes {
  // A file where every line is at 0 counts as not synced
  const time = Math.max(STEP_MS, Math.round(atMs / STEP_MS) * STEP_MS);
  if (times.length >= lineCount || time <= (times[times.length - 1] ?? 0)) return times;
  return [...times, time];
}

/** Forgets the last line's time, and says where to play from to tap it again. */
export function stepBack(times: TapTimes, offsetMs: number): { times: TapTimes; seekMs: number } {
  const last = times[times.length - 1] ?? 0;
  return { times: times.slice(0, -1), seekMs: Math.max(0, last - LEAD_MS - offsetMs) };
}

/** The line being sung, or -1 before the first. */
export function lineAt(times: TapTimes, atMs: number): number {
  let index = -1;
  while (index + 1 < times.length && times[index + 1] <= atMs) index++;
  return index;
}

export const toSyncedLines = (lines: string[], times: TapTimes): LyricLine[] => times.map((timeMs, i) => ({ timeMs, text: lines[i] }));
