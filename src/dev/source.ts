/** Where the panel gets everything from, so the same one works next to Glint and in a window of its own. */
import { act } from "@/dev/actions";
import { type DevStatus, hear, send } from "@/dev/channel";
import { type Entry, recorder } from "@/lib/dev/record";
import { simulations, subscribeSimulations } from "@/lib/dev/simulating";

export interface DevSource {
  /** A window of its own can't be docked, and the other way around. */
  ownWindow: boolean;
  /** A new list each time something changed. */
  entries: () => readonly Entry[];
  subscribe: (run: () => void) => () => void;
  status: () => DevStatus["simulations"];
  subscribeStatus: (run: () => void) => () => void;
  /** Does something in the main window. See actions.ts. */
  ask: <T>(what: string, args?: unknown) => Promise<T>;
}

let shown: { of: Entry[]; length: number; list: readonly Entry[] } = { of: [], length: 0, list: [] };
let changes = 0;
let shownChanges = -1;
recorder.subscribe(() => changes++);

export const localSource: DevSource = {
  ownWindow: false,
  entries: () => {
    if (shownChanges !== changes || shown.of !== recorder.entries) {
      shownChanges = changes;
      shown = { of: recorder.entries, length: recorder.entries.length, list: [...recorder.entries] };
    }
    return shown.list;
  },
  subscribe: recorder.subscribe,
  status: simulations,
  subscribeStatus: subscribeSimulations,
  ask: <T>(what: string, args?: unknown) => act(what, args) as Promise<T>,
};

const ANSWER_MS = 30_000;

/** For the window of its own. The main window has the real thing. */
export function remoteSource(): DevSource {
  let entries: readonly Entry[] = [];
  let status: DevStatus["simulations"] = [];
  const heard = new Set<() => void>();
  const heardStatus = new Set<() => void>();
  const waiting = new Map<string, { resolve: (value: unknown) => void; reject: (problem: Error) => void }>();
  let nextId = 1;
  const tell = (who: Set<() => void>) => who.forEach((run) => run());

  hear((message) => {
    if (message.kind === "all") {
      entries = message.entries;
      tell(heard);
    } else if (message.kind === "entries" && message.window === "main") {
      const byId = new Map(message.entries.map((e) => [e.id, e]));
      const before = entries.map((e) => {
        const now = byId.get(e.id);
        if (now) byId.delete(e.id);
        return now ?? e;
      });
      entries = [...before, ...byId.values()].slice(-5000);
      tell(heard);
    } else if (message.kind === "cleared") {
      entries = [];
      tell(heard);
    } else if (message.kind === "status") {
      status = message.status.simulations;
      tell(heardStatus);
    } else if (message.kind === "answer") {
      const asked = waiting.get(message.id);
      waiting.delete(message.id);
      if (message.problem !== undefined) asked?.reject(new Error(message.problem));
      else asked?.resolve(message.value);
    }
  });

  const source: DevSource = {
    ownWindow: true,
    entries: () => entries,
    subscribe: (run) => (heard.add(run), () => heard.delete(run)),
    status: () => status,
    subscribeStatus: (run) => (heardStatus.add(run), () => heardStatus.delete(run)),
    ask: <T>(what: string, args?: unknown) =>
      new Promise<T>((resolve, reject) => {
        const id = `${Date.now()}-${nextId++}`;
        waiting.set(id, { resolve: resolve as (value: unknown) => void, reject });
        send({ kind: "ask", id, what, args });
        setTimeout(() => waiting.delete(id) && reject(new Error("Glint's main window didn't answer.")), ANSWER_MS);
      }),
  };
  void source.ask("hello").catch(() => {});
  return source;
}
