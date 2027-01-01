import { type Area, type Entry, type Level, LEVELS } from "@/lib/dev/record";

export interface LogFilter {
  /** This one and everything worse. */
  level: Level;
  /** Areas that are hidden. */
  hidden: readonly Area[];
  /** Every word has to be somewhere in the entry. */
  text: string;
}

export function filterEntries(entries: readonly Entry[], { level, hidden, text }: LogFilter): readonly Entry[] {
  const least = LEVELS.indexOf(level);
  const words = text.toLowerCase().split(/\s+/).filter(Boolean);
  if (least === 0 && hidden.length === 0 && words.length === 0) return entries;
  return entries.filter((e) => {
    if (LEVELS.indexOf(e.level) < least || hidden.includes(e.area)) return false;
    if (words.length === 0) return true;
    const all = `${e.text} ${e.area} ${e.from ?? ""} ${e.details === undefined ? "" : JSON.stringify(e.details)}`.toLowerCase();
    return words.every((w) => all.includes(w));
  });
}

const two = (n: number, digits = 2) => String(n).padStart(digits, "0");
export function timeOf(at: number): string {
  const d = new Date(at);
  return `${two(d.getHours())}:${two(d.getMinutes())}:${two(d.getSeconds())}.${two(d.getMilliseconds(), 3)}`;
}

export const readableMs = (ms: number) => (ms < 1000 ? `${Math.round(ms)} ms` : `${(ms / 1000).toFixed(2)} s`);

/** One entry as text, with its details below when asked. */
export function entryText(e: Entry, details = true): string {
  const line = [
    timeOf(e.at), e.level.toUpperCase().padEnd(5), `[${e.from ? `${e.from} ` : ""}${e.area}]`, e.text,
    e.ms !== undefined && `(${readableMs(e.ms)})`, e.running && "(still running)", e.times > 1 && `(${e.times} times)`,
  ].filter(Boolean).join(" ");
  const empty = e.details === undefined || (typeof e.details === "object" && e.details !== null && Object.keys(e.details).length === 0);
  return details && !empty ? `${line}\n    ${JSON.stringify(e.details)}` : line;
}

export const logText = (entries: readonly Entry[]) => entries.map((e) => entryText(e)).join("\n");
