import { type ListeningRecord, playedMs } from "@/lib/history/types";
import { type Effects, MOODS } from "@/lib/local/effects";
import { weatherFor } from "@/lib/party/surprises";

/** More small surprises. As in surprises.ts, the time is passed in, so all of this can be tested. */

const MINUTE = 60_000;

/* ---- A hidden track ---- */

/** How long the player stays quiet after the last song, like the silence before the hidden track on an old CD. */
export const HIDDEN_AFTER_MS = 3 * MINUTE;
/** The end and the pause after it are noticed about a second late. */
const NEAR_END_MS = 3000;

interface Listening {
  song: string | null;
  isPlaying: boolean;
  positionMs: number;
  durationMs: number;
  /** How many songs come next. */
  upcoming: number;
  /** The sleep timer waits for the end of this song, so whoever set it wants silence. */
  sleeps: boolean;
}

/** Whether the last song in the queue just came to its end, instead of being paused. */
export function justEnded(before: Listening, now: Listening): boolean {
  return (
    before.isPlaying && !now.isPlaying && !before.sleeps && now.upcoming === 0 && now.song !== null && now.song === before.song &&
    before.durationMs > 0 && before.positionMs >= before.durationMs - NEAR_END_MS &&
    (now.positionMs < 1000 || now.positionMs >= now.durationMs - NEAR_END_MS)
  );
}

/* ---- 4′33″ ---- */

/** John Cage's piece, in which nobody plays. Everything in Glint holds still for it too. */
export function isSilence(title: string | undefined, artist = ""): boolean {
  if (!title) return false;
  const name = title.toLowerCase();
  return /^\W*4\s?['′’´]\s?33(?!\d)/.test(name) || (/\bcage\b/i.test(artist) && /\b4[:.]33\b|four minutes,? (and )?thirty[- ]three/.test(name));
}

/* ---- After the rain ---- */

const NOT_RAIN = new Date(2000, 5, 1);
export const isRainSong = (title: string | undefined) => weatherFor(NOT_RAIN, title) === "rain";

/** A rainbow comes out when the rain is over, and for songs about one. */
export const bringsRainbow = (before: string | undefined, title: string | undefined): boolean =>
  Boolean(title) && (/\brainbows?\b/i.test(title!) || (isRainSong(before) && !isRainSong(title)));

/* ---- Halloween ---- */

/** The evening of October 31, and the night after it. */
export const isHalloween = (now: Date) =>
  (now.getMonth() === 9 && now.getDate() === 31 && now.getHours() >= 18) || (now.getMonth() === 10 && now.getDate() === 1 && now.getHours() < 3);

/* ---- Glint's birthday ---- */

/** How many years ago today the first song played in Glint, or 0 on every other day. Imported plays are older than Glint. */
export function yearsToday(history: readonly ListeningRecord[], now: Date): number {
  let first = Infinity;
  for (const play of history) if (play.importId === undefined && play.playedAt < first) first = play.playedAt;
  return Number.isFinite(first) ? yearsSince(first, now) : 0;
}

/** How many years ago something happened on this day, or 0 on every other day. */
export function yearsSince(then: number, now: Date): number {
  const began = new Date(then);
  // February 29 becomes March 1 in years that don't have it
  const day = new Date(now.getFullYear(), began.getMonth(), began.getDate());
  return day.getMonth() === now.getMonth() && day.getDate() === now.getDate() ? Math.max(0, now.getFullYear() - began.getFullYear()) : 0;
}

export const birthdayText = (years: number) => `${years === 1 ? "A year" : `${years} years`} of music with Glint. Thank you.`;

/* ---- Wrong speed ---- */

/** A record made for 33⅓ turns, played at 45. */
export const AT_45 = 1.35;

export const spinsFast = (effects: Pick<Effects, "tempo">) => effects.tempo === AT_45;

/** What a push on the record's label changes. Back at 33 it's as a mood wants it, when one is on. */
export function otherSpeed(effects: Pick<Effects, "tempo">, mood: string | null): Pick<Effects, "tempo" | "pitchFollowsSpeed"> {
  if (!spinsFast(effects)) return { tempo: AT_45, pitchFollowsSpeed: true };
  const own: Partial<Effects> = MOODS.find((m) => m.id === mood)?.effects ?? {};
  return { tempo: own.tempo ?? 1, pitchFollowsSpeed: own.pitchFollowsSpeed ?? false };
}

/* ---- You made it to morning ---- */

/** A longer break than this is sleep, or something else than listening through the night. */
const BREAK_MS = 40 * MINUTE;

/** Whether someone has listened since before midnight and now it's getting light. The history is oldest first. */
export const madeItToMorning = (history: readonly ListeningRecord[], now: Date): boolean =>
  now.getHours() >= 5 && now.getHours() < 8 && sinceMidnight(history, now);

/** Whether someone listened all the time since before midnight. */
function sinceMidnight(history: readonly ListeningRecord[], now: Date): boolean {
  const midnight = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  let next = now.getTime();
  for (let i = history.length - 1; i >= 0; i--) {
    const play = history[i];
    // Plays from a file don't always know how long they were
    if (play.importId !== undefined || play.playedAt > next) continue;
    if (next - (play.playedAt + playedMs(play)) > BREAK_MS) return false;
    if (play.playedAt < midnight) return true;
    next = play.playedAt;
  }
  return false;
}

/* ---- Last call ---- */

/** Bars close about now, the night has been long, and after the next song there's nothing more. */
export const isLastCall = (history: readonly ListeningRecord[], upcoming: number, now: Date): boolean =>
  upcoming === 1 && now.getHours() >= 2 && now.getHours() < 4 && sinceMidnight(history, now);
