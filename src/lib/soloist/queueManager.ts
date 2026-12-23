import type { SoloistParsedTrack } from "@/lib/soloist/soloistClient";

/**
 * Soloist can only append to the queue and skip forward, so Glint emulates the rest:
 * - remove: hide the entry and skip it when it starts playing
 * - move: re-add tracks in the new order, then hide and skip the originals
 * - jump: skip forward one track at a time until the target is playing
 */

/** Number of leading occurrences of each entry key that are hidden and will be skipped. */
export type SkipMarks = Map<string, number>;

/** Soloist broadcasts at most this many upcoming entries unless a larger list is requested. */
const BROADCAST_LIMIT = 10;
const FETCH_LIMIT = 50;
/** Kept below FETCH_LIMIT so marked entries stay inside the fetched window. */
const VISIBLE_LIMIT = 25;

const STEP_TIMEOUT_MS = 5000;
const DEPARTED_TTL_MS = 5000;
/** How long before the end of a track to mute, so a removed track never becomes audible. */
const MUTE_LEAD_MS = 250;
/** Sound always comes back after this long, whatever Spotify does. */
const MAX_MUTE_MS = 6000;
const DEFAULT_DELAYS = { betweenAdds: 120, settle: 900, duplicateEvent: 400 };

export function entryKey(entry: SoloistParsedTrack): string {
  return `${entry.queueSource ?? ""}|${entry.queueUid ?? entry.uri}`;
}

function countKeys(entries: SoloistParsedTrack[]): Map<string, number> {
  const counts = new Map<string, number>();
  for (const e of entries) counts.set(entryKey(e), (counts.get(entryKey(e)) ?? 0) + 1);
  return counts;
}

function addMark(marks: SkipMarks, key: string, delta: number) {
  const next = (marks.get(key) ?? 0) + delta;
  if (next > 0) marks.set(key, next);
  else marks.delete(key);
}

export function visibleEntries(raw: SoloistParsedTrack[], marks: SkipMarks): SoloistParsedTrack[] {
  const left = new Map(marks);
  return raw.filter((e) => {
    const n = left.get(entryKey(e)) ?? 0;
    if (n === 0) return true;
    left.set(entryKey(e), n - 1);
    return false;
  });
}

/**
 * Works out which tracks to re-add so the queue plays in the order given by moving `from` to `to`.
 * Added tracks play after existing "queue" entries but before the playlist or album, so the
 * re-added block has to start no later than the first non-queue entry and cover every queue entry
 * after its start.
 */
export function planMove(
  visible: SoloistParsedTrack[],
  from: number,
  to: number
): { order: SoloistParsedTrack[]; readd: SoloistParsedTrack[] } | null {
  if (from === to || !visible[from] || !visible[to]) return null;
  const order = [...visible];
  const [moved] = order.splice(from, 1);
  order.splice(to, 0, moved);

  const firstOther = visible.findIndex((e) => e.queueSource !== "queue");
  const queuedCount = firstOther === -1 ? visible.length : firstOther;
  const start = Math.min(from, to, queuedCount);
  const end = Math.max(from, to, queuedCount - 1);
  return { order, readd: order.slice(start, end + 1) };
}

interface QueueManagerDeps {
  send: (command: string, extra?: Record<string, unknown>) => boolean;
  /** Only one window may auto-skip, otherwise a removed track would be skipped twice. */
  autoSkip: boolean;
  onChange: (visible: SoloistParsedTrack[]) => void;
  onError: (message: string) => void;
  /** Silences Spotify while unwanted tracks are passed over. */
  setMuted: (muted: boolean) => void;
  /** Time left in the current track, or null if the next queue entry is not about to play. */
  remainingMs: () => number | null;
  /** Overridable so tests run quickly. */
  delays?: { betweenAdds: number; settle: number; duplicateEvent: number };
}

export class SoloistQueueManager {
  private raw: SoloistParsedTrack[] = [];
  private marks: SkipMarks = new Map();
  private currentUri = "";
  private lastTrackAt = 0;
  private lastFetchAt = 0;
  private departed: { uri: string; marked: boolean; at: number } | null = null;
  private jump: { expected: string[]; timer: ReturnType<typeof setTimeout> } | null = null;
  private moving = false;
  private muteTimer: ReturnType<typeof setTimeout> | null = null;
  private preMuteTimer: ReturnType<typeof setTimeout> | null = null;
  private generation = 0;
  private deps: QueueManagerDeps;

  constructor(deps: QueueManagerDeps) {
    this.deps = deps;
  }

  visible(): SoloistParsedTrack[] {
    return visibleEntries(this.raw, this.marks).slice(0, VISIBLE_LIMIT);
  }

  reset() {
    this.generation++;
    this.raw = [];
    this.marks.clear();
    this.currentUri = "";
    this.departed = null;
    this.moving = false;
    this.endJump();
    this.unmute();
    this.schedulePreMute();
  }

  /** Call when position, play state, or repeat mode changes. */
  handlePlayback() {
    this.schedulePreMute();
  }

  /** Call before skipping forward by hand, in case the next track was removed. */
  beforeSkip() {
    if (this.nextIsSkipped()) this.mute();
  }

  refresh() {
    this.lastFetchAt = Date.now();
    this.deps.send("get_queue", { limit: FETCH_LIMIT });
  }

  handleQueue(list: SoloistParsedTrack[]) {
    const head = this.raw[0];
    if (head) {
      const key = entryKey(head);
      const before = countKeys(this.raw.slice(0, list.length || 1)).get(key) ?? 0;
      const after = countKeys(list).get(key) ?? 0;
      if (after < before && (!list[0] || entryKey(list[0]) !== key)) this.departHead(head);
    }
    this.raw = list;

    if (list.length === BROADCAST_LIMIT) {
      // Probably truncated: marked entries may be further down, so fetch more before dropping marks
      if (Date.now() - this.lastFetchAt > 1000) this.refresh();
    } else {
      const counts = countKeys(list);
      for (const [key, n] of [...this.marks]) {
        const present = counts.get(key) ?? 0;
        if (present < n) addMark(this.marks, key, present - n);
      }
    }
    this.notify();
  }

  /** `changed` is true for explicit track-change events, which also cover repeats of one track. */
  handleTrack(uri: string, changed: boolean) {
    const now = Date.now();
    const { duplicateEvent } = this.deps.delays ?? DEFAULT_DELAYS;
    // One song change can arrive as two events
    if (uri === this.currentUri && (!changed || now - this.lastTrackAt < duplicateEvent)) return;
    this.currentUri = uri;
    this.lastTrackAt = now;

    let marked = false;
    const departed = this.departed;
    this.departed = null;
    if (departed && departed.uri === uri && now - departed.at < DEPARTED_TTL_MS) {
      marked = departed.marked;
    } else if (this.raw[0]?.uri === uri) {
      const head = this.raw[0];
      marked = this.marks.has(entryKey(head));
      if (marked) addMark(this.marks, entryKey(head), -1);
      this.raw = this.raw.slice(1);
      this.notify();
    }

    if (this.jump) {
      this.advanceJump(uri);
    } else if (marked && this.deps.autoSkip) {
      this.mute();
      if (!this.deps.send("skip_next")) this.unmute();
    } else {
      this.unmute();
    }
    this.schedulePreMute();
  }

  jumpTo(visibleIndex: number) {
    const target = this.visible()[visibleIndex];
    if (!target || this.moving || this.jump) return;
    const expected = this.raw.slice(0, this.raw.indexOf(target) + 1).map((e) => e.uri);
    this.jump = { expected, timer: this.jumpTimer() };
    if (expected.length > 1) this.mute();
    if (!this.deps.send("skip_next")) {
      this.endJump();
      this.unmute();
    }
  }

  remove(visibleIndex: number) {
    const target = this.visible()[visibleIndex];
    if (!target || this.moving) return;
    addMark(this.marks, entryKey(target), 1);
    this.notify();
  }

  async move(from: number, to: number): Promise<void> {
    if (this.moving || this.jump) return;
    const plan = planMove(this.visible(), from, to);
    if (!plan) return;
    if (plan.readd.some((e) => !e.uri.startsWith("spotify:track:"))) {
      this.deps.onError("Only songs can be moved in the Spotify queue.");
      return;
    }

    const generation = this.generation;
    const { betweenAdds, settle } = this.deps.delays ?? DEFAULT_DELAYS;
    const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

    this.moving = true;
    this.deps.onChange(plan.order);
    for (const entry of plan.readd) addMark(this.marks, entryKey(entry), 1);
    for (const entry of plan.readd) {
      this.deps.send("add_to_queue", { uri: entry.uri });
      await wait(betweenAdds);
      if (generation !== this.generation) return;
    }
    await wait(settle);
    if (generation !== this.generation) return;
    this.refresh();
    await wait(settle);
    if (generation !== this.generation) return;

    // If Spotify rejected an add, bring the original back instead of losing the song
    for (const entry of plan.readd) {
      const stillQueued = visibleEntries(this.raw, this.marks).some((e) => e.uri === entry.uri);
      if (!stillQueued && entry.uri !== this.currentUri && this.marks.has(entryKey(entry))) {
        addMark(this.marks, entryKey(entry), -1);
      }
    }
    this.moving = false;
    this.notify();
  }

  private notify() {
    // Keep showing the requested order while the re-added tracks arrive one by one
    if (!this.moving) this.deps.onChange(this.visible());
    this.schedulePreMute();
  }

  private nextIsSkipped(): boolean {
    return this.deps.autoSkip && Boolean(this.raw[0]) && this.marks.has(entryKey(this.raw[0]));
  }

  private schedulePreMute() {
    if (this.preMuteTimer) clearTimeout(this.preMuteTimer);
    this.preMuteTimer = null;
    if (this.muteTimer || !this.nextIsSkipped()) return;
    const remaining = this.deps.remainingMs();
    if (remaining === null) return;
    this.preMuteTimer = setTimeout(() => {
      this.preMuteTimer = null;
      if (this.nextIsSkipped()) this.mute();
    }, Math.max(0, remaining - MUTE_LEAD_MS));
  }

  private mute() {
    if (this.muteTimer) clearTimeout(this.muteTimer);
    else this.deps.setMuted(true);
    this.muteTimer = setTimeout(() => this.unmute(), MAX_MUTE_MS);
  }

  private unmute() {
    if (!this.muteTimer) return;
    clearTimeout(this.muteTimer);
    this.muteTimer = null;
    this.deps.setMuted(false);
  }

  private departHead(head: SoloistParsedTrack) {
    const key = entryKey(head);
    const marked = this.marks.has(key);
    if (marked) addMark(this.marks, key, -1);
    this.departed = { uri: head.uri, marked, at: Date.now() };
  }

  private jumpTimer() {
    return setTimeout(() => {
      this.jump = null;
      this.unmute();
      this.deps.onError("Spotify did not reach that song in time.");
    }, STEP_TIMEOUT_MS);
  }

  private endJump() {
    if (this.jump) clearTimeout(this.jump.timer);
    this.jump = null;
  }

  private advanceJump(uri: string) {
    const expected = this.jump!.expected;
    this.endJump();
    if (expected[0] !== uri) {
      this.unmute();
      this.deps.onError("The Spotify queue changed before reaching that song.");
      return;
    }
    if (expected.length === 1) {
      this.unmute();
      return;
    }
    this.mute();
    this.jump = { expected: expected.slice(1), timer: this.jumpTimer() };
    if (!this.deps.send("skip_next")) {
      this.endJump();
      this.unmute();
    }
  }
}
