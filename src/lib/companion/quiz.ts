import { useEffect, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { create } from "zustand";
import { fetchWithin } from "@/lib/companion/connection";
import type { QuizAction, QuizView } from "@/lib/quiz/party";
import { isDemoMode, isTauriRuntime } from "@/lib/runtime";

type Answer = QuizView | { on: false };

/** The computer needs up to 8 seconds, and then says so itself. */
const TIMEOUT_MS = 10_000;
/** Often enough that everyone sees the next question at about the same time. */
const CHECK_PLAYING_MS = 700;
/** A game is on, but this phone only has a button for it. */
const CHECK_ON_MS = 2500;
const CHECK_NOTHING_MS = 5000;
const LOST = "Can't reach Glint on your computer.";

async function ask(screen: boolean, action: QuizAction | null): Promise<Answer> {
  if (isDemoMode()) return (await import("@/lib/demo/demoPhone")).answerQuizInDemo(screen, action);
  const request = { screen, action };
  let answer: (Answer & { ok: boolean; error?: string }) | null;
  if (isTauriRuntime()) {
    answer = await invoke("ask_quiz", { request });
  } else {
    const res = await fetchWithin(TIMEOUT_MS, "/api/quiz", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(request) }).catch(() => {
      throw new Error(LOST);
    });
    answer = await res.json().catch(() => null);
  }
  if (!answer?.ok) throw new Error(answer?.error ?? LOST);
  return answer;
}

interface QuizStore {
  view: QuizView | null;
  /** The computer answered at least once, so without a view there's no game. */
  known: boolean;
  /** When the question ends, on this device's own clock. */
  endsAt: number;
  busy: boolean;
  error: string;
  act: (action: QuizAction) => Promise<void>;
}

/** Goes up with everything someone does, so an answer from before it doesn't undo what they see. */
let acts = 0;
/** Everyone who shows the game now, and whether that's the whole game or only a button for it. */
const watchers = new Map<object, { screen: boolean; playing: boolean }>();
let timer: ReturnType<typeof setTimeout> | undefined;

const isScreen = () => [...watchers.values()].some((w) => w.screen);

function show(answer: Answer) {
  const view = answer.on ? answer : null;
  const { view: old, endsAt } = useQuizStore.getState();
  const next = Date.now() + (view?.leftMs ?? 0);
  // Answers take a little longer or shorter on the way, which would make the seconds jump
  const same = view && old && view.id === old.id && view.round === old.round && view.phase === old.phase && Math.abs(next - endsAt) < 600;
  useQuizStore.setState({ view, known: true, endsAt: same ? endsAt : next });
}

export const useQuizStore = create<QuizStore>((set) => ({
  view: null,
  known: false,
  endsAt: 0,
  busy: false,
  error: "",
  act: async (action) => {
    acts++;
    set({ busy: true, error: "" });
    try {
      const answer = await ask(isScreen(), action);
      // Closing the page ends the game, and nobody shows it any more
      if (watchers.size > 0) show(answer);
    } catch (e) {
      set({ error: e instanceof Error ? e.message : String(e) });
    }
    acts++;
    set({ busy: false });
  },
}));

async function check() {
  clearTimeout(timer);
  const before = acts;
  if (!globalThis.document?.hidden) {
    // A missed answer changes nothing. The player already says when the computer is gone.
    const next = await ask(isScreen(), null).catch(() => null);
    if (next && before === acts && watchers.size > 0) show(next);
  }
  if (watchers.size === 0) return;
  clearTimeout(timer);
  const on = useQuizStore.getState().view !== null;
  const playing = [...watchers.values()].some((w) => w.playing);
  timer = setTimeout(() => void check(), !on && !isScreen() ? CHECK_NOTHING_MS : playing ? CHECK_PLAYING_MS : CHECK_ON_MS);
}

/** Asks the computer for as long as something shows the game. `screen` is for TVs, where everyone sees the questions. */
export function followQuiz({ screen = false, playing = false }: { screen?: boolean; playing?: boolean }): () => void {
  const me = {};
  watchers.set(me, { screen, playing });
  void check();
  return () => {
    watchers.delete(me);
    if (watchers.size > 0) return;
    clearTimeout(timer);
    // What's here now would be old by the next time
    useQuizStore.setState({ view: null, known: false, error: "" });
  };
}

/** Whole seconds until the question ends. */
export function useSecondsLeft(): number {
  const endsAt = useQuizStore((s) => s.endsAt);
  const left = () => Math.max(0, Math.ceil((endsAt - Date.now()) / 1000));
  const [seconds, setSeconds] = useState(left);
  useEffect(() => {
    const update = () => setSeconds(left());
    update();
    const id = window.setInterval(update, 200);
    return () => window.clearInterval(id);
  }, [endsAt]);
  return seconds;
}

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
