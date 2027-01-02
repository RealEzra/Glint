import { canAsk } from "@/lib/foryou/quiz";
import { normalizeText } from "@/lib/local/libraryIndex";
import type { LocalTrack } from "@/lib/local/types";

/** How much is heard, in seconds, after each try. */
export const DAILY_STEPS = [1, 2, 4, 7, 11, 16];
const DAY_MS = 86_400_000;
/** Songs from the last weeks don't come again. */
const REMEMBERED = 30;
/** With this many plays, a song should be possible to know. */
const KNOWN_PLAYS = 3;
const ENOUGH_KNOWN = 20;

/** What someone did with one try: passed, was wrong, or got it. */
export type DailyTry = { kind: "skip" } | { kind: "wrong"; label: string } | { kind: "right" };

export interface Daily {
  /** As a day number. */
  day: number;
  /** The song stays the same all day, also when the library changes. */
  path: string;
  tries: DailyTry[];
}

export interface DailyRecord {
  today: Daily | null;
  streak: number;
  best: number;
  /** The last day it was solved. */
  wonDay: number;
  /** Names of songs from the last weeks. */
  past: string[];
}

export const NO_RECORD: DailyRecord = { today: null, streak: 0, best: 0, wonDay: 0, past: [] };

const nameOf = (t: Pick<LocalTrack, "title" | "artist">) => normalizeText(`${t.title}|${t.artist}`);

/** A number that's the same for the same text, and looks random. */
function hash(text: string): number {
  let h = 2166136261;
  for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 16777619);
  h = Math.imul(h ^ (h >>> 15), 2246822507);
  return (h ^ (h >>> 13)) >>> 0;
}

/** The song of a day: one that's known, if there are enough of those. The order of the library makes no difference. */
export function pickDaily(tracks: readonly LocalTrack[], plays: (t: LocalTrack) => number, day: number, past: readonly string[]): LocalTrack | null {
  const recent = new Set(past);
  const usable = tracks.filter((t) => canAsk(t, "sound"));
  const fresh = usable.filter((t) => !recent.has(nameOf(t)));
  const known = fresh.filter((t) => plays(t) >= KNOWN_PLAYS);
  const pool = known.length >= ENOUGH_KNOWN ? known : fresh.length > 0 ? fresh : usable;
  let best: LocalTrack | null = null;
  let bestRank = Infinity;
  for (const track of pool) {
    const rank = hash(`${day}|${nameOf(track)}`);
    if (rank < bestRank) [best, bestRank] = [track, rank];
  }
  return best;
}

export const isSolved = ({ tries }: Daily) => tries.some((t) => t.kind === "right");
export const isDone = (daily: Daily) => isSolved(daily) || daily.tries.length >= DAILY_STEPS.length;

/** Begins a new day with its song. */
export function startDaily(record: DailyRecord, day: number, track: LocalTrack): DailyRecord {
  if (record.today?.day === day) return record;
  return { ...record, today: { day, path: track.path, tries: [] }, past: [...record.past, nameOf(track)].slice(-REMEMBERED) };
}

/** Adds a try. Solving it counts for the streak, and running out of tries ends it. */
export function addTry(record: DailyRecord, next: DailyTry): DailyRecord {
  const { today } = record;
  if (!today || isDone(today)) return record;
  const after = { ...today, tries: [...today.tries, next] };
  if (!isDone(after)) return { ...record, today: after };
  if (!isSolved(after)) return { ...record, today: after, streak: 0 };
  const streak = (record.wonDay === today.day - 1 ? record.streak : 0) + 1;
  return { ...record, today: after, streak, best: Math.max(record.best, streak), wonDay: today.day };
}

/** The streak as it stands today. A day that was missed ends it. */
export const currentStreak = ({ streak, wonDay }: DailyRecord, today: number) => (wonDay >= today - 1 ? streak : 0);

const lostOn = ({ today }: DailyRecord) => (today && isDone(today) && !isSolved(today) ? today.day : 0);

/** Puts two records together, such as the one here and the one from a backup. Streaks that meet become one. */
export function mergeDaily(ours: DailyRecord, theirs: DailyRecord): DailyRecord {
  const [older, newer] = ours.wonDay < theirs.wonDay ? [ours, theirs] : [theirs, ours];
  const start = (r: DailyRecord) => r.wonDay - r.streak + 1;
  const meet = older.streak > 0 && newer.streak > 0 && older.wonDay >= start(newer) - 1;
  const streak = Math.max(lostOn(ours), lostOn(theirs)) > newer.wonDay ? 0 : meet ? newer.wonDay - Math.min(start(older), start(newer)) + 1 : newer.streak;
  const today = (ours.today?.day ?? 0) >= (theirs.today?.day ?? 0) ? ours.today : theirs.today;
  const past = [...theirs.past.filter((p) => !ours.past.includes(p)), ...ours.past].slice(-REMEMBERED);
  return { today, streak, best: Math.max(ours.best, theirs.best, streak), wonDay: newer.wonDay, past };
}

/** The result without the song, to send to friends. */
export function dailyText({ day, tries }: Daily, streak: number): string {
  const boxes = DAILY_STEPS.map((_, i) => ({ skip: "⬛", wrong: "🟥", right: "🟩", none: "⬜" })[tries[i]?.kind ?? "none"]).join("");
  const date = new Date(day * DAY_MS).toLocaleDateString(undefined, { month: "long", day: "numeric", timeZone: "UTC" });
  const solved = tries.findIndex((t) => t.kind === "right");
  const heard = solved < 0 ? "Not this time" : `Got it after ${DAILY_STEPS[solved]} ${DAILY_STEPS[solved] === 1 ? "second" : "seconds"}`;
  return [`Glint song of the day, ${date}`, `🎵 ${boxes}`, heard, ...(streak > 1 ? [`🔥 ${streak} days in a row`] : [])].join("\n");
}

const whole = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? Math.max(0, Math.floor(v)) : 0);

/** Reads what was saved, and starts over with anything that's damaged. */
export function readDaily(saved: unknown): DailyRecord {
  if (typeof saved !== "object" || !saved) return NO_RECORD;
  const from = saved as Record<string, unknown>;
  const now = from.today as Record<string, unknown> | null | undefined;
  const tries = Array.isArray(now?.tries) ? now.tries.flatMap((t: Record<string, unknown> | null): DailyTry[] =>
    t?.kind === "skip" || t?.kind === "right" ? [{ kind: t.kind }] : t?.kind === "wrong" ? [{ kind: "wrong", label: String(t.label ?? "") }] : []) : [];
  return {
    today: now && typeof now.path === "string" && whole(now.day) > 0 ? { day: whole(now.day), path: now.path, tries: tries.slice(0, DAILY_STEPS.length) } : null,
    streak: whole(from.streak),
    best: whole(from.best),
    wonDay: whole(from.wonDay),
    past: Array.isArray(from.past) ? from.past.filter((p): p is string => typeof p === "string").slice(-REMEMBERED) : [],
  };
}
