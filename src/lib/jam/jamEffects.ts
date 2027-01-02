/** The DJ's effects, which everyone in a Jam hears. The Jam server uses this file too, so it only knows plain parts of the app. */
import { type Effects, HOLD_EFFECTS, type HoldEffect, MOODS, NO_EFFECTS } from "../local/effects";
import { readGate } from "../local/gate";

/** What makes a song louder or helps to sing along is everyone's own, and so is the walk through the rooms. */
const SHARED = [
  "filter", "resonance", "pitch", "pitchFollowsSpeed", "tempo", "reverb", "echo", "warmth", "orbit", "radio", "cutBass", "cutVoice", "cutTreble", "gate",
] as const satisfies (keyof Effects)[];
type SharedKey = (typeof SHARED)[number];

export interface SharedEffects extends Pick<Effects, SharedKey> {
  /** The mood that they started from. */
  mood: string | null;
}
export type EffectsChange = Partial<SharedEffects>;

export interface JamEffects {
  /** Only what someone changed. The rest is off. */
  on: EffectsChange;
  /** What someone holds down right now. */
  held: { by: number; effect: HoldEffect } | null;
}

export const NO_SHARED: SharedEffects = { ...(Object.fromEntries(SHARED.map((key) => [key, NO_EFFECTS[key]])) as unknown as Pick<Effects, SharedKey>), mood: null };
const KEYS = Object.keys(NO_SHARED) as (keyof SharedEffects)[];

const RANGES: Partial<Record<keyof SharedEffects, [number, number]>> = {
  filter: [-1, 1], resonance: [0, 1], pitch: [-12, 12], tempo: [0.25, 4], reverb: [0, 1], echo: [0, 1], warmth: [0, 1], orbit: [0, 1], radio: [0, 1],
};

function readOne(key: keyof SharedEffects, value: unknown): unknown {
  const range = RANGES[key];
  if (range) return typeof value === "number" && value >= range[0] && value <= range[1] ? value : undefined;
  if (key === "gate") return value === null ? null : (readGate(value) ?? undefined);
  if (key === "mood") return value === null || MOODS.some((m) => m.id === value) ? value : undefined;
  return typeof value === "boolean" ? value : undefined;
}

/** Null when anything about it is wrong, or when there's nothing in it. */
export function readEffects(value: unknown): EffectsChange | null {
  if (typeof value !== "object" || value === null) return null;
  const change: Record<string, unknown> = {};
  for (const key of KEYS) {
    const given = (value as Record<string, unknown>)[key];
    if (given === undefined) continue;
    const read = readOne(key, given);
    if (read === undefined) return null;
    change[key] = read;
  }
  return Object.keys(change).length > 0 ? (change as EffectsChange) : null;
}

export const readHold = (value: unknown): HoldEffect | null => HOLD_EFFECTS.find((effect) => effect.id === value)?.id ?? null;

/** These move the record itself, so the song is somewhere else afterwards. */
export const movesSong = (effect: HoldEffect | null | undefined) => effect === "tape-stop" || effect === "rewind";

const same = (a: unknown, b: unknown) => a === b || (typeof a === "object" && typeof b === "object" && JSON.stringify(a) === JSON.stringify(b));

/** What's different in `after`. */
export function changesIn(before: SharedEffects, after: SharedEffects): EffectsChange {
  return Object.fromEntries(KEYS.filter((key) => !same(before[key], after[key])).map((key) => [key, after[key]])) as EffectsChange;
}

/** What's on in someone's own player. */
export interface EffectsNow {
  effects: Effects;
  mood: string | null;
}

/** Two speeds that are the same after a division and back. */
const even = (tempo: number) => Math.round(tempo * 10_000) / 10_000;

/** The DJ's playback speed is heard by everyone as well, so both count as one. */
export function toSharedEffects({ effects, mood }: EffectsNow, speed: number): SharedEffects {
  const shared = Object.fromEntries((Object.keys(NO_SHARED) as (keyof SharedEffects)[]).map((key) => [key, key === "mood" ? mood : effects[key]])) as unknown as SharedEffects;
  return { ...shared, tempo: Math.max(0.25, Math.min(4, even(effects.tempo * speed))) };
}

/** `own` keeps what isn't shared. Someone with a playback speed of their own still hears the song as fast as everyone. */
export function withShared(own: Effects, { mood, ...shared }: SharedEffects, speed: number): EffectsNow {
  return { effects: { ...own, ...shared, tempo: shared.tempo / speed }, mood };
}
