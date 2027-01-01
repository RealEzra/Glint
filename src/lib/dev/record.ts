/**
 * Notes what happens in Glint for the dev tools, from the moment it starts, so a bug can be looked into after it
 * happened. Does nothing at all while the dev tools are off. Everything stays in memory and is gone when Glint closes.
 */
import { devEnabled } from "@/lib/dev/devState";
import { hideInText, redact } from "@/lib/dev/redact";

export const LEVELS = ["debug", "info", "warn", "error"] as const;
export type Level = (typeof LEVELS)[number];
/** Where it comes from: the page's own messages, calls to the app and its events, the internet, Rust, and the dev tools. */
export const AREAS = ["page", "native", "event", "network", "rust", "tools"] as const;
export type Area = (typeof AREAS)[number];

export interface Entry {
  id: number;
  at: number;
  level: Level;
  area: Area;
  text: string;
  details?: unknown;
  /** How long it took. Missing while it's still running. */
  ms?: number;
  running?: boolean;
  /** More than one when the same thing came too often to note each. */
  times: number;
  /** The window it happened in, when that's not the main one. */
  from?: string;
}

const MOST = 5000;
/** Of the same kind in a second. The rest is only counted. */
const MOST_EACH_SECOND = 5;

export class Recorder {
  entries: Entry[] = [];
  private nextId = 1;
  private readonly heard = new Set<() => void>();
  private readonly lately = new Map<string, { second: number; count: number; last: Entry }>();
  private telling = false;

  constructor(
    private readonly now: () => number = Date.now,
    private readonly later: (run: () => void) => void = (run) => void setTimeout(run, 200),
  ) {}

  /** `kind` is what makes two entries alike. Only the newest `MOST` are kept. */
  add(part: Pick<Entry, "level" | "area" | "text"> & Partial<Pick<Entry, "details" | "running" | "from" | "ms">>, kind = `${part.area} ${part.text}`): Entry {
    const at = this.now();
    const second = Math.floor(at / 1000);
    const alike = this.lately.get(kind);
    if (alike?.second === second && ++alike.count > MOST_EACH_SECOND) {
      alike.last.times++;
      this.tell();
      return alike.last;
    }
    const entry: Entry = { id: this.nextId++, at, times: 1, ...part };
    if (this.lately.size > 500) this.lately.clear();
    this.lately.set(kind, { second, count: alike?.second === second ? alike.count : 1, last: entry });
    this.entries.push(entry);
    // Not one by one, since that would move all of them each time
    if (this.entries.length > MOST * 1.1) this.entries = this.entries.slice(-MOST);
    this.tell();
    return entry;
  }

  /** Something that takes time. Ones that never end stay marked as running. */
  begin(part: Pick<Entry, "area" | "text"> & Partial<Pick<Entry, "details">>): (end: { failed?: boolean; details?: unknown }) => void {
    const from = performance.now();
    const before = this.nextId;
    const entry = this.add({ level: "debug", running: true, ...part });
    const own = entry.id === before;
    return ({ failed, details }) => {
      const ms = Math.round((performance.now() - from) * 10) / 10;
      // Counted with another one. A failure is always worth its own line.
      if (!own) {
        if (failed) this.add({ level: "error", area: part.area, text: part.text, ms, details: { ...(part.details as object), ...(details as object) } }, `${part.text} failed`);
        return;
      }
      entry.ms = ms;
      entry.running = false;
      if (failed) entry.level = "error";
      entry.details = { ...(entry.details as object), ...(details as object) };
      this.tell();
    };
  }

  clear() {
    this.entries = [];
    this.lately.clear();
    this.tell();
  }

  subscribe = (run: () => void): (() => void) => {
    this.heard.add(run);
    return () => this.heard.delete(run);
  };

  /** Many entries can come at once, so whoever looks hears about them together. */
  private tell() {
    if (this.telling || this.heard.size === 0) return;
    this.telling = true;
    this.later(() => {
      this.telling = false;
      this.heard.forEach((run) => run());
    });
  }
}

export const recorder = new Recorder();

const describe = (part: unknown) => (part instanceof Error ? `${part.name}: ${part.message}` : typeof part === "string" ? part : JSON.stringify(redact(part)) ?? String(part));

function noteConsole(out: Console) {
  for (const [method, level] of [["debug", "debug"], ["log", "info"], ["info", "info"], ["warn", "warn"], ["error", "error"]] as const) {
    const usual = out[method].bind(out);
    out[method] = (...parts: unknown[]) => {
      usual(...parts);
      try {
        const text = hideInText(parts.map(describe).join(" ")).slice(0, 2000);
        const details = parts.filter((p) => typeof p === "object" && p !== null).map((p) => redact(p));
        recorder.add({ level, area: "page", text, details: details.length ? details : undefined });
      } catch {
        // Something that can't be turned into text
      }
    };
  }
}

/** What the dev tools can do to the internet. `answers` can answer instead of it. */
export const network = { offline: false, slowMs: 0, down: null as RegExp | null, answers: null as ((url: string) => Response | null) | null };

const sockets = new Set<WebSocket>();
/** As if the cable was pulled out. They try to come back by themselves. */
export const dropSockets = () => sockets.forEach((s) => s.close());
/** Nobody listens there, so it fails like it does without a network. */
const NOWHERE = "ws://127.0.0.1:9";

const isLocal = (url: string) => /^(blob|data|asset|tauri|ipc):/.test(url) || /^https?:\/\/(asset|ipc|tauri)\.localhost/.test(url) || url.startsWith(window.location.origin);

function noteNetwork(page: Window & typeof globalThis) {
  const usual = page.fetch.bind(page);
  page.fetch = async (input, init) => {
    const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
    const full = new URL(url, page.location.href).href;
    // Reading a song or cover from the disk isn't the network
    if (isLocal(full)) return usual(input, init);
    const method = (init?.method ?? (input instanceof Request ? input.method : "GET")).toUpperCase();
    const done = recorder.begin({ area: "network", text: `${method} ${hideInText(full).slice(0, 400)}`, details: typeof init?.body === "string" ? { sent: redactJson(init.body) } : {} });
    try {
      if (network.slowMs) await new Promise((next) => setTimeout(next, network.slowMs));
      if (network.offline || network.down?.test(full)) throw new TypeError("Failed to fetch (simulated)");
      const answer = network.answers?.(full) ?? (await usual(input, init));
      done({ failed: answer.status >= 400, details: { status: answer.status, bytes: answer.headers.get("content-length") ?? undefined } });
      return answer;
    } catch (problem) {
      // Glint stops what it no longer needs, which isn't a failure
      const stopped = problem instanceof DOMException && problem.name === "AbortError";
      done({ failed: !stopped, details: stopped ? { stopped: true } : { problem: redact(problem) } });
      throw problem;
    }
  };

  const Usual = page.WebSocket;
  page.WebSocket = class extends Usual {
    constructor(url: string | URL, protocols?: string | string[]) {
      super(network.offline ? NOWHERE : url, protocols);
      sockets.add(this);
      const text = hideInText(String(url)).replace(/(\/jam\/)[^/?]+/, "$1•••");
      const note = (level: Level, what: string, details?: unknown) => recorder.add({ level, area: "network", text: `Socket ${what}: ${text}`, details });
      this.addEventListener("open", () => note("info", "opened"));
      this.addEventListener("error", () => note("error", "failed"));
      this.addEventListener("close", (e) => {
        sockets.delete(this);
        note(e.wasClean ? "info" : "warn", "closed", { code: e.code, reason: hideInText(e.reason) });
      });
    }
  };
}

export function redactJson(text: string): unknown {
  try {
    return redact(JSON.parse(text));
  } catch {
    return redact(text);
  }
}

if (devEnabled()) {
  noteConsole(console);
  noteNetwork(window);
  window.addEventListener("error", (e) => {
    if (e.message?.startsWith("ResizeObserver loop")) return;
    recorder.add({ level: "error", area: "page", text: hideInText(e.message || "Something couldn't load"), details: redact(e.error ?? { file: e.filename, line: e.lineno }) });
  });
  window.addEventListener("unhandledrejection", (e) => recorder.add({ level: "error", area: "page", text: `Not handled: ${hideInText(describe(e.reason))}`, details: redact(e.reason) }));
}
