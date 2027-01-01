/** What the alarm plays: the queue from last time, the favorites, or a playlist by its id. */
export type AlarmMusic = "last" | "favorites" | (string & {});

export interface Alarm {
  on: boolean;
  /** Minutes since midnight. */
  at: number;
  /** 0 is Sunday. Empty for only once. */
  days: number[];
  music: AlarmMusic;
  shuffle: boolean;
  /** The loudest it gets, from 0 to 100. */
  volume: number;
  /** The lights get brighter along with the music. */
  lights: boolean;
  /** When it rings next. Kept, so Glint notices later that it couldn't. */
  nextAt: number | null;
}

/** From nearly silent to the chosen volume. */
export const RISE_MS = 10 * 60_000;
export const SNOOZE_MS = 9 * 60_000;
/** After a snooze it doesn't start all over. */
export const SNOOZED_RISE_MS = 2 * 60_000;
/** To hear what it's like. */
export const TRY_RISE_MS = 20_000;
export const MIN_VOLUME = 5;

export const USUAL_ALARM: Alarm = { on: false, at: 7 * 60, days: [], music: "last", shuffle: false, volume: 50, lights: true, nextAt: null };

const within = (value: unknown, min: number, max: number, usual: number) => (typeof value === "number" && value >= min && value <= max ? Math.round(value) : usual);

/** Checks what was saved. Anything that can't be right becomes the usual value. */
export function readAlarm(saved: unknown): Alarm {
  const from = (typeof saved === "object" && saved ? saved : {}) as Partial<Record<keyof Alarm, unknown>>;
  const days = Array.isArray(from.days) ? [0, 1, 2, 3, 4, 5, 6].filter((d) => (from.days as unknown[]).includes(d)) : [];
  const nextAt = typeof from.nextAt === "number" && Number.isFinite(from.nextAt) ? from.nextAt : null;
  return {
    on: from.on === true && nextAt !== null,
    at: within(from.at, 0, 24 * 60 - 1, USUAL_ALARM.at),
    days,
    music: typeof from.music === "string" && from.music ? from.music : "last",
    shuffle: from.shuffle === true,
    volume: within(from.volume, MIN_VOLUME, 100, USUAL_ALARM.volume),
    lights: from.lights !== false,
    nextAt,
  };
}

/** The next time it rings after `now`, by the clock on the wall, also when that is changed for summer. */
export function nextRing({ at, days }: Pick<Alarm, "at" | "days">, now: number): number {
  const today = new Date(now);
  for (let ahead = 0; ahead <= 7; ahead++) {
    const day = new Date(today.getFullYear(), today.getMonth(), today.getDate() + ahead, Math.floor(at / 60), at % 60);
    if (day.getTime() > now && (days.length === 0 || days.includes(day.getDay()))) return day.getTime();
  }
  return now + 7 * 86_400_000;
}

/** How loud it is, from 0 to 1. Ears hear an even rise when it starts slowly. */
export function riseLevel(passedMs: number, riseMs: number): number {
  const part = Math.min(1, Math.max(0, passedMs / riseMs));
  return Math.max(0.01, part * part);
}

export const clockText = (when: number | Date) => new Date(when).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });

export const DAY_NAMES = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];

/** "tomorrow at 7:00 AM" */
export function whenText(when: number, now: number): string {
  const midnight = (t: number) => new Date(t).setHours(0, 0, 0, 0);
  const ahead = Math.round((midnight(when) - midnight(now)) / 86_400_000);
  const day = ahead === 0 ? "today" : ahead === 1 ? "tomorrow" : `on ${DAY_NAMES[new Date(when).getDay()]}`;
  return `${day} at ${clockText(when)}`;
}

/** "every day", "on weekdays" or the days themselves. */
export function daysText(days: number[]): string {
  if (days.length === 0) return "once";
  if (days.length === 7) return "every day";
  const is = (...some: number[]) => days.length === some.length && some.every((d) => days.includes(d));
  if (is(1, 2, 3, 4, 5)) return "on weekdays";
  if (is(0, 6)) return "on weekends";
  // The week starts on Monday here, like in most calendars that people plan with
  const names = [1, 2, 3, 4, 5, 6, 0].filter((d) => days.includes(d)).map((d) => `${DAY_NAMES[d]}s`);
  return `on ${names.length > 1 ? `${names.slice(0, -1).join(", ")} and ${names[names.length - 1]}` : names[0]}`;
}
