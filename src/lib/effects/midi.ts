import { PATTERN_NAMES } from "@/lib/studio/drumMachine";
import { KIT } from "@/lib/studio/instrument";
import { type Amount, LIMITS } from "@/lib/studio/ownSound";
import { type CutId, CUTS, type Effects, HOLD_EFFECTS, type HoldEffect } from "@/lib/local/effects";

/** The knobs on a MIDI controller can turn these. */
export const MIDI_KNOBS = [
  { id: "filter", label: "Filter" },
  { id: "resonance", label: "Resonance" },
  { id: "reverb", label: "Reverb" },
  { id: "echo", label: "Echo" },
  { id: "warmth", label: "Warmth" },
] as const satisfies { id: keyof Effects; label: string }[];

export type MidiKnob = (typeof MIDI_KNOBS)[number]["id"];
/** What a knob can turn in Keys: everything in someone's own sound, and how loud it is. */
export type KeysKnob = Amount | "volume";
/** What a pad or key can press there. */
export const KEYS_PADS = [
  { id: "next", label: "Next sound" },
  { id: "previous", label: "Previous sound" },
  { id: "wave", label: "First wave" },
  { id: "second", label: "Second wave" },
  { id: "filter", label: "Kind of filter" },
] as const;
/** The same for its drums. */
export const DRUM_PADS = [
  ...KIT.map(({ id, name }) => ({ id: `drum-${id}` as const, label: name })),
  { id: "machine" as const, label: "Play or stop" },
  ...PATTERN_NAMES.map((name) => ({ id: `pattern-${name}` as const, label: `Pattern ${name}` })),
];
const PADS = [...KEYS_PADS, ...DRUM_PADS];
export type KeysPad = (typeof PADS)[number]["id"];
export type MidiTarget = MidiKnob | `keys-${KeysKnob}` | `press-${KeysPad}` | HoldEffect | CutId;

/** One knob, pad or key on the hardware. */
export interface MidiSource {
  type: "cc" | "note";
  /** From 0 to 15. */
  channel: number;
  number: number;
}

/** What each control in Glint listens to. */
export type MidiMap = Partial<Record<MidiTarget, MidiSource>>;

export interface MidiMessage extends MidiSource {
  /** From 0 to 127. A released key or pad has 0. */
  value: number;
}

const KEYS_KNOBS = [...Object.keys(LIMITS), "volume"].map((name) => `keys-${name}` as `keys-${KeysKnob}`);
const TARGETS: MidiTarget[] = [...MIDI_KNOBS.map((k) => k.id), ...KEYS_KNOBS, ...PADS.map((p) => `press-${p.id}` as const), ...HOLD_EFFECTS.map((e) => e.id), ...CUTS.map((c) => c.id)];
const isKnob = (target: MidiTarget): target is MidiKnob | `keys-${KeysKnob}` => target.startsWith("keys-") || MIDI_KNOBS.some((k) => k.id === target);
const same = (a: MidiSource | undefined, b: MidiSource) => a?.type === b.type && a.channel === b.channel && a.number === b.number;

/** The pitch wheel, from -1 to 1. Null for anything else. */
export function readBend(data: ArrayLike<number>): number | null {
  if (data.length < 3 || (data[0] & 0xf0) !== 0xe0) return null;
  const from = (((data[2] & 0x7f) << 7) | (data[1] & 0x7f)) - 8192;
  return from / (from < 0 ? 8192 : 8191);
}

/** The control for the sustain pedal, on every keyboard. */
export const PEDAL = 64;

/** What a target is called, for saying that it lost its control. */
export function targetName(target: MidiTarget): string {
  const pad = PADS.find((p) => target === `press-${p.id}`);
  if (pad) return pad.label;
  if (target.startsWith("keys-")) return KEYS_NAMES[target.slice(5) as KeysKnob];
  return [...MIDI_KNOBS, ...HOLD_EFFECTS, ...CUTS].find((t) => t.id === target)?.label ?? target;
}
const KEYS_NAMES: Record<KeysKnob, string> = {
  blend: "Second", apart: "Detune", glide: "Glide", drive: "Drive", cutoff: "Cutoff", resonance: "Resonance", attack: "Attack", decay: "Decay", sustain: "Sustain", release: "Release",
  sweep: "Sweep", wobble: "Wobble", echo: "Echo in Keys", reverb: "Reverb in Keys", volume: "Volume in Keys",
};

/** Reads knobs, keys and pads. Clocks, pitch wheels and the rest are null. */
export function readMidi(data: ArrayLike<number> | null | undefined): MidiMessage | null {
  if (!data || data.length < 3) return null;
  const [status, number, value] = [data[0], data[1] & 0x7f, data[2] & 0x7f];
  const channel = status & 0x0f;
  switch (status & 0xf0) {
    case 0x80:
      return { type: "note", channel, number, value: 0 };
    case 0x90:
      return { type: "note", channel, number, value };
    case 0xb0:
      // From 120 on they're messages such as "all notes off"
      return number < 120 ? { type: "cc", channel, number, value } : null;
    default:
      return null;
  }
}

/** Gives a control to `target`, or null when it doesn't fit, such as a key for a knob. */
export function learnMidi(map: MidiMap, target: MidiTarget, message: MidiMessage): MidiMap | null {
  if (isKnob(target) ? message.type !== "cc" : message.value === 0) return null;
  const { type, channel, number } = message;
  const source = { type, channel, number };
  // Each control does one thing
  const rest = Object.fromEntries(Object.entries(map).filter(([id, old]) => id !== target && !same(old, source)));
  return { ...rest, [target]: source };
}

export type MidiAction = { knob: MidiKnob; value: number } | { turn: KeysKnob; part: number } | { press: KeysPad; on: boolean; strength: number } | { hold: HoldEffect; on: boolean } | { cut: CutId; on: boolean };

const isCut = (target: MidiTarget): target is CutId => CUTS.some((c) => c.id === target);

/** What a message does, or null when nothing listens to it. */
export function midiAction(map: MidiMap, message: MidiMessage): MidiAction | null {
  const target = TARGETS.find((id) => same(map[id], message));
  if (!target) return null;
  const { type, value } = message;
  const on = type === "note" ? value > 0 : value >= 64;
  if (isCut(target)) return { cut: target, on };
  if (target.startsWith("press-")) return { press: target.slice(6) as KeysPad, on, strength: value / 127 };
  if (target.startsWith("keys-")) return { turn: target.slice(5) as KeysKnob, part: value / 127 };
  if (!isKnob(target)) return { hold: target as HoldEffect, on };
  return { knob: target as MidiKnob, value: target === "filter" ? filterValue(value) : Math.round((value / 127) * 100) / 100 };
}

/** 64 is the middle of a knob, but hardware often stops one beside it. */
function filterValue(value: number): number {
  if (Math.abs(value - 64) <= 2) return 0;
  return Math.round(((value - 64) / (value < 64 ? 64 : 63)) * 100) / 100;
}

const NOTES = ["C", "C♯", "D", "D♯", "E", "F", "F♯", "G", "G♯", "A", "A♯", "B"];

/** Most controllers only use channel 1, so it's only named when it's another one. Where there's no room, that goes on its own line. */
export const midiLabel = ({ type, number, channel }: MidiSource) =>
  (type === "cc" ? `Knob\u00a0${number}` : `Note\u00a0${NOTES[number % 12]}${Math.floor(number / 12) - 1}`) + (channel > 0 ? ` (Ch\u00a0${channel + 1})` : "");

const inRange = (value: unknown, max: number) => Number.isInteger(value) && (value as number) >= 0 && (value as number) <= max;

/** Keeps what makes sense from a saved map. */
export function readMidiMap(saved: unknown): MidiMap {
  const map: MidiMap = {};
  if (!saved || typeof saved !== "object") return map;
  for (const target of TARGETS) {
    const source = (saved as Record<string, Partial<MidiSource> | undefined>)[target];
    if (!source || (source.type !== "cc" && source.type !== "note")) continue;
    if (isKnob(target) && source.type !== "cc") continue;
    if (inRange(source.channel, 15) && inRange(source.number, 127)) {
      map[target] = { type: source.type, channel: source.channel!, number: source.number! };
    }
  }
  return map;
}
