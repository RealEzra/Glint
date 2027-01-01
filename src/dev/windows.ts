/** What the windows of Glint tell each other for the dev tools. The main window does everything, and the others ask it. */
import { getCurrentWindow } from "@tauri-apps/api/window";
import { act } from "@/dev/actions";
import { hear, send } from "@/dev/channel";
import { type Entry, recorder } from "@/lib/dev/record";
import { simulations, subscribeSimulations } from "@/lib/dev/simulating";
import { listen } from "@/lib/ipc";
import { isTauriRuntime } from "@/lib/runtime";

const SEND_MS = 400;

/** Calls `pass` with entries that are new or changed, a few times a second at most. */
function watchEntries(pass: (entries: Entry[]) => void): () => void {
  let seen = 0;
  // Calls that hadn't ended when they were passed on
  let running: Entry[] = [];
  const look = () => {
    const { entries } = recorder;
    let from = entries.length;
    while (from > 0 && entries[from - 1].id > seen) from--;
    const fresh = entries.slice(from);
    const ended = running.filter((e) => !e.running);
    running = [...running.filter((e) => e.running), ...fresh.filter((e) => e.running)].slice(-200);
    seen = entries[entries.length - 1]?.id ?? seen;
    if (fresh.length || ended.length) pass([...ended, ...fresh]);
  };
  look();
  const timer = window.setInterval(look, SEND_MS);
  return () => window.clearInterval(timer);
}

/** For the widget, the TV and the other windows that aren't the main one. */
export function passOnEntries(): () => void {
  const name = isTauriRuntime() ? getCurrentWindow().label : "other";
  return watchEntries((entries) => send({ kind: "entries", window: name, entries }));
}

const status = () => ({ simulations: simulations().map(({ id, name }) => ({ id, name })) });

/** For the main window, as long as it's there. */
export function answerWindows(): () => void {
  let stopWatching: (() => void) | undefined;
  /** What other windows already told, so a call that ended isn't a second entry. */
  const told = new Map<string, Entry>();
  const stopHearing = hear((message) => {
    if (message.kind === "entries") {
      for (const entry of message.entries) {
        const key = `${message.window} ${entry.id}`;
        const before = told.get(key);
        if (before) Object.assign(before, { ...entry, id: before.id, from: message.window });
        else told.set(key, recorder.add({ ...entry, from: message.window }, key));
      }
      if (told.size > 2000) told.clear();
    } else if (message.kind === "ask") {
      if (message.what === "hello") {
        send({ kind: "all", entries: recorder.entries });
        send({ kind: "status", status: status() });
        stopWatching ??= watchEntries((entries) => send({ kind: "entries", window: "main", entries }));
      }
      void act(message.what, message.args).then(
        (value) => send({ kind: "answer", id: message.id, value }),
        (problem) => send({ kind: "answer", id: message.id, problem: problem instanceof Error ? problem.message : String(problem) })
      );
    }
  });
  const stopStatus = subscribeSimulations(() => send({ kind: "status", status: status() }));
  // What Rust has to say
  const rust = isTauriRuntime()
    ? listen<{ level: "warn" | "error"; what: string; message: string }>("dev-log", ({ payload }) => recorder.add({ level: payload.level, area: "rust", text: `${payload.what}: ${payload.message}` }))
    : null;
  return () => {
    stopHearing();
    stopStatus();
    stopWatching?.();
    void rust?.then((off) => off()).catch(() => {});
  };
}
