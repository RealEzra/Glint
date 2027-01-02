import { create } from "zustand";
import type { QuizMode } from "@/lib/foryou/quiz";
import { type QuizBest, type QuizBests, readQuizBests } from "@/lib/foryou/quizBests";
import { type Missed, noteAnswer, readMissed } from "@/lib/foryou/quizMissed";

const KEY = "glint_foryou_v1";

interface Saved {
  best: QuizBests;
  /** Songs that were wrong, which are asked again after some days. */
  missed: Missed[];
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
    missed: readMissed(saved.missed),
    closedRecap: typeof saved.closedRecap === "number" ? saved.closedRecap : 0,
    askedTransitions: saved.askedTransitions === true,
  };
}

interface ForYouStore extends Saved {
  /** Keeps a game's result if it's the best one. Returns whether it was. */
  finishQuiz: (mode: QuizMode, result: QuizBest) => boolean;
  /** Remembers a wrong answer, or forgets it once it was right. */
  noteAnswer: (mode: QuizMode, song: string, right: boolean) => void;
  closeRecap: (monday: number) => void;
  setAskedTransitions: () => void;
}

/** Small things the For you page remembers. */
export const useForYouStore = create<ForYouStore>((set, get) => {
  const save = (change: Partial<Saved>) => {
    set(change);
    const { best, missed, closedRecap, askedTransitions } = get();
    try {
      localStorage.setItem(KEY, JSON.stringify({ best, missed, closedRecap, askedTransitions }));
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
    noteAnswer: (mode, song, right) => {
      const missed = noteAnswer(get().missed, mode, song, right, Date.now());
      if (missed !== get().missed) save({ missed });
    },
    closeRecap: (closedRecap) => save({ closedRecap }),
    setAskedTransitions: () => save({ askedTransitions: true }),
  };
});

/** Looks again at what's saved, after a backup came back. */
export const reloadForYou = () => useForYouStore.setState(load());
