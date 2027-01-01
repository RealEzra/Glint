import { SHORTEST_LOOP_MS } from "@/lib/effects/controls";
import type { LyricLine } from "@/lib/lyrics/lrclib";
import { buildTimeline, itemAt, seekTarget } from "@/lib/lyrics/timeline";
import { compact } from "@/lib/songName";

/** A pause this long between two lines starts a new verse. */
const PAUSE_MS = 9000;
/** Lyrics without any gaps are split into parts of this many lines. */
const PART = 4;
/** Longer than any verse, so its lyrics must be missing their gaps. */
const LONGEST_VERSE = 12;
/** The first word can come a little before its line. */
const LEAD_MS = 200;
/** The last word rings out a little after its line. */
const TAIL_MS = 800;
/** Before the next line, or its first word would be heard. */
const GAP_MS = 100;

const isSung = ({ text }: LyricLine) => Boolean(text) && text !== "♪";

/** Which of the sung lines start a verse, by the empty lines in the untimed lyrics. Null when those have other words. */
function startsInText(sung: LyricLine[], plain: string | null): Set<number> | null {
  if (!plain) return null;
  const starts = new Set<number>();
  let at = 0;
  let gap = false;
  for (const line of plain.split(/\r?\n/)) {
    // "[Chorus]" is a heading
    if (!line.trim() || /^\s*\[[^\]]*\]\s*$/.test(line)) {
      gap = true;
      continue;
    }
    if (at >= sung.length || compact(sung[at].text) !== compact(line)) return null;
    if (gap) starts.add(at);
    gap = false;
    at++;
  }
  return at === sung.length ? starts : null;
}

/** The first and last line of the verse at a moment of the lyrics, by their times. Before the first line, it's the first verse. */
export function verseAt(lines: LyricLine[], plain: string | null, atMs: number): { first: number; last: number } | null {
  const sung = lines.filter(isSung);
  if (sung.length === 0) return null;
  const inText = startsInText(sung, plain);
  const now = Math.max(0, itemAt(sung, atMs));
  const starts = (i: number) => {
    const before = sung[i - 1];
    if (!before || inText?.has(i) || sung[i].timeMs - before.timeMs >= PAUSE_MS) return true;
    return lines.some((line) => !isSung(line) && line.timeMs > before.timeMs && line.timeMs <= sung[i].timeMs);
  };
  let first = now;
  while (!starts(first)) first--;
  let last = now;
  while (last + 1 < sung.length && !starts(last + 1)) last++;
  if (last - first >= LONGEST_VERSE) {
    first += Math.floor((now - first) / PART) * PART;
    last = Math.min(last, first + PART - 1);
  }
  return { first: sung[first].timeMs, last: sung[last].timeMs };
}

/** The part of the song in which these lines are sung. They can be in either order. */
export function partOfLines(lines: LyricLine[], a: number, b: number, durationMs: number, offsetMs: number): { from: number; to: number } | null {
  const timeline = buildTimeline(lines, durationMs);
  const index = timeline.findIndex((item) => item.kind === "lyric" && item.timeMs === Math.max(a, b));
  if (index < 0) return null;
  const last = timeline[index];
  const next = timeline[index + 1];
  const end = next?.kind === "lyric" ? next.timeMs - GAP_MS : Math.min(last.endMs + TAIL_MS, (next?.endMs ?? Infinity) - GAP_MS);
  const from = Math.max(0, seekTarget(Math.min(a, b), offsetMs) - LEAD_MS);
  // At the very end, the next song would start first
  const to = Math.min(seekTarget(end, offsetMs), durationMs > 0 ? durationMs - 500 : Infinity);
  return to > from + SHORTEST_LOOP_MS ? { from, to } : null;
}
