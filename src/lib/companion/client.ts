import { invoke } from "@tauri-apps/api/core";
import { fetchWithin } from "@/lib/companion/connection";
import { isDemoMode, isTauriRuntime } from "@/lib/runtime";
import type { RemoteBrowse, RemoteQueue, RemoteRequest } from "@/lib/companion/protocol";

/** The computer needs up to 8 seconds, and then says so itself. */
const TIMEOUT_MS = 10_000;

async function ask<T>(request: RemoteRequest): Promise<T> {
  // The demo is the phone and the computer at once
  if (isDemoMode()) return (await import("@/lib/demo/demoPhone")).answerPhone(request) as Promise<T>;
  const lost = "Can't reach Glint on your computer.";
  // The TV window on another display is part of the app
  if (isTauriRuntime()) {
    const answer = await invoke<T & { ok: boolean; error?: string }>("ask_library", { request });
    if (!answer.ok) throw new Error(answer.error ?? lost);
    return answer;
  }
  const res = await fetchWithin(TIMEOUT_MS, "/api/library", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(request),
  }).catch(() => {
    throw new Error(lost);
  });
  // This device was removed, so the server now has the page to pair it again
  if (res.status === 401) {
    window.location.reload();
    // Never answers, or an error would show until the page is gone
    return new Promise<never>(() => {});
  }
  const answer = (await res.json().catch(() => null)) as (T & { ok: boolean; error?: string }) | null;
  if (!answer?.ok) throw new Error(answer?.error ?? lost);
  return answer;
}

type Browse = Omit<Extract<RemoteRequest, { type: "browse" }>, "type">;
type Play = Omit<Extract<RemoteRequest, { type: "play" }>, "type">;

export const remote = {
  queue: (offset: number, limit: number) => ask<RemoteQueue>({ type: "queue", offset, limit }),
  jump: (id: string, index: number) => ask<object>({ type: "jump", id, index }),
  browse: (request: Browse) => ask<RemoteBrowse>({ type: "browse", ...request }),
  play: (request: Play) => ask<object>({ type: "play", ...request }),
  enqueue: (id: string, next = false) => ask<{ queued?: boolean }>({ type: "enqueue", id, next }),
};

