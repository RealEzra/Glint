/** Between Glint's windows: the app's own events, or the browser's for the demo. Never noted in the logs itself. */
import { emit, listen } from "@tauri-apps/api/event";
import { isTauriRuntime } from "@/lib/runtime";
import type { Entry } from "@/lib/dev/record";

const NAME = "glint-dev";

export type Message =
  | { kind: "entries"; window: string; entries: Entry[] }
  /** Everything there is, for a window that just opened. */
  | { kind: "all"; entries: Entry[] }
  | { kind: "cleared" }
  | { kind: "status"; status: DevStatus }
  | { kind: "ask"; id: string; what: string; args?: unknown }
  | { kind: "answer"; id: string; value?: unknown; problem?: string };

export interface DevStatus {
  simulations: readonly { id: string; name: string }[];
}

const self = Math.random().toString(36).slice(2);
const browser = !isTauriRuntime() && typeof BroadcastChannel !== "undefined" ? new BroadcastChannel(NAME) : null;

export function send(message: Message) {
  const sent = { from: self, message };
  if (browser) browser.postMessage(sent);
  else if (isTauriRuntime()) void emit(NAME, sent).catch(() => {});
}

export function hear(run: (message: Message) => void): () => void {
  const got = (data: unknown) => {
    const { from, message } = data as { from: string; message: Message };
    if (from !== self) run(message);
  };
  if (browser) {
    const onMessage = (e: MessageEvent) => got(e.data);
    browser.addEventListener("message", onMessage);
    return () => browser.removeEventListener("message", onMessage);
  }
  if (!isTauriRuntime()) return () => {};
  const off = listen(NAME, (e) => got(e.payload));
  return () => void off.then((stop) => stop()).catch(() => {});
}
