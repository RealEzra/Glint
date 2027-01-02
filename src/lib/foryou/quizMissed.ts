import type { QuizMode } from "@/lib/foryou/quiz";
import { MODES } from "@/lib/foryou/quizBests";

/** A song that was guessed wrong, to ask it again later. */
export interface Missed {
  mode: QuizMode;
  /** From `askedKey`. */
  song: string;
  at: number;
}

/** By then, the answer isn't just remembered from last time. */
const WAIT_MS = 3 * 86_400_000;
const MOST = 80;

export function readMissed(saved: unknown): Missed[] {
  if (!Array.isArray(saved)) return [];
  return saved
    .filter((m): m is Missed => typeof m === "object" && m && MODES.includes(m.mode) && typeof m.song === "string" && m.song !== "" && Number.isFinite(m.at))
    .map(({ mode, song, at }) => ({ mode, song, at }))
    .slice(0, MOST);
}

const same = (a: Omit<Missed, "at">) => (b: Missed) => a.mode === b.mode && a.song === b.song;

/** A wrong answer is kept, the newest first. A right one takes it off the list. */
export function noteAnswer(missed: Missed[], mode: QuizMode, song: string, right: boolean, now: number): Missed[] {
  const others = missed.filter((m) => !same({ mode, song })(m));
  if (right) return others.length < missed.length ? others : missed;
  return [{ mode, song, at: now }, ...others].slice(0, MOST);
}

/** What can be asked again in a game. */
export const dueNow = (missed: Missed[], mode: QuizMode, now: number): ReadonlySet<string> =>
  new Set(missed.filter((m) => m.mode === mode && now - m.at >= WAIT_MS).map((m) => m.song));

/** Adds what a backup has. */
export function mergeMissed(ours: Missed[], theirs: Missed[]): Missed[] {
  const added = theirs.filter((m) => !ours.some(same(m)));
  return added.length > 0 ? [...ours, ...added].sort((a, b) => b.at - a.at).slice(0, MOST) : ours;
}
