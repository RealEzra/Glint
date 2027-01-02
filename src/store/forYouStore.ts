import { create } from "zustand";
import type { QuizMode } from "@/lib/foryou/quiz";
import { type QuizBest, type QuizBests, readQuizBests } from "@/lib/foryou/quizBests";

const KEY = "glint_foryou_v1";

interface Saved {
  best: QuizBests;
  /** The Monday of the last recap that was closed on Home. */
  closedRecap: number;
  /** Smart DJ asked about transitions once. */
  askedTransitions: boolean;
}

function load(): Saved {
  let saved: Record<string, unknown> = {};
  try {
    const read: unknown = JSON.parse(localStorage.getItem(KEY) ?? "{}");
    if (typeof read === "object" && read) saved = read as Record<string, unknown>;
  } catch {
    // Starts fresh
  }
  return {
    best: readQuizBests(saved.best),
    closedRecap: typeof saved.closedRecap === "number" ? saved.closedRecap : 0,
    askedTransitions: saved.askedTransitions === true,
  };
}

interface ForYouStore extends Saved {
  /** Keeps a game's result if it's the best one. Returns whether it was. */
  finishQuiz: (mode: QuizMode, result: QuizBest) => boolean;
  closeRecap: (monday: number) => void;
  setAskedTransitions: () => void;
}

/** Small things the For you page remembers. */
export const useForYouStore = create<ForYouStore>((set, get) => {
  const save = (change: Partial<Saved>) => {
    set(change);
    const { best, closedRecap, askedTransitions } = get();
    try {
      localStorage.setItem(KEY, JSON.stringify({ best, closedRecap, askedTransitions }));
    } catch {
      // It lasts until Glint is closed
    }
  };
  return {
    ...load(),
    finishQuiz: (mode, result) => {
      const { best } = get();
      if (result.points <= (best[mode]?.points ?? 0)) return false;
      save({ best: { ...best, [mode]: result } });
      return true;
    },
    closeRecap: (closedRecap) => save({ closedRecap }),
    setAskedTransitions: () => save({ askedTransitions: true }),
  };
});

/** Looks again at what's saved, after a backup came back. */
export const reloadForYou = () => useForYouStore.setState(load());
