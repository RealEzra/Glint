import type { QuizMode } from "@/lib/foryou/quiz";

export interface QuizBest {
  points: number;
  right: number;
  rounds: number;
}

export type QuizBests = Partial<Record<QuizMode, QuizBest>>;

export const MODES = ["sound", "lyrics", "cover", "finish", "first", "plays", "since"] satisfies readonly QuizMode[] as readonly QuizMode[];

/** The best games that were saved. Anything that isn't a result is left out. */
export function readQuizBests(saved: unknown): QuizBests {
  const games = (typeof saved === "object" && saved ? saved : {}) as Record<string, Partial<QuizBest> | null>;
  const best: QuizBests = {};
  for (const mode of MODES) {
    const { points, right, rounds } = games[mode] ?? {};
    if ([points, right, rounds].every((n) => typeof n === "number" && Number.isFinite(n))) best[mode] = { points, right, rounds } as QuizBest;
  }
  return best;
}

/** The better game of each kind. */
export function mergeQuizBests(ours: QuizBests, theirs: QuizBests): QuizBests {
  const best = { ...ours };
  for (const mode of MODES) {
    const game = theirs[mode];
    if (game && game.points > (best[mode]?.points ?? 0)) best[mode] = game;
  }
  return best;
}
