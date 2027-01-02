import type { Gate } from "@/lib/local/gate";
import type { Walk } from "@/lib/local/walk";

/** Effects for songs that Glint plays itself. Everything is off at 0. */
export interface Effects {
  /** The DJ filter, from -1 to 1. Left takes away the highs, right takes away the lows. */
  filter: number;
  /** How much the filter rings at its edge, from 0 to 1. */
  resonance: number;
  /** Higher or lower without changing the speed, in half steps from -12 to 12. */
  pitch: number;
  /** A record's pitch follows its speed. */
  pitchFollowsSpeed: boolean;
  /** Times the playback speed, for moods such as Nightcore. */
  tempo: number;
  reverb: number;
  echo: number;
  /** Tape-like distortion. */
  warmth: number;
  /** Moves the song around your head. */
  orbit: number;
  /** A small old speaker. */
  radio: number;
  /** Takes away what's in the middle of the stereo sound, which is mostly the singer. */
  lessVocals: number;
  /** Takes out one part of the song completely. */
  cutBass: boolean;
  cutVoice: boolean;
  cutTreble: boolean;
  /** Opens and closes the song in a rhythm. */
  gate: Gate | null;
  /** Hears the song from somewhere on a map. */
  walk: Walk | null;
  compressor: CompressorSettings;
}

export interface CompressorSettings {
  on: boolean;
  /** Decibels, from -60 to 0. */
  threshold: number;
  ratio: number;
  knee: number;
  /** Seconds. */
  attack: number;
  release: number;
  /** Decibels added afterwards. */
  makeup: number;
}

export const DEFAULT_COMPRESSOR: CompressorSettings = { on: false, threshold: -24, ratio: 4, knee: 12, attack: 0.01, release: 0.2, makeup: 0 };

export const NO_EFFECTS: Effects = {
  filter: 0, resonance: 0.2, pitch: 0, pitchFollowsSpeed: false, tempo: 1, reverb: 0, echo: 0, warmth: 0, orbit: 0, radio: 0, lessVocals: 0, cutBass: false, cutVoice: false, cutTreble: false, gate: null, walk: null,
  compressor: DEFAULT_COMPRESSOR,
};

/** Keys 8 to 0. Tap one to keep it out, or hold it to take it out for a moment. */
export const CUTS = [
  { id: "cutBass", label: "Bass", key: "8" },
  { id: "cutVoice", label: "Voice", key: "9" },
  { id: "cutTreble", label: "Treble", key: "0" },
] as const satisfies { id: keyof Effects; label: string; key: string }[];
export type CutId = (typeof CUTS)[number]["id"];

export const HOLD_EFFECTS = [
  { id: "underwater", label: "Underwater" },
  { id: "next-room", label: "Next room" },
  { id: "echo-out", label: "Echo out" },
  { id: "stutter", label: "Stutter" },
  { id: "tape-stop", label: "Tape stop" },
  { id: "build-up", label: "Build-up" },
  { id: "rewind", label: "Rewind" },
] as const;

/** An effect that only lasts while a button is held. "loop" is the Car Thing's, and has no button here. */
export type HoldEffect = (typeof HOLD_EFFECTS)[number]["id"] | "loop";

export const MOODS: { id: string; label: string; effects: Partial<Effects> }[] = [
  { id: "slowed", label: "Slowed + reverb", effects: { tempo: 0.85, pitchFollowsSpeed: true, reverb: 0.45 } },
  { id: "nightcore", label: "Nightcore", effects: { tempo: 1.25, pitchFollowsSpeed: true } },
  { id: "lofi", label: "Lo-fi", effects: { filter: -0.35, warmth: 0.5, reverb: 0.12, tempo: 0.95, pitchFollowsSpeed: true } },
  { id: "8d", label: "8D", effects: { orbit: 1, reverb: 0.25 } },
  { id: "radio", label: "Old radio", effects: { radio: 1, warmth: 0.35 } },
];

const MIN_CUTOFF = 80;
export const OPEN_LOW_PASS = 20_000;
export const OPEN_HIGH_PASS = 10;
const MAX_HIGH_PASS = 8_000;

/** Where both halves of the DJ filter cut, in hertz. Equal steps of the knob sound equally large. */
export function filterCutoffs(filter: number): { lowPass: number; highPass: number } {
  const by = Math.min(1, Math.abs(filter));
  if (by < 0.02) return { lowPass: OPEN_LOW_PASS, highPass: OPEN_HIGH_PASS };
  return filter < 0
    ? { lowPass: OPEN_LOW_PASS * (MIN_CUTOFF / OPEN_LOW_PASS) ** by, highPass: OPEN_HIGH_PASS }
    : { lowPass: OPEN_LOW_PASS, highPass: 20 * (MAX_HIGH_PASS / 20) ** by };
}

/** How much louder than the song the filter's edge can get, in decibels. More would hurt with headphones. */
const MOST_RING = 6;

/** The filter's Q in decibels, which is how much its edge stands out. */
export function filterQ(resonance: number): number {
  const q = Math.max(0, Math.min(1, resonance)) * 18;
  return q <= MOST_RING ? q : MOST_RING + (q - MOST_RING) / 2;
}

/** How much quieter the song has to be, in decibels, so filters with these Qs don't get too loud together. */
export const ringLevel = (...qs: number[]) => Math.min(0, MOST_RING - qs.reduce((sum, q) => sum + Math.max(0, q), 0));

/** Without a known tempo, beats last this long. */
const USUAL_BEAT_MS = 500;

export const beatMs = (bpm: number | null | undefined) => (bpm && bpm >= 40 && bpm <= 250 ? 60_000 / bpm : USUAL_BEAT_MS);

/** The compressor's curve: how loud something comes out, in decibels, before the makeup gain. */
export function compressedDb(db: number, { threshold, ratio, knee }: Pick<CompressorSettings, "threshold" | "ratio" | "knee">): number {
  const over = db - threshold;
  if (over <= -knee / 2) return db;
  if (over >= knee / 2) return threshold + over / ratio;
  return db + ((1 / ratio - 1) * (over + knee / 2) ** 2) / (2 * knee);
}

/** Whether anything here changes the sound. */
export function changesSound(effects: Effects): boolean {
  const { filter, pitch, reverb, echo, warmth, orbit, radio, lessVocals, walk, gate, compressor, cutBass, cutVoice, cutTreble } = effects;
  return Math.abs(filter) >= 0.02 || [pitch, reverb, echo, warmth, orbit, radio, lessVocals, cutBass, cutVoice, cutTreble].some(Boolean) || walk !== null || gate !== null || compressor.on;
}

/** Whether any effect is on, including speed. */
export const anyEffect = (effects: Effects) => changesSound(effects) || effects.tempo !== 1;
