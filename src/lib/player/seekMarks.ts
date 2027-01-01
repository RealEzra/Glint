import type { TrackBookmark } from "@/store/extrasStore";

/** Something on the seek bar. Bookmarks are a single point. */
export interface SeekMark {
  id: string;
  kind: "bookmark" | "moment" | "loop";
  fromMs: number;
  toMs: number;
  label: string;
}

interface Saved {
  durationMs: number;
  bookmarks: TrackBookmark[];
  /** Only the ones of this song. */
  moments: { id: string; startMs: number; lengthMs: number; note: string }[];
  loop: { from: number; to: number } | null;
}

/** What to show on a song's seek bar, from the back to the front. */
export function seekMarks({ durationMs, bookmarks, moments, loop }: Saved): SeekMark[] {
  if (durationMs <= 0) return [];
  const marks: SeekMark[] = [
    ...(loop ? [{ id: "loop", kind: "loop" as const, fromMs: loop.from, toMs: loop.to, label: "" }] : []),
    ...moments.map((m) => ({ id: m.id, kind: "moment" as const, fromMs: m.startMs, toMs: m.startMs + m.lengthMs, label: m.note || "Moment" })),
    ...bookmarks.map((b) => ({ id: b.id, kind: "bookmark" as const, fromMs: b.timeMs, toMs: b.timeMs, label: b.label })),
  ];
  // Another version of the song can be shorter
  return marks.filter((m) => m.fromMs < durationMs).map((m) => ({ ...m, toMs: Math.min(m.toMs, durationMs) }));
}

/** The bookmark or the start of a moment that someone means when they click here. */
export function markNear(marks: SeekMark[], ms: number, withinMs: number): SeekMark | null {
  let best: SeekMark | null = null;
  for (const mark of marks) {
    if (mark.kind === "loop") continue;
    const off = Math.abs(mark.fromMs - ms);
    if (off <= withinMs && (!best || off < Math.abs(best.fromMs - ms))) best = mark;
  }
  return best;
}

/** The name of what's here: a bookmark close by, or else the moment around it. */
export function labelAt(marks: SeekMark[], ms: number, withinMs: number): string | null {
  const near = markNear(marks, ms, withinMs) ?? marks.find((m) => m.kind === "moment" && m.fromMs <= ms && ms <= m.toMs);
  return near?.label ?? null;
}
