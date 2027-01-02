import { DeskThing } from "@deskthing/client";
import { NotAllowed } from "../../src/lib/companion/phonePad";
import type { Hands, PadAnswer, RemoteBrowse, RemoteList, RemoteQueue, RemoteRequest } from "../../src/lib/companion/protocol";

/** Longer than the server part waits for the computer, so its message arrives first. */
const TIMEOUT_MS = 12_000;
/** Pictures come over USB, and the list has to stay smooth. */
const COVERS_AT_ONCE = 2;
const COVERS_KEPT = 60;
/** What the dial does is old after this long, and the next message has the newest state. */
const HANDS_TIMEOUT_MS = 1500;

interface Answer {
  id?: string;
  ok?: boolean;
  error?: string;
  cover?: string | null;
  /** Glint doesn't let the Car Thing do this, or is too old to know it. */
  refused?: boolean;
}

/** Other devices that are connected to DeskThing hear these answers too. */
const session = Math.random().toString(36).slice(2, 8);
let asked = 0;
const waiting = new Map<string, (answer: Answer) => void>();
let listening = false;

function ask(request: "library" | "cover" | "hands", payload: object, timeout = TIMEOUT_MS): Promise<Answer> {
  if (!listening) {
    listening = true;
    DeskThing.on("glint_library" as any, (msg: any) => {
      const answer: Answer = msg?.payload ?? {};
      waiting.get(answer.id ?? "")?.(answer);
    });
  }
  const id = `${session}-${++asked}`;
  return new Promise((resolve) => {
    const done = (answer: Answer) => {
      window.clearTimeout(timer);
      waiting.delete(id);
      resolve(answer);
    };
    const timer = window.setTimeout(() => done({ ok: false, error: "DeskThing isn't answering. Try again." }), timeout);
    waiting.set(id, done);
    DeskThing.send({ type: "glint_cmd", request, payload: { ...payload, id } } as any);
  });
}

async function askLibrary<T>(request: RemoteRequest): Promise<T> {
  const answer = await ask("library", { request });
  if (!answer.ok) throw new Error(answer.error ?? "Something went wrong. Try again.");
  return answer as T;
}

export const library = {
  queue: (offset: number, limit: number) => askLibrary<RemoteQueue>({ type: "queue", offset, limit }),
  jump: (id: string, index: number) => askLibrary({ type: "jump", id, index }),
  browse: (list: RemoteList, group: string | null, offset: number, limit: number) =>
    askLibrary<RemoteBrowse>({ type: "browse", list, group, offset, limit }),
  play: (list: RemoteList, group: string | null, id: string | null, shuffle: boolean) =>
    askLibrary({ type: "play", list, group, id, shuffle }),
};

/** What the dial holds in the Remix view. */
export async function playHands(hands: Hands): Promise<PadAnswer> {
  const answer = await ask("hands", { hands }, HANDS_TIMEOUT_MS);
  if (answer.refused) throw new NotAllowed();
  if (!answer.ok) throw new Error(answer.error);
  return answer as unknown as PadAnswer;
}

const covers = new Map<string, string | null>();
const wanted: { cover: string; show: (picture: string | null) => void }[] = [];
let loading = 0;

function loadNext() {
  if (loading >= COVERS_AT_ONCE) return;
  // The newest first: those are in view now
  const next = wanted.pop();
  if (!next) return;
  loading++;
  void ask("cover", { cover: next.cover }).then((answer) => {
    // Without an answer it's worth another try later
    if (answer.ok) covers.set(next.cover, answer.cover ?? null);
    if (covers.size > COVERS_KEPT) covers.delete(covers.keys().next().value!);
    loading--;
    next.show(answer.cover ?? null);
    loadNext();
  });
}

/** Gets a picture for a row in view. Call what it returns when the row leaves. */
export function wantCover(cover: string, show: (picture: string | null) => void): () => void {
  const kept = covers.get(cover);
  if (kept !== undefined) {
    show(kept);
    return () => {};
  }
  const want = { cover, show };
  wanted.push(want);
  loadNext();
  return () => {
    want.show = () => {};
    const at = wanted.indexOf(want);
    if (at >= 0) wanted.splice(at, 1);
  };
}
