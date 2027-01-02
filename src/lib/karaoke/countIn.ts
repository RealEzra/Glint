import type { TimelineItem } from "@/lib/lyrics/timeline";

const COUNTS = 3;
/** After a shorter break everyone still knows where they are. */
const BREAK_MS = 4000;

/** 3, 2 or 1 in the last seconds before the singing starts, at the beginning and after each long break. */
export function countIn(timeline: readonly TimelineItem[], atMs: number): number | null {
  const next = timeline.findIndex((item) => item.kind === "lyric" && item.timeMs > atMs);
  if (next < 0) return null;
  const left = timeline[next].timeMs - atMs;
  const before = timeline[next - 1];
  const waited = before ? before.kind === "interlude" && before.endMs - before.timeMs >= BREAK_MS : timeline[next].timeMs >= BREAK_MS;
  return waited && left <= COUNTS * 1000 ? Math.ceil(left / 1000) : null;
}
