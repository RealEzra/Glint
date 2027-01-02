import { DEFAULT_MACHINE, type Machine, readMachine } from "@/lib/studio/drumMachine";
import { DEFAULT_GATE, type Gate, readGate } from "@/lib/local/gate";
import { PAD_BEATS, type PadBeats } from "@/lib/local/padBoard";
import { ARP_ORDERS, ARP_STEPS, type ArpBeats, type ArpOrder } from "@/lib/studio/arpeggio";
import { LOOP_BARS, type LoopBars } from "@/lib/studio/loopStation";
import { type Voice, VOICES } from "@/lib/studio/instrument";
import { type KeptSound, type OwnSound, readKept, readSound, USUAL_SOUND } from "@/lib/studio/ownSound";

/** The tools in the Studio and the order they stand in. */
export interface StudioTool {
  id: ToolId;
  name: string;
  desc: string;
  /**
   * "samples" needs the sound itself, which Android doesn't hand out. "local" changes the sound, which only works for
   * songs that Glint plays itself. "own" makes its own sound, on a computer.
   */
  needs?: "samples" | "local" | "own";
  /** How wide it likes to be. Tools in a row share what's left. */
  width: number;
}

export type ToolId = "vu" | "loudness" | "spectrum" | "compressor" | "remix" | "keys" | "gate" | "conduct" | "bars" | "tape" | "scope" | "stereo" | "tempo" | "spectrogram";

export const TOOLS: readonly StudioTool[] = [
  { id: "vu", name: "VU meters", desc: "Two needles that swing with the music", needs: "samples", width: 460 },
  { id: "loudness", name: "Loudness", desc: "Measured the way streaming services do", needs: "samples", width: 420 },
  { id: "spectrum", name: "Spectrum", desc: "How loud the lows and highs are", width: 760 },
  { id: "compressor", name: "Compressor", desc: "Evens out loud and quiet parts", needs: "local", width: 640 },
  { id: "remix", name: "Remix", desc: "Play pieces of the song yourself", needs: "local", width: 420 },
  { id: "keys", name: "Keys", desc: "A piano, drums and loops, with a song or without", needs: "own", width: 560 },
  { id: "gate", name: "Step gate", desc: "Draw a rhythm into the song", needs: "local", width: 460 },
  { id: "conduct", name: "Conduct", desc: "Wave or tap, and the song follows your pace", needs: "local", width: 360 },
  { id: "bars", name: "Bar shuffle", desc: "Deal the song anew, bar by bar", needs: "local", width: 560 },
  { id: "tape", name: "Tape deck", desc: "A cassette that winds as the song plays", width: 400 },
  { id: "stereo", name: "Stereo", desc: "How wide the sound is", needs: "samples", width: 260 },
  { id: "tempo", name: "Tempo", desc: "A metronome that follows the song or your taps", width: 260 },
  { id: "scope", name: "Oscilloscope", desc: "The shape of the sound", needs: "samples", width: 360 },
  { id: "spectrogram", name: "Spectrogram", desc: "The last seconds of sound, painted", needs: "samples", width: 460 },
];

export const DEFAULT_RACK: ToolId[] = TOOLS.map((t) => t.id);

export type TapeLook = "deck" | "boombox";
export type ScopeView = "wave" | "xy";
export const VU_REFERENCES = [-18, -14, -10] as const;
export const SWEEPS_MS = [5, 10, 25, 50] as const;

export interface StudioSettings {
  rack: ToolId[];
  tapeLook: TapeLook;
  /** The level that reads 0 VU, in dBFS. */
  vuReference: (typeof VU_REFERENCES)[number];
  /** How much time fits on the oscilloscope. */
  sweepMs: (typeof SWEEPS_MS)[number];
  /** "xy" draws the left side against the right one. */
  scopeView: ScopeView;
  /** The needles are lit by warm tubes. Someone found out how. */
  tubes: boolean;
  /** How many beats of the song one pad holds. */
  padBeats: PadBeats;
  padsRepeat: boolean;
  padsBackwards: boolean;
  padsOnBeat: boolean;
  keysVoice: Voice;
  /** How "Your sound" is set, and the ones that were kept. */
  keysOwn: OwnSound;
  keysKept: KeptSound[];
  /** The octave of the first key. 4 has the C in the middle. */
  keysOctave: (typeof OCTAVES)[number];
  /** Keys sound this many half steps higher. */
  keysTranspose: number;
  /** From 0 to 1. */
  keysLevel: number;
  /** Keys that don't fit the song play the nearest one that does. */
  keysFit: boolean;
  /** How held keys are played one after another, or null for all at once. */
  keysArp: ArpOrder | null;
  keysArpBeats: ArpBeats;
  /** Beats per minute of loops, drums and arpeggios, or null to follow the song. */
  keysTempo: number | null;
  /** A metronome, which also counts in. */
  keysClick: boolean;
  keysLoopBars: LoopBars | null;
  keysDrums: Machine;
  keysDrumsOpen: boolean;
  /** Whether a recording has the song in it, too. */
  keysWithSong: boolean;
  /** Drums go on until they're pressed again. */
  drumsStay: boolean;
  /** The last rhythm of the step gate. */
  gate: Gate;
}

export const MOST_TRANSPOSE = 12;
export const MIN_TEMPO = 40;
export const MAX_TEMPO = 240;
export const OCTAVES = [2, 3, 4, 5, 6] as const;

export const DEFAULT_STUDIO: StudioSettings = { rack: DEFAULT_RACK, tapeLook: "deck", vuReference: -10, sweepMs: 25, scopeView: "wave", tubes: false, padBeats: 1, padsRepeat: false, padsBackwards: false, padsOnBeat: true, keysVoice: "piano", keysOwn: USUAL_SOUND, keysKept: [], keysOctave: 4, keysTranspose: 0, keysLevel: 0.7, keysFit: false, keysArp: null, keysArpBeats: 0.5, keysTempo: null, keysClick: false, keysLoopBars: null, keysDrums: DEFAULT_MACHINE, keysDrumsOpen: false, keysWithSong: false, drumsStay: false, gate: DEFAULT_GATE };

const oneOf = <T,>(options: readonly T[], saved: unknown, usual: T): T => (options.includes(saved as T) ? (saved as T) : usual);

/** Reads what was saved, and leaves out whatever makes no sense. An empty rack is fine. */
export function readStudio(saved: string | null): StudioSettings {
  let raw: Partial<Record<keyof StudioSettings, unknown>> = {};
  try {
    raw = (saved && JSON.parse(saved)) || {};
  } catch {
    // Starts over
  }
  return {
    rack: Array.isArray(raw.rack) ? [...new Set(raw.rack)].filter((id): id is ToolId => DEFAULT_RACK.includes(id)) : DEFAULT_RACK,
    tapeLook: oneOf(["deck", "boombox"], raw.tapeLook, DEFAULT_STUDIO.tapeLook),
    vuReference: oneOf(VU_REFERENCES, raw.vuReference, DEFAULT_STUDIO.vuReference),
    sweepMs: oneOf(SWEEPS_MS, raw.sweepMs, DEFAULT_STUDIO.sweepMs),
    scopeView: oneOf(["wave", "xy"], raw.scopeView, DEFAULT_STUDIO.scopeView),
    tubes: raw.tubes === true,
    padBeats: oneOf(PAD_BEATS, raw.padBeats, DEFAULT_STUDIO.padBeats),
    padsRepeat: raw.padsRepeat === true,
    padsBackwards: raw.padsBackwards === true,
    padsOnBeat: raw.padsOnBeat !== false,
    keysVoice: oneOf(VOICES.map((v) => v.id), raw.keysVoice, DEFAULT_STUDIO.keysVoice),
    keysOwn: readSound(raw.keysOwn),
    keysKept: readKept(raw.keysKept),
    keysOctave: oneOf(OCTAVES, raw.keysOctave, DEFAULT_STUDIO.keysOctave),
    keysTranspose: Number.isInteger(raw.keysTranspose) && Math.abs(raw.keysTranspose as number) <= MOST_TRANSPOSE ? (raw.keysTranspose as number) : 0,
    keysLevel: typeof raw.keysLevel === "number" && raw.keysLevel >= 0 && raw.keysLevel <= 1 ? raw.keysLevel : DEFAULT_STUDIO.keysLevel,
    keysFit: raw.keysFit === true,
    keysArp: oneOf([null, ...ARP_ORDERS.map((o) => o.id)], raw.keysArp, null),
    keysArpBeats: oneOf(ARP_STEPS.map((s) => s.beats), raw.keysArpBeats, DEFAULT_STUDIO.keysArpBeats),
    keysTempo: typeof raw.keysTempo === "number" && raw.keysTempo >= MIN_TEMPO && raw.keysTempo <= MAX_TEMPO ? raw.keysTempo : null,
    keysClick: raw.keysClick === true,
    keysLoopBars: oneOf([null, ...LOOP_BARS], raw.keysLoopBars, null),
    keysDrums: readMachine(raw.keysDrums),
    keysDrumsOpen: raw.keysDrumsOpen === true,
    keysWithSong: raw.keysWithSong === true,
    drumsStay: raw.drumsStay === true,
    gate: readGate(raw.gate) ?? DEFAULT_GATE,
  };
}

/** Puts a tool right before or after another one. */
export function placeTool(rack: ToolId[], id: ToolId, next: ToolId, after: boolean): ToolId[] {
  if (id === next || !rack.includes(next)) return rack;
  const rest = rack.filter((t) => t !== id);
  rest.splice(rest.indexOf(next) + (after ? 1 : 0), 0, id);
  return rest;
}

/** Moves a tool one place among the ones that are shown. Hidden tools keep their place. */
export function moveTool(rack: ToolId[], shown: ToolId[], id: ToolId, by: -1 | 1): ToolId[] {
  const next = shown[shown.indexOf(id) + by];
  return next ? placeTool(rack, id, next, by > 0) : rack;
}
