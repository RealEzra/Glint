/** The tools in the Studio and the order they stand in. */
export interface StudioTool {
  id: ToolId;
  name: string;
  desc: string;
  /**
   * "samples" needs the sound itself, which Android doesn't hand out. "local" changes the sound, which only works for
   * songs that Glint plays itself.
   */
  needs?: "samples" | "local";
  /** How wide it likes to be. Tools in a row share what's left. */
  width: number;
}

export type ToolId = "vu" | "loudness" | "spectrum" | "compressor" | "tape" | "scope" | "stereo" | "tempo" | "spectrogram";

export const TOOLS: readonly StudioTool[] = [
  { id: "vu", name: "VU meters", desc: "Two needles that swing with the music", needs: "samples", width: 460 },
  { id: "loudness", name: "Loudness", desc: "Measured the way streaming services do", needs: "samples", width: 420 },
  { id: "spectrum", name: "Spectrum", desc: "How loud the lows and highs are", width: 760 },
  { id: "compressor", name: "Compressor", desc: "Evens out loud and quiet parts", needs: "local", width: 640 },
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
}

export const DEFAULT_STUDIO: StudioSettings = { rack: DEFAULT_RACK, tapeLook: "deck", vuReference: -10, sweepMs: 25, scopeView: "wave", tubes: false };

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
