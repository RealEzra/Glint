import { type Effects, HOLD_EFFECTS, type HoldEffect, NO_EFFECTS } from "@/lib/local/effects";
import { readGate } from "@/lib/local/gate";
import { PAD_BEATS, type PadBeats, PADS, type PadWords } from "@/lib/local/padBoard";
import { readWords } from "@/lib/lyrics/sentences";
import { readWalk } from "@/lib/local/walk";
import type { TrackRef } from "@/lib/local/playlists";

/** What can be moved while recording. The compressor is part of someone's setup and not of a remix. */
export type RemixEffects = Omit<Effects, "compressor">;

export interface RemixCut {
  /** Where the first pad starts and how long each one is, in seconds. */
  start: number;
  each: number;
  beats: PadBeats;
  /** Sentences that were on pads. */
  words?: PadWords[];
}

/** Something that changed the sound. `at` is the place in the song, in milliseconds. */
export type RemixMove = { at: number } & (
  | { fx: Partial<RemixEffects> }
  /** The effect that's held from here on, or null. While the tape is stopped the song doesn't get anywhere, so that has a time. */
  | { hold: HoldEffect | null; forMs?: number }
  | { cut: RemixCut }
  | { pad: number; repeat?: boolean; backwards?: boolean }
  /** A repeating pad ends. */
  | { up: number }
);

export interface RemixTake {
  fromMs: number;
  toMs: number;
  moves: RemixMove[];
}

/** It remembers the song like a playlist does, so it's found again after its file moves. */
export interface Remix extends TrackRef, RemixTake {
  id: string;
  name: string;
  createdAt: number;
}

/** Turning a knob makes this many changes at most: one each so many milliseconds. */
const KNOB_STEP_MS = 40;
/** Enough for minutes of wild knob turning, and still small enough to save. */
export const MOST_MOVES = 4000;

/** These are handed out a little early, so they can come exactly on time. */
type OnTime = Extract<RemixMove, { cut: RemixCut } | { pad: number } | { up: number }>;
const isOnTime = (move: RemixMove): move is OnTime => "cut" in move || "pad" in move || "up" in move;

const round = (value: number) => Math.round(value * 1000) / 1000;

function changedEffects(before: Effects, now: Effects): Partial<RemixEffects> | null {
  const keys = (Object.keys(NO_EFFECTS) as (keyof Effects)[]).filter((key) => key !== "compressor" && before[key] !== now[key]);
  if (keys.length === 0) return null;
  return Object.fromEntries(keys.map((key) => [key, typeof now[key] === "number" ? round(now[key]) : now[key]]));
}

/** Writes down what someone does to a song. */
export class RemixRecording {
  private moves: RemixMove[] = [];
  private effects: Effects;
  private fromMs: number;
  private stopped: { move: { forMs?: number }; since: number } | null = null;
  /** Something changed since it started. */
  moved = false;

  constructor(fromMs: number, now: { effects: Effects; held: HoldEffect | null; cut: RemixCut | null }) {
    this.fromMs = Math.max(0, Math.round(fromMs));
    this.effects = now.effects;
    const { compressor: _, ...fx } = now.effects;
    this.moves.push({ at: this.fromMs, fx });
    if (now.cut) this.moves.push({ at: this.fromMs, cut: now.cut });
    if (now.held) this.moves.push({ at: this.fromMs, hold: now.held });
  }

  get full() {
    return this.moves.length >= MOST_MOVES;
  }

  setEffects(at: number, effects: Effects) {
    const fx = changedEffects(this.effects, effects);
    this.effects = effects;
    if (!fx) return;
    const last = this.moves[this.moves.length - 1];
    // Not into the first one, which is how it was before anything moved
    if (this.moves.length > 1 && "fx" in last && at - last.at < KNOB_STEP_MS) Object.assign(last.fx, fx);
    else this.add({ at, fx });
    this.moved = true;
  }

  /** `clock` is the time outside of the song, in milliseconds. */
  add(move: RemixMove, clock = performance.now()) {
    if (this.full) return;
    const mine = { ...move, at: Math.max(this.fromMs, "pad" in move || "up" in move ? round(move.at) : Math.round(move.at)) };
    this.moves.push(mine);
    if ("hold" in mine) {
      if (this.stopped) this.stopped.move.forMs = Math.round(clock - this.stopped.since);
      this.stopped = mine.hold === "tape-stop" ? { move: mine, since: clock } : null;
    }
    // New pieces alone can't be heard
    if (!("cut" in move)) this.moved = true;
  }

  finish(atMs: number): RemixTake {
    // A pad that waits for the beat is written down before it's heard
    const moves = [...this.moves].sort((a, b) => a.at - b.at);
    return { fromMs: this.fromMs, toMs: Math.ceil(Math.max(atMs, moves[moves.length - 1].at + 1)), moves };
  }
}

/** How everything stands at one place of a remix. */
export interface RemixState {
  fx: Partial<RemixEffects>;
  hold: HoldEffect | null;
  cut: RemixCut | null;
}

/** Hands out the moves of a remix when their time comes. */
export class RemixReader {
  private loose: RemixMove[];
  private onTime: OnTime[];
  private take: RemixTake;
  private nextLoose = 0;
  private nextOnTime = 0;

  constructor(take: RemixTake) {
    this.take = take;
    this.onTime = take.moves.filter(isOnTime);
    this.loose = take.moves.filter((move) => !isOnTime(move));
  }

  /** What's due since the last time. Pads and their ends come up to `aheadMs` early, with the exact place in `at`. */
  due(ms: number, aheadMs: number): RemixMove[] {
    const due: RemixMove[] = [];
    while (this.nextLoose < this.loose.length && this.loose[this.nextLoose].at <= ms) due.push(this.loose[this.nextLoose++]);
    while (this.nextOnTime < this.onTime.length && this.onTime[this.nextOnTime].at <= ms + aheadMs) due.push(this.onTime[this.nextOnTime++]);
    return due;
  }

  /** Goes on from another place. Null before the remix starts, where the song is as it was. */
  jump(ms: number): RemixState | null {
    const past = (moves: RemixMove[]) => {
      const next = moves.findIndex((move) => move.at > ms);
      return next < 0 ? moves.length : next;
    };
    this.nextLoose = past(this.loose);
    this.nextOnTime = past(this.onTime);
    if (ms < this.take.fromMs) return null;
    const state: RemixState = { fx: {}, hold: null, cut: null };
    for (const move of this.take.moves) {
      if (move.at > ms) break;
      if ("fx" in move) Object.assign(state.fx, move.fx);
      else if ("hold" in move) state.hold = move.hold;
      else if ("cut" in move) state.cut = move.cut;
    }
    return state;
  }
}

/** Whether a song went somewhere else in the last moment, instead of just playing on. It can stand still or be slow. */
export const jumped = (beforeMs: number, nowMs: number, passedMs: number, rate: number) =>
  nowMs < beforeMs - 150 || nowMs > beforeMs + passedMs * Math.max(1, rate) + 600;

/** "Remix 3", with the first number that's higher than all others of the song. */
export function nextName(names: string[]): string {
  const used = names.map((name) => Number(/^Remix (\d+)$/.exec(name)?.[1] ?? 0));
  return `Remix ${Math.max(0, ...used) + 1}`;
}

export interface RemixPicture {
  /** Where pads are heard and effects are held, from 0 to 1. */
  pads: { from: number; to: number }[];
  holds: { from: number; to: number }[];
  /** How far the filter is turned, from -1 to 1. */
  filter: { at: number; value: number }[];
}

/** What a remix looks like at a glance. */
export function pictureOf({ fromMs, toMs, moves }: RemixTake): RemixPicture {
  const place = (ms: number) => Math.min(1, Math.max(0, (ms - fromMs) / (toMs - fromMs)));
  const picture: RemixPicture = { pads: [], holds: [], filter: [] };
  let each = 0;
  let pad: { from: number; to: number } | null = null;
  let hold: { from: number; to: number } | null = null;
  for (const move of moves) {
    if ("cut" in move) each = move.cut.each * 1000;
    else if ("pad" in move) {
      if (pad) pad.to = Math.min(pad.to, place(move.at));
      pad = { from: place(move.at), to: move.repeat ? 1 : place(move.at + each) };
      picture.pads.push(pad);
    } else if ("up" in move) {
      if (pad) pad.to = Math.min(pad.to, place(move.at));
    } else if ("hold" in move) {
      if (hold) hold.to = place(move.at);
      hold = move.hold ? { from: place(move.at), to: 1 } : null;
      if (hold) picture.holds.push(hold);
    } else if (move.fx.filter !== undefined) picture.filter.push({ at: place(move.at), value: move.fx.filter });
  }
  return picture;
}

/* ---- Reading what was saved ---- */

const text = (v: unknown) => (typeof v === "string" ? v : "");
const isNumber = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v);
const whole = (v: unknown) => (isNumber(v) ? Math.max(0, Math.round(v)) : 0);
const isObject = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);

const RANGES: { [K in keyof RemixEffects as RemixEffects[K] extends number ? K : never]: [min: number, max: number] } = {
  filter: [-1, 1], resonance: [0, 1], pitch: [-12, 12], tempo: [0.25, 4], reverb: [0, 1], echo: [0, 1], warmth: [0, 1], orbit: [0, 1], radio: [0, 1], lessVocals: [0, 1],
};

function readEffects(saved: Record<string, unknown>): Partial<RemixEffects> {
  const fx: Partial<RemixEffects> = {};
  for (const [key, [min, max]] of Object.entries(RANGES) as [keyof typeof RANGES, [number, number]][]) {
    const value = saved[key];
    if (isNumber(value)) fx[key] = Math.min(max, Math.max(min, value));
  }
  for (const key of ["pitchFollowsSpeed", "cutBass", "cutVoice", "cutTreble"] as const) {
    const value = saved[key];
    if (typeof value === "boolean") fx[key] = value;
  }
  if (saved.gate === null) fx.gate = null;
  const gate = readGate(saved.gate);
  if (gate) fx.gate = gate;
  if (saved.walk === null) fx.walk = null;
  const walk = readWalk(saved.walk);
  if (walk) fx.walk = walk;
  return fx;
}

const isPad = (v: unknown): v is number => Number.isInteger(v) && (v as number) >= 0 && (v as number) < PADS;

function readMove(m: unknown): RemixMove[] {
  if (!isObject(m) || !isNumber(m.at) || m.at < 0) return [];
  const { at } = m;
  if (isObject(m.fx)) return [{ at, fx: readEffects(m.fx) }];
  if (m.hold === null) return [{ at, hold: null }];
  const held = m.hold === "loop" ? ({ id: "loop" } as const) : HOLD_EFFECTS.find((effect) => effect.id === m.hold);
  if (held) return [{ at, hold: held.id, ...(isNumber(m.forMs) && m.forMs >= 0 && { forMs: m.forMs }) }];
  if (isPad(m.pad)) return [{ at, pad: m.pad, ...(m.repeat === true && { repeat: true }), ...(m.backwards === true && { backwards: true }) }];
  if (isPad(m.up)) return [{ at, up: m.up }];
  if (isObject(m.cut)) {
    const { start, each } = m.cut;
    const beats = PAD_BEATS.find((b) => b === (m.cut as Record<string, unknown>).beats);
    if (isNumber(start) && start >= 0 && isNumber(each) && each > 0.05 && each < 5 && beats) {
      const words = (Array.isArray(m.cut.words) ? m.cut.words : []).slice(0, PADS).flatMap((w: unknown): PadWords[] => {
        const pieces = isObject(w) && isPad(w.pad) && readWords(w.pieces);
        return pieces ? [{ pad: w.pad as number, text: text(w.text), pieces, onBeat: w.onBeat === true }] : [];
      });
      return [{ at, cut: { start, each, beats, ...(words.length > 0 && { words }) } }];
    }
  }
  return [];
}

/** Reads saved remixes and leaves out damaged ones. */
export function readRemixes(saved: unknown): Remix[] {
  if (!Array.isArray(saved)) return [];
  const ids = new Set<string>();
  return saved.flatMap((r: unknown) => {
    if (!isObject(r) || !text(r.id) || !text(r.path) || ids.has(text(r.id)) || !Array.isArray(r.moves)) return [];
    const moves = r.moves.slice(0, MOST_MOVES).flatMap(readMove).sort((a, b) => a.at - b.at);
    const [fromMs, toMs] = [whole(r.fromMs), whole(r.toMs)];
    if (moves.length === 0 || toMs <= fromMs) return [];
    ids.add(text(r.id));
    return [{
      id: text(r.id), name: text(r.name) || "Remix", createdAt: whole(r.createdAt),
      path: text(r.path), title: text(r.title), artist: text(r.artist), album: text(r.album), durationMs: whole(r.durationMs),
      fromMs, toMs, moves,
    }];
  });
}

/** Adds remixes from a backup. What's already here stays as it is. */
export function mergeRemixes(current: Remix[], saved: Remix[]): Remix[] {
  const known = new Set(current.map((r) => r.id));
  const added = saved.filter((r) => !known.has(r.id));
  return added.length > 0 ? [...current, ...added].sort((a, b) => b.createdAt - a.createdAt) : current;
}
