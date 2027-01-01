import { dayOf } from "@/lib/history/statsRange";
import { type ListeningRecord, playedMs } from "@/lib/history/types";

/** A stretch of listening without a long break, in the order it was played. */
export interface Sitting {
  from: number;
  to: number;
  plays: ListeningRecord[];
}

/** The same break that Stats counts as the end of a session. */
const GAP_MS = 30 * 60_000;
const DAY_MS = 86_400_000;
/** Fewer songs are hardly an evening. */
export const MIN_EVENING_SONGS = 6;
/** What was played this week isn't a memory yet. */
const REST_DAYS = 7;
/** An evening can go on after midnight, and still belongs to the day before. */
const NIGHT_ENDS = 5;
const EVENING_BEGINS = 18;

/** Splits plays into sittings, oldest first. */
export function sittings(history: readonly ListeningRecord[]): Sitting[] {
  const sorted = history.filter((p) => Number.isFinite(p.playedAt) && p.name).sort((a, b) => a.playedAt - b.playedAt);
  const all: Sitting[] = [];
  for (const play of sorted) {
    const end = play.playedAt + playedMs(play);
    const last = all[all.length - 1];
    if (last && play.playedAt - last.to < GAP_MS) {
      last.plays.push(play);
      last.to = Math.max(last.to, end);
    } else all.push({ from: play.playedAt, to: end, plays: [play] });
  }
  return all;
}

/** The sitting with the most songs, or null when none has more than a few. */
export function longestSitting(history: readonly ListeningRecord[]): Sitting | null {
  const longest = sittings(history).reduce<Sitting | null>((best, s) => (s.plays.length > (best?.plays.length ?? 0) ? s : best), null);
  return longest && longest.plays.length >= MIN_EVENING_SONGS ? longest : null;
}

/** The day an evening belongs to. */
export const eveningDay = ({ from }: Sitting): number => dayOf(new Date(from - NIGHT_ENDS * 3_600_000));

const isEvening = ({ from, to, plays }: Sitting) => {
  if (plays.length < MIN_EVENING_SONGS) return false;
  const began = new Date(from).getHours();
  const ended = new Date(to).getHours();
  return began >= EVENING_BEGINS || began < NIGHT_ENDS || ended >= EVENING_BEGINS + 1 || ended < NIGHT_ENDS;
};

/** How many years ago today this was, or null on any other date. */
function yearsAgo(day: number, today: number): number | null {
  const [then, now] = [new Date(day * DAY_MS), new Date(today * DAY_MS)];
  const same = then.getUTCMonth() === now.getUTCMonth() && then.getUTCDate() === now.getUTCDate();
  return same && day < today ? now.getUTCFullYear() - then.getUTCFullYear() : null;
}

/**
 * Evenings worth hearing again: ones from this very date first, then the ones with the most different songs.
 * They take turns from week to week, so the same ones aren't there all year.
 */
export function bestEvenings(history: readonly ListeningRecord[], today: number, most = 3): Sitting[] {
  const old = sittings(history).filter((s) => isEvening(s) && eveningDay(s) <= today - REST_DAYS);
  const songs = (s: Sitting) => new Set(s.plays.map((p) => p.trackId)).size;
  const onThisDay = old.filter((s) => yearsAgo(eveningDay(s), today) !== null).sort((a, b) => b.from - a.from);
  const others = old.filter((s) => !onThisDay.includes(s)).sort((a, b) => songs(b) - songs(a) || b.from - a.from).slice(0, most * 4);
  const start = others.length > 0 ? (Math.floor(today / 7) * most) % others.length : 0;
  const turned = [...others.slice(start), ...others.slice(0, start)];
  return [...onThisDay, ...turned].slice(0, most);
}

/** "A year ago today", or the date. */
export function eveningTitle(sitting: Sitting, today: number): string {
  const day = eveningDay(sitting);
  const years = yearsAgo(day, today);
  if (years !== null) return years === 1 ? "A year ago today" : `${years} years ago today`;
  const date = new Date(day * DAY_MS);
  const sameYear = date.getUTCFullYear() === new Date(today * DAY_MS).getUTCFullYear();
  return date.toLocaleDateString(undefined, { weekday: "long", month: "long", day: "numeric", ...(!sameYear && { year: "numeric" }), timeZone: "UTC" });
}

/** The artists that came up most, for a line about the evening. */
export function eveningArtists({ plays }: Sitting, most = 3): string[] {
  const counts = new Map<string, number>();
  for (const { artist } of plays) if (artist) counts.set(artist, (counts.get(artist) ?? 0) + 1);
  return [...counts].sort((a, b) => b[1] - a[1]).slice(0, most).map(([artist]) => artist);
}
