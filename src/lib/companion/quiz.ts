import { useEffect, useState } from "react";
import { invoke } from "@/lib/ipc";
import { createRoom, useSecondsUntil } from "@/lib/companion/room";
import type { QuizAction, QuizView } from "@/lib/quiz/party";
import { isDemoMode, isTauriRuntime } from "@/lib/runtime";

const room = createRoom<QuizAction, QuizView>({
  path: "/api/quiz",
  command: "ask_quiz",
  demo: async (screen, action) => (await import("@/lib/demo/demoPhone")).answerQuizInDemo(screen, action),
  moment: ({ id, round, phase }) => `${id} ${round} ${phase}`,
});
export const useQuizStore = room.useStore;
export const followQuiz = room.follow;

/** Whole seconds until the question ends. */
export const useSecondsLeft = () => useSecondsUntil(useQuizStore((s) => s.endsAt));

/** The picture of this round, once it may be seen. */
export function useQuizCover(view: QuizView): string | null {
  const { id, round } = view;
  const wanted = view.phase === "answer" || (view.phase === "question" && view.game === "cover");
  const key = wanted ? `${id} ${round}` : null;
  const [found, setFound] = useState<{ key: string; url: string | null } | null>(null);
  useEffect(() => {
    if (!key) return;
    let current = true;
    const done = (url: string | null) => current && setFound({ key, url });
    if (isDemoMode()) void import("@/lib/quiz/partyGame").then((game) => game.quizCover(round)).then(({ cover }) => done(cover));
    else if (isTauriRuntime()) void invoke<string | null>("get_quiz_cover", { round }).then(done, () => done(null));
    else done(`/api/quiz/cover?round=${round}&game=${encodeURIComponent(id)}`);
    return () => {
      current = false;
    };
  }, [key, id, round]);
  return key !== null && found?.key === key ? found.url : null;
}

/** Best first. People with the same points share a place. */
export function ranking(view: QuizView) {
  const sorted = view.players.map((player, index) => ({ player, index })).sort((a, b) => b.player.score - a.player.score);
  return sorted.map((entry) => ({ ...entry, place: 1 + sorted.filter((other) => other.player.score > entry.player.score).length }));
}

export const LETTERS = ["A", "B", "C", "D"];
