/**
 * How every page talks to the app. Passes everything on to Tauri as it is. While the dev tools are on, it's also noted
 * there, and they can send events as if the app did. Always import from here instead of from Tauri.
 */
import * as core from "@tauri-apps/api/core";
import * as events from "@tauri-apps/api/event";
import { devEnabled } from "@/lib/dev/devState";
import { recorder } from "@/lib/dev/record";
import { redact, redactAnswer } from "@/lib/dev/redact";
import { callRule } from "@/lib/dev/rules";

export { Channel, convertFileSrc } from "@tauri-apps/api/core";
export type { UnlistenFn } from "@tauri-apps/api/event";

/** Would note itself forever. */
const QUIET = /^(report_problem|get_dev_info)$/;

export function invoke<T>(command: string, args?: core.InvokeArgs, options?: core.InvokeOptions): Promise<T> {
  return devEnabled() && !QUIET.test(command) ? noted(command, args, () => core.invoke<T>(command, args, options)) : core.invoke<T>(command, args, options);
}

/** Notes a command, its answer and how long it took. Also for the demo, where no app answers. */
export async function noted<T>(command: string, args: unknown, ask: () => Promise<T>): Promise<T> {
  const done = recorder.begin({ area: "native", text: command, details: args ? { sent: redact(args) } : {} });
  try {
    const answer = await callRule(command, ask, args);
    done({ details: { answer: redactAnswer(command, answer) } });
    return answer as T;
  } catch (problem) {
    done({ failed: true, details: { problem: redact(problem) } });
    throw problem;
  }
}

type Heard = (event: events.Event<never>) => void;
/** Who listens in this window, so the dev tools can tell them something. */
const listeners = new Map<string, Set<Heard>>();

export async function listen<T>(event: string, heard: (event: events.Event<T>) => void, options?: events.Options): Promise<events.UnlistenFn> {
  if (!devEnabled()) return events.listen<T>(event, heard, options);
  const off = await events.listen<T>(event, (e) => {
    noteEvent(event, e.payload);
    heard(e);
  }, options);
  const forget = remember(event, heard as Heard);
  return () => {
    forget();
    off();
  };
}

export function remember(event: string, heard: Heard): () => void {
  const all = listeners.get(event) ?? new Set();
  listeners.set(event, all.add(heard));
  return () => all.delete(heard);
}

export const noteEvent = (event: string, payload: unknown) => recorder.add({ level: "debug", area: "event", text: event, details: redact(payload) }, `event ${event}`);

/** As if the app had sent it, but only to this window. Returns whether anyone listened. */
export function pretend(event: string, payload: unknown): boolean {
  const all = [...(listeners.get(event) ?? [])];
  recorder.add({ level: "info", area: "event", text: `${event} (simulated)`, details: redact(payload) });
  all.forEach((heard) => heard({ event, id: -1, payload } as never));
  return all.length > 0;
}

export function emit(event: string, payload?: unknown): Promise<void> {
  if (devEnabled()) recorder.add({ level: "debug", area: "event", text: `${event} (sent)`, details: redact(payload) });
  return events.emit(event, payload);
}
