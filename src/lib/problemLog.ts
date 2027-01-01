import { invoke } from "@tauri-apps/api/core";
import { isTauriRuntime } from "@/lib/runtime";

/** What the app writes to its log. It takes out everything personal first, in problems.rs. */
export interface Problem {
  message: string;
  stack: string;
  times: number;
  names: string[];
}

/** Errors can come with every frame, so repeats are sent together. */
const TOGETHER_MS = 5000;
const MOST_DIFFERENT = 50;

function describe(value: unknown): string {
  if (value instanceof Error) return `${value.name}: ${value.message}`;
  if (typeof value === "object" && value !== null) {
    // DOMException isn't an Error everywhere. Anything else could be a song.
    const { name, message } = value as { name?: unknown; message?: unknown };
    return typeof name === "string" && typeof message === "string" && value instanceof DOMException ? `${name}: ${message}` : "(data)";
  }
  return String(value);
}

export class ProblemLog {
  /** What's playing and next, so the app can take it out of messages. */
  names: () => string[] = () => [];
  private repeats = new Map<string, number>();

  constructor(private readonly send: (problem: Problem) => Promise<unknown>) {}

  note(...parts: unknown[]) {
    try {
      const message = parts.map(describe).join(" ").slice(0, 4000);
      const stack = parts.map((p) => (p instanceof Error ? p.stack : undefined)).find(Boolean)?.slice(0, 8000) ?? "";
      const key = message + stack;
      const waiting = this.repeats.get(key);
      if (waiting !== undefined) return void this.repeats.set(key, waiting + 1);
      if (this.repeats.size >= MOST_DIFFERENT) return;
      this.repeats.set(key, 0);
      this.pass({ message, stack, times: 1 });
      setTimeout(() => {
        const times = this.repeats.get(key);
        this.repeats.delete(key);
        if (times) this.pass({ message, stack, times });
      }, TOGETHER_MS);
    } catch {
      // Something that can't even be turned into text
    }
  }

  private pass(problem: Omit<Problem, "names">) {
    let names: string[] = [];
    try {
      names = this.names().filter(Boolean).slice(0, 200);
    } catch {
      // The player may be what's broken
    }
    // Never a problem of its own
    void this.send({ ...problem, names }).catch(() => {});
  }
}

export const problemLog = new ProblemLog((problem) => invoke("report_problem", { problem }));

/** Notes uncaught errors, and what Glint and React put in the console. */
export function watchForProblems(log: ProblemLog, page: Window, out: Console) {
  page.addEventListener("error", (e) => {
    // Only says that a size changed twice in one frame
    if (!e.message?.startsWith("ResizeObserver loop")) log.note(e.error ?? e.message);
  });
  page.addEventListener("unhandledrejection", (e) => log.note("Not handled:", e.reason));
  for (const level of ["warn", "error"] as const) {
    const usual = out[level].bind(out);
    out[level] = (...parts: unknown[]) => {
      usual(...parts);
      log.note(...parts);
    };
  }
}

// Right when this file loads, so it also hears about errors in the rest. Browsers and the web demo keep no log.
if (isTauriRuntime()) watchForProblems(problemLog, window, console);
