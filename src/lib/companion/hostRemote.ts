import { create } from "zustand";
import { fetchWithin } from "@/lib/companion/connection";
import { NotAllowed } from "@/lib/companion/phonePad";
import type { Hands, PadAnswer } from "@/lib/companion/protocol";
import { isDemoMode, isTauriRuntime } from "@/lib/runtime";
import type { PhoneRequests } from "@/lib/stream/phoneRequests";

/** What this phone may do for the person at the computer. src-tauri/src/host_remote.rs decides, and leaves out the rest. */
export interface HostState {
  requests: PhoneRequests | null;
  /** Null without lights too. */
  lights: { on: boolean } | null;
  /** Whether it may play with the effects and pads. */
  effects: boolean;
}

export type HostAction = { type: "answer"; id: string; accept: boolean } | { type: "lights"; on: boolean };

const NOTHING: HostState = { requests: null, lights: null, effects: false };
/** The computer needs up to 8 seconds, and then says so itself. */
const TIMEOUT_MS = 10_000;
const CHECK_MS = 3000;
/** Most phones have no permission, so they rarely ask. */
const CHECK_NOTHING_MS = 15_000;
const LOST = "Can't reach Glint on your computer.";

async function ask(action?: HostAction): Promise<HostState> {
  if (isDemoMode()) return (await import("@/lib/demo/demoPhone")).answerHost(action);
  const send = action && { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(action) };
  const res = await fetchWithin(TIMEOUT_MS, "/api/host", send).catch(() => {
    throw new Error(LOST);
  });
  const answer = (await res.json().catch(() => null)) as (HostState & { ok: boolean; error?: string }) | null;
  if (!answer?.ok) throw new Error(answer?.error ?? LOST);
  return { requests: answer.requests ?? null, lights: answer.lights ?? null, effects: answer.effects === true };
}

export type PadAction = { type: "effects"; hands: Hands } | { type: "cutPads" };
/** What the fingers do is old after this long, and the next message has the newest state. */
const PAD_TIMEOUT_MS = 700;

/** These come many times a second, so they don't bring the requests and lights along. */
export async function askPad(action: PadAction): Promise<PadAnswer> {
  if (isDemoMode()) return (await import("@/lib/demo/demoPhone")).answerPad(action);
  const res = await fetchWithin(action.type === "effects" ? PAD_TIMEOUT_MS : TIMEOUT_MS, "/api/host", {
    method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(action), keepalive: true,
  });
  if (res.status === 401 || res.status === 403) throw new NotAllowed();
  const answer = (await res.json()) as PadAnswer & { ok: boolean };
  if (!answer.ok) throw new Error(LOST);
  return answer;
}

interface HostRemoteStore extends HostState {
  busy: boolean;
  error: string;
  act: (action: HostAction) => Promise<void>;
}

/** Goes up with everything someone does, so an answer from before it doesn't undo what they see. */
let acts = 0;

export const useHostRemote = create<HostRemoteStore>((set) => ({
  ...NOTHING,
  busy: false,
  error: "",
  act: async (action) => {
    acts++;
    set({ busy: true, error: "" });
    try {
      set(await ask(action));
    } catch (e) {
      set({ error: e instanceof Error ? e.message : String(e) });
    }
    acts++;
    set({ busy: false });
  },
}));

let users = 0;
let timer: ReturnType<typeof setTimeout> | undefined;

async function check() {
  clearTimeout(timer);
  const before = acts;
  if (!globalThis.document?.hidden) {
    // A missed answer changes nothing. The player already says when the computer is gone.
    const next = await ask().catch(() => null);
    const old = useHostRemote.getState();
    if (next && before === acts && users > 0 && JSON.stringify(next) !== JSON.stringify({ requests: old.requests, lights: old.lights, effects: old.effects })) useHostRemote.setState(next);
  }
  if (users === 0) return;
  clearTimeout(timer);
  const { requests, lights, effects } = useHostRemote.getState();
  timer = setTimeout(() => void check(), requests || lights || effects ? CHECK_MS : CHECK_NOTHING_MS);
}

/** Asks the computer for as long as something shows it. */
export function followHost(): () => void {
  // The TV window and Glint itself aren't phones
  if (isTauriRuntime()) return () => {};
  if (users++ === 0) void check();
  return () => {
    if (--users === 0) clearTimeout(timer);
  };
}
