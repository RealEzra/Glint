/** The sound that someone makes for Keys themselves. Only its settings are here; `ownSynth.ts` plays them. */
import { type KnobRange } from "@/lib/studio/dsp";

export const WAVES = [
  { id: "sawtooth", name: "Saw" },
  { id: "square", name: "Square" },
  { id: "triangle", name: "Triangle" },
  { id: "sine", name: "Sine" },
] as const;
export type Wave = (typeof WAVES)[number]["id"];

export const FILTERS = [
  { id: "lowpass", name: "Low pass", title: "Keeps what's below the cutoff" },
  { id: "bandpass", name: "Band pass", title: "Keeps what's around the cutoff" },
  { id: "highpass", name: "High pass", title: "Keeps what's above the cutoff" },
] as const;
export type FilterKind = (typeof FILTERS)[number]["id"];

/** How many beats one wobble or one echo takes. */
export const SOUND_BEATS = [
  { beats: 1, name: "1/4" },
  { beats: 0.75, name: "1/8 dotted" },
  { beats: 0.5, name: "1/8" },
  { beats: 0.25, name: "1/16" },
] as const;
export type SoundBeats = (typeof SOUND_BEATS)[number]["beats"];

/** The lowest and highest value of everything that's a number. */
export const LIMITS = {
  /** How much of the second wave there is. At 1, only that one is left. */
  blend: [0, 1],
  /** How far apart the two waves are, in cents. */
  apart: [0, 60],
  /** In seconds. */
  attack: [0.002, 2],
  decay: [0.03, 3],
  /** How loud a held key stays. */
  sustain: [0, 1],
  release: [0.02, 3],
  /** In hertz. */
  cutoff: [60, 18000],
  /** In decibels. */
  resonance: [0, 20],
  /** How far each note opens the filter at its start, in octaves. */
  sweep: [0, 5],
  wobble: [0, 1],
  /** Seconds from one note to the next. */
  glide: [0, 0.6],
  drive: [0, 1],
  echo: [0, 1],
  reverb: [0, 1],
} as const;
export type Amount = keyof typeof LIMITS;
type Amounts = Record<Amount, number>;

const STEPS: Partial<Record<Amount, Pick<KnobRange, "step" | "multiply">>> = {
  apart: { step: 1 },
  attack: { step: 0.001, multiply: true },
  decay: { step: 0.01, multiply: true },
  release: { step: 0.01, multiply: true },
  cutoff: { step: 1, multiply: true },
  resonance: { step: 0.1 },
  sweep: { step: 0.1 },
};
/** How a knob turns each of them, on the screen and on hardware. */
export const rangeOf = (name: Amount): KnobRange => ({ min: LIMITS[name][0], max: LIMITS[name][1], step: 0.01, ...STEPS[name] });

export interface OwnSound extends Amounts {
  wave: Wave;
  second: Wave;
  /** The second wave is an octave lower or higher. */
  octave: -1 | 0 | 1;
  filter: FilterKind;
  wobbleBeats: SoundBeats;
  echoBeats: SoundBeats;
}

const PLAIN: OwnSound = {
  wave: "sawtooth", second: "sawtooth", octave: 0, blend: 0.5, apart: 14, attack: 0.01, decay: 0.5, sustain: 0.6, release: 0.3,
  filter: "lowpass", cutoff: 2200, resonance: 4, sweep: 1, wobble: 0, wobbleBeats: 0.5, glide: 0, drive: 0, echo: 0, echoBeats: 0.75, reverb: 0.15,
};

export const SOUNDS: readonly { name: string; sound: OwnSound }[] = [
  { name: "Warm saw", sound: PLAIN },
  { name: "Soft pad", sound: { ...PLAIN, second: "triangle", apart: 18, attack: 0.7, decay: 1.5, sustain: 0.8, release: 1.6, cutoff: 1100, resonance: 2, sweep: 0.5, reverb: 0.5 } },
  { name: "Pluck", sound: { ...PLAIN, second: "square", apart: 8, attack: 0.002, decay: 0.28, sustain: 0, release: 0.25, cutoff: 500, resonance: 7, sweep: 3.5, echo: 0.35, reverb: 0.2 } },
  { name: "Deep bass", sound: { ...PLAIN, wave: "sine", second: "square", octave: -1, blend: 0.3, apart: 0, attack: 0.004, decay: 0.4, sustain: 0.7, release: 0.12, cutoff: 420, resonance: 3, sweep: 1.5, drive: 0.35, reverb: 0 } },
  { name: "Wobble", sound: { ...PLAIN, second: "square", octave: -1, attack: 0.005, sustain: 0.9, release: 0.1, cutoff: 480, resonance: 11, sweep: 0, wobble: 0.8, drive: 0.4, reverb: 0.05 } },
  { name: "Glass", sound: { ...PLAIN, wave: "sine", second: "sine", octave: 1, blend: 0.35, apart: 5, attack: 0.003, decay: 1.4, sustain: 0.1, release: 1.2, cutoff: 9000, resonance: 0, sweep: 0, echo: 0.3, reverb: 0.5 } },
  { name: "Solo", sound: { ...PLAIN, wave: "square", apart: 10, sustain: 0.85, release: 0.18, cutoff: 3200, resonance: 5, glide: 0.09, drive: 0.25, echo: 0.3, reverb: 0.2 } },
];
export const USUAL_SOUND = SOUNDS[0].sound;

/** A sound that someone kept. */
export interface KeptSound {
  name: string;
  sound: OwnSound;
}
export const MOST_KEPT = 24;
export const MAX_SOUND_NAME = 24;

const isObject = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null;
const pick = <T,>(options: readonly T[], saved: unknown, usual: T): T => (options.includes(saved as T) ? (saved as T) : usual);

/** Reads a saved sound. What makes no sense is as in the first one. */
export function readSound(saved: unknown): OwnSound {
  const raw = isObject(saved) ? saved : {};
  const sound: OwnSound = {
    ...USUAL_SOUND,
    wave: pick(WAVES.map((w) => w.id), raw.wave, USUAL_SOUND.wave),
    second: pick(WAVES.map((w) => w.id), raw.second, USUAL_SOUND.second),
    octave: pick([-1, 0, 1] as const, raw.octave, USUAL_SOUND.octave),
    filter: pick(FILTERS.map((f) => f.id), raw.filter, USUAL_SOUND.filter),
    wobbleBeats: pick(SOUND_BEATS.map((b) => b.beats), raw.wobbleBeats, USUAL_SOUND.wobbleBeats),
    echoBeats: pick(SOUND_BEATS.map((b) => b.beats), raw.echoBeats, USUAL_SOUND.echoBeats),
  };
  for (const name of Object.keys(LIMITS) as (keyof typeof LIMITS)[]) {
    const value = raw[name];
    const [min, max] = LIMITS[name];
    if (typeof value === "number" && value >= min && value <= max) sound[name] = value;
  }
  return sound;
}

export const soundName = (typed: unknown) => (typeof typed === "string" ? [...typed.replace(/[\p{C}\s]+/gu, " ").trim()].slice(0, MAX_SOUND_NAME).join("").trim() : "");

export function readKept(saved: unknown): KeptSound[] {
  const names = new Set<string>();
  return (Array.isArray(saved) ? saved : []).filter(isObject).flatMap((kept) => {
    const name = soundName(kept.name);
    if (!name || names.has(name) || names.size >= MOST_KEPT) return [];
    names.add(name);
    return [{ name, sound: readSound(kept.sound) }];
  });
}

/** The newest first. One with the same name is replaced. Null when there's no room. */
export function keepSound(kept: readonly KeptSound[], typed: string, sound: OwnSound): KeptSound[] | null {
  const name = soundName(typed);
  const rest = kept.filter((k) => k.name !== name);
  return name && rest.length < MOST_KEPT ? [{ name, sound: { ...sound } }, ...rest] : null;
}

export const isSameSound = (a: OwnSound, b: OwnSound) => (Object.keys(USUAL_SOUND) as (keyof OwnSound)[]).every((name) => a[name] === b[name]);

const [LOWEST, HIGHEST] = LIMITS.cutoff;
/** Where a cutoff is on the way from the lowest to the highest, from 0 to 1. Each octave is as wide as the others. */
export const cutoffPart = (hertz: number) => Math.log(hertz / LOWEST) / Math.log(HIGHEST / LOWEST);
export const cutoffAt = (part: number) => Math.round(LOWEST * (HIGHEST / LOWEST) ** Math.min(1, Math.max(0, part)));

/** How loud the filter lets a frequency through, in decibels. */
export function filterGain({ filter, cutoff, resonance }: Pick<OwnSound, "filter" | "cutoff" | "resonance">, hertz: number): number {
  const w = hertz / cutoff;
  const q = filterQ({ filter, resonance });
  const sharp = filter === "bandpass" ? q : 10 ** (q / 20);
  const through = filter === "lowpass" ? 1 : filter === "highpass" ? w * w : w / sharp;
  return 20 * Math.log10(Math.max(1e-6, through / Math.hypot(1 - w * w, w / sharp)));
}

/** Browsers count the Q of a band in another way than that of the other two. */
export const filterQ = ({ filter, resonance }: Pick<OwnSound, "filter" | "resonance">) => (filter === "bandpass" ? 0.5 + resonance * 0.4 : resonance);

/** What the curve of the filter looks like, as an SVG path in a square of 100. */
export function filterPath(sound: Pick<OwnSound, "filter" | "cutoff" | "resonance">): string {
  return Array.from({ length: 101 }, (_, x) => {
    const y = 40 - filterGain(sound, LOWEST * (HIGHEST / LOWEST) ** (x / 100)) * 1.8;
    return `${x ? "L" : "M"}${x} ${Math.min(101, Math.max(2, y)).toFixed(1)}`;
  }).join("");
}

/** How a note rises and falls, as an SVG path that's 100 wide and 30 high. Times are stretched, so short ones can be seen. */
export function envelopePath({ attack, decay, sustain, release }: Pick<OwnSound, "attack" | "decay" | "sustain" | "release">): string {
  const wide = (seconds: number, most: number) => 2 + 26 * Math.sqrt(seconds / most);
  const up = wide(attack, LIMITS.attack[1]);
  const down = up + wide(decay, LIMITS.decay[1]);
  const held = down + 14;
  const y = 29 - 27 * sustain;
  return `M0 29L${up.toFixed(1)} 2Q${(up + (down - up) * 0.25).toFixed(1)} ${y.toFixed(1)} ${down.toFixed(1)} ${y.toFixed(1)}H${held.toFixed(1)}Q${(held + wide(release, LIMITS.release[1]) * 0.25).toFixed(1)} 29 ${(held + wide(release, LIMITS.release[1])).toFixed(1)} 29`;
}
