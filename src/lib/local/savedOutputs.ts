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

// Only on this device, so it isn't in backups
const KEY = "glint_outputs_v1";
/** Nobody has more headphones than this. */
const MOST_DEVICES = 24;

function read(): SavedOutputs {
  try {
    const saved = JSON.parse(localStorage.getItem(KEY) ?? "{}");
    const equalizers = Object.entries<DeviceEqualizer>(saved?.equalizers ?? {}).map(([name, e]) => [name, { on: e?.on === true, gains: readGains(e?.gains) }]);
    return { chosen: typeof saved?.chosen === "string" ? saved.chosen : null, equalizers: Object.fromEntries(equalizers) };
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
