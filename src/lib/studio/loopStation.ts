/** Records what's played on Keys and the drums, and repeats it in time with the song. Everything here counts in beats, so loops follow any speed. */
import type { Drum, Voice } from "@/lib/studio/instrument";

export const LOOPS = 4;
export const BEATS_PER_BAR = 4;
/** A loop ends by itself after this. */
const MOST_BARS = 8;
/** Someone who ends a loop this soon after a bar line, in bars, meant that line. */
const LATE_BARS = 0.35;
/** Tidy loops have their notes on sixteenths. */
const TIDY = 0.25;
/** More would be a stuck key. */
const MOST_EVENTS = 400;
const SHORTEST = 0.1;

export type LoopSound = { drum: Drum } | { note: number; voice: Voice; cents: number; strength: number };
export interface LoopEvent {
  sound: LoopSound;
  /** In beats from the loop's start. */
  at: number;
  /** How long a note is held. */
  length: number;
}
/** "ready" waits for the first note, which is where the loop starts. */
export type LoopState = "empty" | "ready" | "recording" | "playing" | "muted";
export interface Loop {
  state: LoopState;
  start: number;
  beats: number;
  events: LoopEvent[];
}

const EMPTY: Loop = { state: "empty", start: 0, beats: 0, events: [] };
const mod = (n: number, by: number) => ((n % by) + by) % by;

/** How long a loop is when it's ended now: whole bars, at least one. */
export const loopBeats = (played: number): number => Math.min(MOST_BARS, Math.max(1, Math.ceil(played / BEATS_PER_BAR - LATE_BARS))) * BEATS_PER_BAR;

/** What a loop plays between two moments, and when. */
export function eventsBetween({ start, beats, events }: Loop, from: number, to: number, tidy: boolean): { event: LoopEvent; at: number }[] {
  return events.flatMap((event) => {
    const at = start + (tidy ? Math.round(event.at / TIDY) * TIDY : event.at);
    const found: { event: LoopEvent; at: number }[] = [];
    for (let k = Math.ceil((from - at) / beats - 1e-9); at + k * beats < to - 1e-9; k++) found.push({ event, at: at + k * beats });
    return found;
  });
}

/** Counts beats without ever going back, and keeps them on the song's own beat. */
export class BeatClock {
  beats = 0;
  private before: number | null = null;
  private source: unknown = null;

  /**
   * `now` is a time in seconds from `source`, the song or the instrument. `beatAt` is a time at which the song has a
   * beat, or null when nobody knows one.
   */
  tick(source: unknown, now: number, beat: number, beatAt: number | null): number {
    const passed = this.before === null || this.source !== source ? 0 : now - this.before;
    this.before = now;
    this.source = source;
    // Someone who goes elsewhere in the song doesn't move the loops
    if (passed > 0 && passed < 1) this.beats += passed / beat;
    if (beatAt !== null) {
      const off = mod((now - beatAt) / beat - this.beats + 0.5, 1) - 0.5;
      // Little by little, except after a jump, and never so far back that something plays twice
      this.beats += off > 0 && Math.abs(off) > 0.2 ? off : off * 0.1;
    }
    return this.beats;
  }
}

export class LoopStation {
  loops: Loop[] = Array.from({ length: LOOPS }, () => EMPTY);
  tidy = true;
  onChange: () => void = () => {};
  /** Up to where everything was played. */
  private done = 0;
  private held = new Map<number, { event: LoopEvent; from: number }>();

  private set(i: number, loop: Loop) {
    this.loops = this.loops.map((l, n) => (n === i ? loop : l));
    this.onChange();
  }

  /** What's next for a loop: wait for a note, record, play, and then on and off. */
  press(i: number, now: number) {
    const loop = this.loops[i];
    switch (loop.state) {
      case "empty":
        // One at a time
        this.loops.forEach((l, n) => n !== i && (l.state === "ready" || l.state === "recording") && this.press(n, now));
        return this.set(i, { ...EMPTY, state: "ready" });
      case "ready":
        return this.set(i, EMPTY);
      case "recording":
        return this.end(i, now);
      case "playing":
        return this.set(i, { ...loop, state: "muted" });
      case "muted":
        return this.set(i, { ...loop, state: "playing" });
    }
  }

  private end(i: number, now: number) {
    const loop = this.loops[i];
    const beats = loopBeats(now - loop.start);
    for (const { event, from } of this.held.values()) event.length = Math.max(SHORTEST, now - from);
    this.held.clear();
    const events = loop.events.map((e) => ({ ...e, at: mod(e.at, beats), length: Math.min(e.length, beats) }));
    this.set(i, { ...loop, state: "playing", beats, events });
  }

  /** Returns a way to take it back. */
  clear(i: number): () => void {
    const before = this.loops[i];
    this.held.clear();
    this.set(i, EMPTY);
    return () => this.loops[i].state === "empty" && before.beats > 0 && this.set(i, before);
  }

  /** Something is heard at a beat. Notes that are held until `ended` get their length from that. */
  played(sound: LoopSound, at: number, length = 0) {
    const i = this.loops.findIndex((l) => l.state === "ready" || l.state === "recording");
    if (i < 0) return;
    const loop = this.loops[i];
    const start = loop.state === "ready" ? Math.round(at) : loop.start;
    if (loop.events.length >= MOST_EVENTS) return;
    const event: LoopEvent = { sound, at: at - start, length };
    if ("note" in sound && length === 0) {
      this.ended(sound.note, at);
      this.held.set(sound.note, { event, from: at });
    }
    const next: Loop = { ...loop, state: "recording", start, events: [...loop.events, event] };
    // While it's recorded, only its first note changes what's shown
    if (loop.state === "ready") this.set(i, next);
    else this.loops = this.loops.map((l, n) => (n === i ? next : l));
  }

  ended(note: number, at: number) {
    const held = this.held.get(note);
    this.held.delete(note);
    if (held) held.event.length = Math.max(SHORTEST, at - held.from);
  }

  /** Plays everything up to `until`. `play` also gets how many beats it is until then. */
  run(now: number, until: number, play: (event: LoopEvent, wait: number) => void) {
    const from = Math.max(now, this.done);
    this.loops.forEach((loop, i) => {
      if (loop.state === "recording" && now - loop.start >= MOST_BARS * BEATS_PER_BAR) this.end(i, now);
      if (loop.state === "playing") for (const { event, at } of eventsBetween(loop, from, until, this.tidy)) play(event, at - now);
    });
    this.done = Math.max(from, until);
  }

  /** Nothing plays until someone wants it to, but everything is kept. */
  rest() {
    this.held.clear();
    this.loops = this.loops.map((l) => (l.state === "playing" ? { ...l, state: "muted" } : l.state === "ready" || l.state === "recording" ? EMPTY : l));
  }

  /** From 0 to 1, where in the loop it is. */
  progress(i: number, now: number): number {
    const { state, start, beats } = this.loops[i];
    if (state === "recording") return Math.min(1, Math.max(0, (now - start) / (MOST_BARS * BEATS_PER_BAR)));
    return beats > 0 ? mod(now - start, beats) / beats : 0;
  }
}
