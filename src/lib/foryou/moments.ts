import type { TrackRef } from "@/lib/local/playlists";

/** The favorite part of a song. It remembers the song like a playlist does, so it's found again after its file moves. */
export interface Moment extends TrackRef {
  id: string;
  startMs: number;
  lengthMs: number;
  note: string;
  createdAt: number;
}

export const MOMENT_MS = 15_000;
export const MIN_MOMENT_MS = 5_000;
export const MAX_MOMENT_MS = 60_000;
/** By the time someone presses the button, most of the good part is over. */
const BEFORE_MS = 10_000;

const clamp = (v: number, min: number, max: number) => Math.max(min, Math.min(max, v));

/** Keeps a part inside its song. A length of 0 means the song's length isn't known. */
export function fitMoment(startMs: number, lengthMs: number, durationMs: number): { startMs: number; lengthMs: number } {
  const longest = durationMs > 0 ? Math.max(1000, Math.min(MAX_MOMENT_MS, durationMs)) : MAX_MOMENT_MS;
  const length = Math.round(clamp(lengthMs, Math.min(MIN_MOMENT_MS, longest), longest));
  const last = durationMs > 0 ? Math.max(0, durationMs - length) : Infinity;
  return { startMs: Math.round(clamp(startMs, 0, last)), lengthMs: length };
}

/** The part around what's playing right now. */
export const momentAround = (positionMs: number, durationMs: number) => fitMoment(positionMs - BEFORE_MS, MOMENT_MS, durationMs);

const text = (v: unknown) => (typeof v === "string" ? v : "");
const whole = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? Math.max(0, Math.round(v)) : 0);

/** Reads saved moments and leaves out damaged ones. */
export function readMoments(saved: unknown): Moment[] {
  if (!Array.isArray(saved)) return [];
  const ids = new Set<string>();
  return saved.flatMap((m: Record<string, unknown> | null) => {
    if (typeof m !== "object" || !m || !text(m.id) || !text(m.path) || !text(m.title) || ids.has(text(m.id))) return [];
    ids.add(text(m.id));
    const durationMs = whole(m.durationMs);
    return [{
      id: text(m.id), path: text(m.path), title: text(m.title), artist: text(m.artist), album: text(m.album), durationMs,
      ...fitMoment(whole(m.startMs), whole(m.lengthMs) || MOMENT_MS, durationMs),
      note: text(m.note), createdAt: whole(m.createdAt),
    }];
  });
}

/** Adds moments from a backup. What's already here stays as it is. */
export function mergeMoments(current: Moment[], saved: Moment[]): Moment[] {
  const known = new Set(current.map((m) => m.id));
  const added = saved.filter((m) => !known.has(m.id));
  return added.length > 0 ? [...current, ...added].sort((a, b) => b.createdAt - a.createdAt) : current;
}
