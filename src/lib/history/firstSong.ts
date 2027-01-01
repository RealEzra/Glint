import type { ListeningRecord } from "@/lib/history/types";

/** Somebody who listened this shortly before and after New Year didn't start with Glint in between. */
const NEAR_DAYS = 7;

/**
 * The first song that began in a year, in the person's own time zone. Null when the history may not go back that far:
 * whoever kept that play, Glint itself or one import, must also have a play from the last week of the year before, and
 * the song must be from the first week. So nobody hears that their year began in June, when they only got Glint then.
 * Plays that were removed, or are from apps that don't count, aren't in the history, and the next song is the first one.
 */
export function firstSongOf(history: readonly ListeningRecord[], year: number): ListeningRecord | null {
  const start = new Date(year, 0, 1).getTime();
  const until = new Date(year, 0, 1 + NEAR_DAYS).getTime();
  const since = new Date(year, 0, 1 - NEAR_DAYS).getTime();
  let first: ListeningRecord | null = null;
  for (const play of history) if (play.playedAt >= start && play.playedAt < until && !(first && first.playedAt <= play.playedAt)) first = play;
  if (!first) return null;
  const keeper = first.importId;
  return history.some((p) => p.importId === keeper && p.playedAt >= since && p.playedAt < start) ? first : null;
}

export const firstSongWords = (year: number, { name, artist }: ListeningRecord) => `Your first song of ${year} was “${name}”${artist?.trim() ? ` by ${artist}` : ""}.`;
