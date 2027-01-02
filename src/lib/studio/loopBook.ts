/** Loops that someone kept, with everything that makes them sound the same later. */
import { type Machine, readMachine } from "@/lib/studio/drumMachine";
import { KIT, VOICES } from "@/lib/studio/instrument";
import { BEATS_PER_BAR, type Loop, type LoopEvent, LOOPS, type LoopSound, MOST_EVENTS_KEPT } from "@/lib/studio/loopStation";
import { type OwnSound, readSound } from "@/lib/studio/ownSound";

export const LOOP_BOOK_KEY = "glint_loops_v1";
export const MOST_SETS = 30;
export const MAX_SET_NAME = 40;
const MOST_BEATS = 32;

export interface KeptLoop {
  beats: number;
  muted: boolean;
  events: LoopEvent[];
}
export interface LoopSet {
  id: string;
  name: string;
  /** When it was saved, in milliseconds. */
  savedAt: number;
  bpm: number;
  tidy: boolean;
  /** One for each place, and null for empty ones. */
  loops: (KeptLoop | null)[];
  drums: Machine;
  /** Only when a loop plays it, since it can have changed by then. */
  own: OwnSound | null;
}

const isObject = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null;
const inRange = (v: unknown, min: number, max: number): v is number => typeof v === "number" && v >= min && v <= max;
/** Nobody hears less than a thousandth of a beat, and it keeps the list small. */
const short = (n: number) => Math.round(n * 1000) / 1000;

export const setName = (typed: unknown) => (typeof typed === "string" ? [...typed.replace(/[\p{C}\s]+/gu, " ").trim()].slice(0, MAX_SET_NAME).join("").trim() : "");

function readHit(raw: unknown): LoopSound | null {
  if (!isObject(raw)) return null;
  const { drum, note, voice, cents, strength } = raw;
  if (drum !== undefined) {
    const id = KIT.find((d) => d.id === drum)?.id;
    return id ? { drum: id, ...(inRange(strength, 0, 1) && { strength }) } : null;
  }
  const id = VOICES.find((v) => v.id === voice)?.id;
  if (!id || !Number.isInteger(note) || !inRange(note, 0, 127) || !inRange(strength, 0, 1)) return null;
  return { note, voice: id, cents: inRange(cents, -1200, 1200) ? cents : 0, strength };
}

/** Null for anything that isn't one. */
function readLoop(raw: unknown): KeptLoop | null {
  if (!isObject(raw) || !inRange(raw.beats, BEATS_PER_BAR, MOST_BEATS) || raw.beats % BEATS_PER_BAR !== 0 || !Array.isArray(raw.events) || raw.events.length > MOST_EVENTS_KEPT) return null;
  const { beats } = raw;
  const events = raw.events.map((e): LoopEvent | null => {
    const sound = isObject(e) ? readHit(e.sound) : null;
    if (!isObject(e) || !sound || !inRange(e.at, 0, beats) || !inRange(e.length, 0, beats)) return null;
    return { sound, at: short(e.at), length: short(e.length), ...(e.exact === true && { exact: true }) };
  });
  return events.includes(null) ? null : { beats, muted: raw.muted === true, events: events as LoopEvent[] };
}

/** A damaged set is left out, and the others stay. */
export function readLoopBook(saved: unknown): LoopSet[] {
  const ids = new Set<string>();
  return (Array.isArray(saved) ? saved : []).filter(isObject).flatMap((raw): LoopSet[] => {
    const name = setName(raw.name);
    const { id, loops } = raw;
    if (!name || typeof id !== "string" || !id || ids.has(id) || ids.size >= MOST_SETS || !inRange(raw.bpm, 20, 400) || !Array.isArray(loops)) return [];
    const read = Array.from({ length: LOOPS }, (_, i) => (loops[i] ? readLoop(loops[i]) : null));
    // All of it or nothing, since half of a song would only be puzzling
    if (read.some((loop, i) => !loop && loops[i]) || read.every((loop) => !loop)) return [];
    ids.add(id);
    return [{ id, name, savedAt: inRange(raw.savedAt, 0, 8.64e15) ? raw.savedAt : 0, bpm: raw.bpm, tidy: raw.tidy !== false, loops: read, drums: readMachine(raw.drums), own: isObject(raw.own) ? readSound(raw.own) : null }];
  });
}

/** What to keep of the loops. Null when nothing plays in them. */
export function toSet(name: string, loops: readonly Loop[], more: { bpm: number; tidy: boolean; drums: Machine; own: OwnSound; now: number; id: string }): LoopSet | null {
  const plays = ({ state }: Loop) => state === "playing" || state === "muted";
  // Later they all begin together, so where each one is in the longest one goes into its notes
  const longest = loops.filter(plays).reduce<Loop | null>((a, b) => (a && a.beats >= b.beats ? a : b), null);
  const kept = loops.map((loop) => {
    if (!longest || !plays(loop)) return null;
    const { beats, events, state, start } = loop;
    return { beats, muted: state === "muted", events: events.map((e) => ({ ...e, at: (((e.at + start - longest.start) % beats) + beats) % beats })) };
  });
  const own = kept.some((loop) => loop?.events.some(({ sound }) => "voice" in sound && sound.voice === "own"));
  const { bpm, tidy, drums, now, id } = more;
  // The same as after reading it again
  return readLoopBook([{ id, name, savedAt: now, bpm: short(bpm), tidy, loops: kept, drums, own: own ? more.own : null }])[0] ?? null;
}

/** "Loops 3", for the first number that isn't taken. */
export function nextName(sets: readonly LoopSet[]): string {
  for (let i = 1; ; i++) if (!sets.some((s) => s.name === `Loops ${i}`)) return `Loops ${i}`;
}

/** What a backup has and this device doesn't. */
export const mergeLoops = (ours: readonly LoopSet[], theirs: readonly LoopSet[]): LoopSet[] => [...ours, ...theirs.filter((t) => !ours.some((o) => o.id === t.id))].slice(0, MOST_SETS);
