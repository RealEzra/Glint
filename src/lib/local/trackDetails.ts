export interface TrackDetails {
  format: string;
  /** In kbit/s. */
  bitrate: number | null;
  sampleRate: number | null;
  bitDepth: number | null;
  channels: number | null;
  size: number;
  bpm: string | null;
  key: string | null;
  genre: string | null;
  year: number | null;
  label: string | null;
  isrc: string | null;
  /** The recording's ID on MusicBrainz. */
  musicBrainzId?: string | null;
  copyright: string | null;
  encoder: string | null;
  replayGain: string | null;
  credits: { role: string; names: string[] }[];
}

export type DetailRow = [label: string, value: string];

const PITCH_CLASS: Record<string, number> = {
  c: 0, "b#": 0,
  "c#": 1, db: 1,
  d: 2,
  "d#": 3, eb: 3,
  e: 4, fb: 4,
  f: 5, "e#": 5,
  "f#": 6, gb: 6,
  g: 7,
  "g#": 8, ab: 8,
  a: 9,
  "a#": 10, bb: 10,
  b: 11, cb: 11,
};

const CAMELOT_MAJOR = ["8B", "3B", "10B", "5B", "12B", "7B", "2B", "9B", "4B", "11B", "6B", "1B"] as const;
const CAMELOT_MINOR = ["5A", "12A", "7A", "2A", "9A", "4A", "11A", "6A", "1A", "8A", "3A", "10A"] as const;

const LOSSLESS_FORMATS = /\b(flac|alac|wav|wave|aiff|aif|ape|wv|wavpack|pcm)\b/i;

/** Converts a standard musical key (e.g. "C minor", "Cm", "F# major", "A", "Eb min") to its Camelot wheel code. */
export function toCamelot(key?: string | null): string | null {
  if (!key) return null;
  const cleaned = key.trim().replace(/♯/g, "#").replace(/♭/g, "b");
  const match = cleaned.match(/^([A-Ga-g][#b]?)\s*(major|maj|minor|min|m)?$/i);
  if (!match) return null;
  const pitch = PITCH_CLASS[match[1].toLowerCase()];
  if (pitch === undefined) return null;
  const mode = (match[2] ?? "").toLowerCase();
  const isMinor = mode === "m" || mode === "min" || mode === "minor";
  return isMinor ? CAMELOT_MINOR[pitch] : CAMELOT_MAJOR[pitch];
}

/** Classifies lossless tracks as "Hi-Res Lossless" or "Lossless", or null for lossy formats. */
export function audioTier(d: TrackDetails): string | null {
  if (!d.format || !LOSSLESS_FORMATS.test(d.format)) return null;
  if ((d.bitDepth !== null && d.bitDepth >= 24) || (d.sampleRate !== null && d.sampleRate > 48_000)) {
    return "Hi-Res Lossless";
  }
  return "Lossless";
}

function rows(...all: [string, string | number | null | undefined | false][]): DetailRow[] {
  return all.filter(([, value]) => value).map(([label, value]) => [label, String(value)]);
}

export function audioRows(d: TrackDetails): DetailRow[] {
  const channels = d.channels === 1 ? "Mono" : d.channels === 2 ? "Stereo" : d.channels && `${d.channels} channels`;
  return rows(
    ["Format", d.format],
    ["Quality", audioTier(d)],
    ["Bitrate", d.bitrate && `${d.bitrate} kbps`],
    ["Sample rate", d.sampleRate && `${d.sampleRate / 1000} kHz`],
    ["Bit depth", d.bitDepth && `${d.bitDepth}-bit`],
    ["Channels", channels],
    ["File size", d.size && `${(d.size / 1_000_000).toFixed(1)} MB`],
    ["ReplayGain", d.replayGain],
    ["Encoder", d.encoder]
  );
}

export function tagRows(d: TrackDetails): DetailRow[] {
  const camelot = toCamelot(d.key);
  const key = d.key && camelot ? `${d.key} (${camelot})` : d.key;
  return rows(
    ["BPM", d.bpm],
    ["Key", key],
    ["Genre", d.genre],
    ["Year", d.year],
    ["Label", d.label],
    ["ISRC", d.isrc],
    ["Copyright", d.copyright]
  );
}
