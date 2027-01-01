/** Which ReplayGain value evens out the volume. "album" keeps quiet songs on an album quieter than its loud ones. */
export type EvenVolume = "off" | "song" | "album";

/** How much to turn a song up or down, in decibels, as saved in its tags. */
export interface ReplayGain {
  song: number | null;
  album: number | null;
}

/** Most songs are turned down about this much, so ones without a value don't stand out. */
const UNKNOWN_GAIN = -7;

/**
 * The volume to play a song at, from 0 to 1, when the listener picked `volume`.
 * It never goes over full volume, so songs can't get distorted.
 */
export function evenedVolume(volume: number, mode: EvenVolume, gain: ReplayGain | null): number {
  if (mode === "off") return volume;
  const db = (mode === "album" ? gain?.album ?? gain?.song : gain?.song ?? gain?.album) ?? UNKNOWN_GAIN;
  return Math.min(1, volume * 10 ** (db / 20));
}
