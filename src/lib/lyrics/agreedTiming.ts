import { type LyricsVersion, parseSyncedLrc } from "@/lib/lyrics/lrclib";
import { compact } from "@/lib/songName";

/** Players round lengths differently. */
const SAME_LENGTH_MS = 3000;
/** People tap a little early or late, which nobody notices. */
const SAME_TIMING_MS = 400;
/** Fewer lines in common can be a coincidence. */
const ENOUGH_LINES = 4;

export interface AgreedTiming {
  /** The one to mark. */
  id: number;
  /** How much later than each of the others most uploads show their lines. Negative is earlier. Only those that differ. */
  laterMs: Map<number, number>;
}

/** The time of each line. A line that repeats counts each time. */
function linesOf(version: LyricsVersion): Map<string, number> {
  const lines = new Map<string, number>();
  const seen = new Map<string, number>();
  for (const { text, timeMs } of parseSyncedLrc(version.text)) {
    const words = compact(text);
    if (!words) continue;
    const time = (seen.get(words) ?? 0) + 1;
    seen.set(words, time);
    lines.set(`${words} ${time}`, timeMs);
  }
  return lines;
}

const middle = (values: number[]) => values.sort((a, b) => a - b)[values.length >> 1];

/** How much later `b` is for most of its lines, or null when they can't be compared. */
function laterBy(a: Map<string, number>, b: Map<string, number>): number | null {
  const apart = [...a].flatMap(([line, at]) => (b.has(line) ? [b.get(line)! - at] : []));
  return apart.length < ENOUGH_LINES || apart.length < Math.min(a.size, b.size) / 2 ? null : middle(apart);
}

/**
 * The timing that most uploads for this song agree on. Null when nearly all are the same anyway, or when there's no majority.
 * Takes the versions in the order they're shown, without copies. `usedId` is marked instead of another one that's just as good.
 */
export function agreedTiming(versions: readonly LyricsVersion[], songMs: number, usedId: number | null): AgreedTiming | null {
  const fitting = versions.filter((v) => v.synced && !v.instrumental && songMs > 0 && Math.abs(v.durationMs - songMs) <= SAME_LENGTH_MS);
  if (fitting.length < 3) return null;
  const lines = fitting.map(linesOf);
  const later = lines.map((from) => lines.map((to) => laterBy(from, to)));
  const agrees = (i: number) => fitting.map((_, k) => k).filter((k) => later[i][k] !== null && Math.abs(later[i][k]!) <= SAME_TIMING_MS);
  let group: number[] = [];
  for (let i = 0; i < fitting.length; i++) {
    const same = agrees(i);
    if (same.length > group.length) group = same;
  }
  if (group.length < 2 || group.length * 2 <= fitting.length) return null;

  const best = group.find((i) => fitting[i].id === usedId) ?? group[0];
  const laterMs = new Map<number, number>();
  fitting.forEach((v, i) => {
    const ms = later[i][best];
    if (!group.includes(i) && ms !== null) laterMs.set(v.id, ms);
  });
  return laterMs.size > 0 ? { id: fitting[best].id, laterMs } : null;
}
