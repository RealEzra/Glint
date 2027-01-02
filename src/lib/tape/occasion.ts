import { yearsSince } from "@/lib/party/eggs";
import type { Mixtape } from "@/lib/tape/mixtape";

/** Labels are in any language, so a few that begin with "For". */
const FOR = /^\s*(for|für|fuer|voor|pour|per|para|til)\s+\S/i;
const MONTH = "(jan(uary)?|feb(ruary)?|mar(ch)?|apr(il)?|may|june?|july?|aug(ust)?|sept?(ember)?|oct(ober)?|nov(ember)?|dec(ember)?)";
const DATE = new RegExp(`(^|\\D)(\\d{1,2}[./-]\\d{1,2}([./-]\\d{2,4})?|(19|20)\\d\\d|['’]\\d\\d)(?!\\d)|\\b${MONTH}\\.?\\s\\d{1,2}\\b|\\b\\d{1,2}\\.?\\s${MONTH}\\b`, "i");

interface Season {
  name: string;
  words: RegExp;
  /** Its first day in the north, and the month in which the same season begins in the south. */
  month: number;
  day: number;
}
const SEASONS: readonly Season[] = [
  { name: "Spring", words: /\b(spring|frühling|frühjahr|printemps|primavera|lente)\b/i, month: 2, day: 20 },
  { name: "Summer", words: /\b(summer|sommer|été|verano|estate|zomer)\b/i, month: 5, day: 21 },
  // "Fall" alone is mostly something else
  { name: "Fall", words: /\b(autumn|herbst|automne|otoño|autunno|herfst|fall\s+(of\s+)?['’]?\d\d)/i, month: 8, day: 22 },
  { name: "Winter", words: /\b(winter|hiver|invierno|inverno)\b/i, month: 11, day: 21 },
];
/** Nobody has to be reminded of a tape from last week. */
const NEW_MS = 20 * 86_400_000;

/** Whether the season on the label began half a year apart from the north, going by when the tape was made. */
function isSouthern({ month }: Season, made: Date): boolean {
  const since = (made.getMonth() + 12 - month) % 12;
  return since >= 6 && since < 9;
}

/** What's special about a tape today: the day it was made, for one that's for someone or has a date on it, or the first day of its season. */
export function occasionOf({ label, createdAt, sides }: Pick<Mixtape, "label" | "createdAt" | "sides">, now: Date): string | null {
  if (createdAt <= 0 || now.getTime() - createdAt < NEW_MS) return null;
  const season = SEASONS.find((s) => s.words.test(label));
  if (season) {
    const month = (season.month + (isSouthern(season, new Date(createdAt)) ? 6 : 0)) % 12;
    return now.getMonth() === month && now.getDate() === season.day ? `${season.name} begins today` : null;
  }
  if (!FOR.test(label) && !DATE.test(label)) return null;
  const years = yearsSince(createdAt, now);
  if (years === 0) return null;
  // One from a file knows only the names of its songs
  const mine = sides.flat().some((song) => song.path);
  return `You ${mine ? "made" : "got"} this ${years === 1 ? "a year" : `${years} years`} ago`;
}
