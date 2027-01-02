import { type Answer, CHOICES } from "@/lib/foryou/quiz";
import { shuffled } from "@/lib/foryou/random";
import type { LocalTrack } from "@/lib/local/types";

/** Songs from the first weeks of a history were mostly heard before it. */
const START_MS = 45 * 86_400_000;
/** With fewer months to choose from, there would be too few different answers. */
const MIN_MONTHS = 6;

const monthOf = (at: number) => {
  const date = new Date(at);
  return date.getFullYear() * 12 + date.getMonth();
};
const startOf = (month: number) => new Date(Math.floor(month / 12), month % 12, 1);

/** Whether the first play of a song says when it was first heard. `since` is the oldest play of all. */
export const knowsFirst = (firstAt: number | undefined, since: number, now: number): firstAt is number =>
  firstAt !== undefined && firstAt >= since + START_MS && monthOf(now) - monthOf(since) >= MIN_MONTHS;

/** Four months in order, with the right one among them. They're further apart in a longer history, or it would be luck. */
export function pickMonths(track: LocalTrack, firstAt: number, since: number, now: number, random: () => number): { right: string; choices: Answer[] } | null {
  const right = monthOf(firstAt);
  const from = monthOf(since);
  const to = monthOf(now);
  const apart = Math.max(1, Math.floor((to - from) / 10));
  const picked = [right];
  for (const month of shuffled(Array.from({ length: to - from + 1 }, (_, i) => from + i), random)) {
    if (picked.length < CHOICES && picked.every((p) => Math.abs(p - month) >= apart)) picked.push(month);
  }
  if (picked.length < CHOICES) return null;
  const choices = picked.sort((a, b) => a - b).map((month): Answer => ({
    key: String(month),
    label: startOf(month).toLocaleDateString(undefined, { month: "long", year: "numeric" }),
    detail: "",
    track,
    fact: month === right ? new Date(firstAt).toLocaleDateString(undefined, { day: "numeric", month: "long", year: "numeric" }) : undefined,
  }));
  return { right: String(right), choices };
}
