import type { Listen, Sent } from "@/lib/scrobble/listenBrainz";

const BATCH = 50;
/** Months of listening without a connection. The oldest go first. */
export const MAX_WAITING = 5000;
const FIRST_RETRY_MS = 60_000;
const LAST_RETRY_MS = 15 * 60_000;

export type QueueProblem = "retrying" | "denied" | null;

interface QueueDeps {
  waiting: Listen[];
  save: (waiting: Listen[]) => void;
  send: (listens: Listen[]) => Promise<Sent>;
  changed: (waiting: number, problem: QueueProblem) => void;
  /** Runs something later, and returns a way to cancel it. */
  later: (run: () => void, ms: number) => () => void;
}

/**
 * Plays on their way to ListenBrainz. They're saved until it has them, so none are lost offline.
 * Sending one twice is harmless, since ListenBrainz ignores a play it already has.
 */
export class ListenQueue {
  private waiting: Listen[];
  private sending = false;
  private stopped = false;
  private problem: QueueProblem = null;
  private batch = BATCH;
  private retryMs = FIRST_RETRY_MS;
  private cancelRetry: (() => void) | null = null;

  constructor(private deps: QueueDeps) {
    this.waiting = [...deps.waiting];
    this.report(null);
  }

  add(listen: Listen) {
    this.waiting = [...this.waiting, listen].slice(-MAX_WAITING);
    this.deps.save(this.waiting);
    this.report(this.problem);
    void this.flush();
  }

  /** Sends everything that's waiting. */
  async flush(): Promise<void> {
    if (this.sending || this.problem === "denied") return;
    this.sending = true;
    this.cancelRetry?.();
    while (this.waiting.length > 0 && !this.stopped) {
      const listens = this.waiting.slice(0, this.batch);
      const sent = await this.deps.send(listens);
      if (this.stopped) return;
      if (sent === "ok" || (sent === "refused" && listens.length === 1)) {
        // One that's refused by itself will never be accepted
        const done = new Set(listens);
        this.waiting = this.waiting.filter((l) => !done.has(l));
        this.deps.save(this.waiting);
        this.retryMs = FIRST_RETRY_MS;
        this.report(null);
      } else if (sent === "refused") {
        this.batch = 1; // to find the bad one
      } else if (sent === "denied") {
        this.report("denied");
        break;
      } else {
        this.report("retrying");
        this.cancelRetry = this.deps.later(() => void this.flush(), sent.retryAfterMs ?? this.retryMs);
        this.retryMs = Math.min(this.retryMs * 2, LAST_RETRY_MS);
        break;
      }
    }
    if (this.waiting.length === 0) this.batch = BATCH;
    this.sending = false;
  }

  /** For when the account is disconnected or replaced. */
  stop() {
    this.stopped = true;
    this.cancelRetry?.();
  }

  private report(problem: QueueProblem) {
    this.problem = problem;
    this.deps.changed(this.waiting.length, problem);
  }
}
