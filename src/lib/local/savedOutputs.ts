import { keep } from "@/lib/keep";
import { readGains } from "@/lib/local/sound";

export interface DeviceEqualizer {
  on: boolean;
  gains: number[];
}

interface SavedOutputs {
  /** The device songs play through. Null for the system's. */
  chosen: string | null;
  /** By the device's name, the one used last at the end. */
  equalizers: Record<string, DeviceEqualizer>;
}

// Which device is chosen isn't in backups, because every computer has its own
const KEY = "glint_outputs_v1";
/** Nobody has more headphones than this. */
const MOST_DEVICES = 24;

export function readEqualizers(saved: unknown): Record<string, DeviceEqualizer> {
  const entries = typeof saved === "object" && saved ? Object.entries(saved as Record<string, Partial<DeviceEqualizer> | null>) : [];
  return Object.fromEntries(entries.map(([name, e]) => [name, { on: e?.on === true, gains: readGains(e?.gains as number[]) }]));
}

function read(): SavedOutputs {
  try {
    const saved = JSON.parse(localStorage.getItem(KEY) ?? "{}");
    return { chosen: typeof saved?.chosen === "string" ? saved.chosen : null, equalizers: readEqualizers(saved?.equalizers) };
  } catch {
    return { chosen: null, equalizers: {} };
  }
}

let now = read();
export const savedOutputs = (): Readonly<SavedOutputs> => now;

function save(next: SavedOutputs) {
  now = next;
  keep(KEY, JSON.stringify(now));
}

export const saveChosen = (chosen: string | null) => save({ ...now, chosen });

export function saveEqualizer(name: string, equalizer: DeviceEqualizer) {
  const { [name]: _, ...others } = now.equalizers;
  save({ ...now, equalizers: Object.fromEntries([...Object.entries(others), [name, equalizer] as const].slice(-MOST_DEVICES)) });
}
