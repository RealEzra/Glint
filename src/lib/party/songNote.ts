import type { ListeningRecord } from "@/lib/history/types";
import { playsOf, type SongName } from "@/lib/party/surprises";

const YEAR_MS = 365 * 24 * 60 * 60_000;
const DAYS = ["sunday", "monday", "tuesday", "wednesday", "thursday", "friday", "saturday"];
// "March" and "may" mean other things too
const MONTHS = ["january", "february", null, "april", null, "june", "july", "august", "september", "october", "november", "december"];
const ROWS = [5, 10, 25];

/** Whether a song is named after today, this month or this hour. Only in English, where the names are clear. */
export function rightOnTime(title: string, now: Date): boolean {
  // Not what's added about the version, such as "(December 1963)"
  const name = title.toLowerCase().replace(/\(.*?\)|\[.*?\]|\s[-–—]\s.*$/g, " ");
  const says = (word: string | null) => word !== null && new RegExp(`(^|[^\\p{L}])${word}('?s)?($|[^\\p{L}])`, "u").test(name);
  if (says(DAYS[now.getDay()]) || says(MONTHS[now.getMonth()])) return true;
  const hour = now.getHours();
  if (hour === 0 && says("midnight")) return true;
  const clock = /(?:^|\s)(\d{1,2})(?::[0-5]\d)?\s?([ap])\.?m\b/.exec(name);
  return clock !== null && Number(clock[1]) <= 12 && (Number(clock[1]) % 12) + (clock[2] === "p" ? 12 : 0) === hour;
}

/** Something true about a song that starts now, or null for most songs. The history is oldest first, without this play. */
export function songNote(history: readonly ListeningRecord[], song: SongName, now: Date): string | null {
  const plays = history.filter(playsOf(song));
  if (plays.length > 0) {
    const first = new Date(plays[0].playedAt);
    const years = now.getFullYear() - first.getFullYear();
    if (years > 0 && first.getMonth() === now.getMonth() && first.getDate() === now.getDate()) {
      return `You first played this ${years === 1 ? "a year" : `${years} years`} ago today`;
    }
    const last = plays[plays.length - 1].playedAt;
    if (now.getTime() - last > YEAR_MS) return `Last played in ${new Date(last).toLocaleDateString(undefined, { month: "long", year: "numeric" })}`;
  }
  return rightOnTime(song.title, now) ? "Right on time" : null;
}

/** Asked after a play was added to the history, since a song on repeat never starts anew. */
export function rowNote(history: readonly ListeningRecord[], song: SongName): string | null {
  const isPlayOf = playsOf(song);
  let row = 0;
  while (row < history.length && isPlayOf(history[history.length - 1 - row])) row++;
  return ROWS.includes(row) ? `${row} times in a row. It's that good.` : null;
}
