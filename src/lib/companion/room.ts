/** What a TV and the phones around it share: the computer runs it, and every screen asks how it's going. For the quiz and for karaoke night. */
import { useEffect, useState } from "react";
import { create, type StoreApi, type UseBoundStore } from "zustand";
import { invoke } from "@/lib/ipc";
import { fetchWithin } from "@/lib/companion/connection";
import { isDemoMode, isTauriRuntime } from "@/lib/runtime";

/** The computer needs up to 8 seconds, and then says so itself. */
const TIMEOUT_MS = 10_000;
/** Often enough that everyone sees what's next at about the same time. */
const CHECK_PLAYING_MS = 700;
/** Something is on, but this phone only has a button for it. */
const CHECK_ON_MS = 2500;
const CHECK_NOTHING_MS = 5000;
const LOST = "Can't reach Glint on your computer.";

interface RoomStore<Action, View> {
  view: View | null;
  /** The computer answered at least once, so without a view there's nothing on. */
  known: boolean;
  /** When what's shown now ends, on this device's own clock. */
  endsAt: number;
  busy: boolean;
  error: string;
  act: (action: Action) => Promise<void>;
}

interface Room<Action, View> {
  /** The address for phones and TVs, and the command for Glint's own TV window. */
  path: string;
  command: string;
  demo: (screen: boolean, action: Action | null) => Promise<View | { on: false }>;
  /** The same for as long as the same countdown runs. */
  moment: (view: View) => string;
}

export function createRoom<Action, View extends { on: true; leftMs: number }>({ path, command, demo, moment }: Room<Action, View>): {
  useStore: UseBoundStore<StoreApi<RoomStore<Action, View>>>;
  /** Asks the computer for as long as something shows it. `screen` is for TVs, which everyone looks at. */
  follow: (how: { screen?: boolean; playing?: boolean }) => () => void;
} {
  async function ask(screen: boolean, action: Action | null): Promise<View | { on: false }> {
    if (isDemoMode()) return demo(screen, action);
    const request = { screen, action };
    let answer: ((View | { on: false }) & { ok: boolean; error?: string }) | null;
    if (isTauriRuntime()) {
      answer = await invoke(command, { request });
    } else {
      const res = await fetchWithin(TIMEOUT_MS, path, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(request) }).catch(() => {
        throw new Error(LOST);
      });
      answer = await res.json().catch(() => null);
    }
    if (!answer?.ok) throw new Error(answer?.error ?? LOST);
    return answer;
  }

  /** Goes up with everything someone does, so an answer from before it doesn't undo what they see. */
  let acts = 0;
  /** Everyone who shows it now, and whether that's all of it or only a button for it. */
  const watchers = new Map<object, { screen: boolean; playing: boolean }>();
  let timer: ReturnType<typeof setTimeout> | undefined;

  const isScreen = () => [...watchers.values()].some((w) => w.screen);

  function show(answer: View | { on: false }) {
    const view = answer.on ? answer : null;
    const { view: old, endsAt } = useStore.getState();
    const next = Date.now() + (view?.leftMs ?? 0);
    // Answers take a little longer or shorter on the way, which would make the seconds jump
    const same = view && old && moment(view) === moment(old) && Math.abs(next - endsAt) < 600;
    useStore.setState({ view, known: true, endsAt: same ? endsAt : next });
  }

  const useStore = create<RoomStore<Action, View>>((set) => ({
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
        // Closing the page ends it, and nobody shows it any more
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
    const on = useStore.getState().view !== null;
    const playing = [...watchers.values()].some((w) => w.playing);
    timer = setTimeout(() => void check(), !on && !isScreen() ? CHECK_NOTHING_MS : playing ? CHECK_PLAYING_MS : CHECK_ON_MS);
  }

  return {
    useStore,
    follow: ({ screen = false, playing = false }) => {
      const me = {};
      watchers.set(me, { screen, playing });
      void check();
      return () => {
        watchers.delete(me);
        if (watchers.size > 0) return;
        clearTimeout(timer);
        // What's here now would be old by the next time
        useStore.setState({ view: null, known: false, error: "" });
      };
    },
  };
}

/** Whole seconds until then, on this device's own clock. */
export function useSecondsUntil(endsAt: number): number {
  const left = () => Math.max(0, Math.ceil((endsAt - Date.now()) / 1000));
  const [seconds, setSeconds] = useState(left);
  useEffect(() => {
    const update = () => setSeconds(left());
    update();
    const id = window.setInterval(update, 200);
    return () => window.clearInterval(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [endsAt]);
  return seconds;
}
