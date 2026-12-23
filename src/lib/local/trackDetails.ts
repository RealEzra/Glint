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
  copyright: string | null;
  encoder: string | null;
  replayGain: string | null;
  credits: { role: string; names: string[] }[];
}

export type DetailRow = [label: string, value: string];

function rows(...all: [string, string | number | null | undefined | false][]): DetailRow[] {
  return all.filter(([, value]) => value).map(([label, value]) => [label, String(value)]);
}

export function audioRows(d: TrackDetails): DetailRow[] {
  const channels = d.channels === 1 ? "Mono" : d.channels === 2 ? "Stereo" : d.channels && `${d.channels} channels`;
  return rows(
    ["Format", d.format],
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
  return rows(
    ["BPM", d.bpm],
    ["Key", d.key],
    ["Genre", d.genre],
    ["Year", d.year],
    ["Label", d.label],
    ["ISRC", d.isrc],
    ["Copyright", d.copyright]
  );
}

export const creditRows = (d: TrackDetails): DetailRow[] => d.credits.map((c) => [c.role, c.names.join(", ")]);
