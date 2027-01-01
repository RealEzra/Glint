import { DEMO_TRACKS } from "@/lib/demo/demoData";
import type { LocalTrack } from "@/lib/local/types";

/** Tempo range and keys for the genres of the demo's made-up songs. */
const SOUND: Record<string, [slow: number, fast: number, keys: string[]]> = {
  Synthwave: [98, 118, ["Am", "Em", "C", "F#m"]],
  Chillout: [82, 96, ["Dm", "F", "Am"]],
  "Indie Dance": [116, 126, ["G", "Em", "D", "Bm"]],
  Ambient: [62, 78, ["Cm", "Eb", "Gm"]],
  "Indie Folk": [84, 108, ["C", "G", "Am", "F"]],
  Electronic: [120, 130, ["F#m", "Bm", "Em"]],
  Alternative: [104, 142, ["E", "C#m", "A"]],
  Soul: [92, 112, ["Bb", "Gm", "F"]],
  "City Pop": [106, 120, ["Dm", "Bb", "C"]],
  "Bossa Nova": [112, 126, ["F", "Dm", "C"]],
  Jazz: [104, 138, ["Bb", "F", "Gm"]],
  Classical: [60, 76, ["Gm", "Eb", "Dm"]],
};

type Song = Pick<LocalTrack, "title" | "artist" | "durationMs"> & Partial<LocalTrack>;

/** The tempo and key that a song in the web demo really has. */
export function demoFacts(song: Song): { bpm: number; key: string } {
  const [slow, fast, keys] = SOUND[song.genre ?? ""] ?? SOUND.Chillout;
  const known = DEMO_TRACKS.find((t) => t.title === song.title && t.artist === song.artist);
  return {
    bpm: known?.bpm ?? Math.round(slow + ((fast - slow) * ((song.durationMs / 1000) % 11)) / 10),
    key: keys[(song.trackNumber ?? 1) % keys.length],
  };
}

/** What Glint knows about them. Some have no tempo or key, like in most libraries. */
export function demoTempo(track: LocalTrack): { bpm?: number; key?: string } {
  const unknown = !SOUND[track.genre ?? ""] || (track.title.length + (track.trackNumber ?? 1)) % 7 === 0;
  return unknown ? {} : demoFacts(track);
}
