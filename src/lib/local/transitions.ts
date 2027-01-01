import type { LocalTrack } from "@/lib/local/types";

export const MAX_CROSSFADE = 12;

export const TRANSITION_STYLES = [
  { id: "smooth", label: "Smooth" },
  { id: "auto", label: "Auto" },
  { id: "sweep", label: "Filter sweep" },
  { id: "echo", label: "Echo out" },
  { id: "tape", label: "Tape stop" },
  { id: "vinyl", label: "Vinyl spin-down" },
  { id: "beat", label: "Beat-matched" },
  { id: "static", label: "Radio static" },
] as const;

export type TransitionStyle = (typeof TRANSITION_STYLES)[number]["id"];

/** What's really heard. "auto" picks one of these. */
export type PlayedStyle = Exclude<TransitionStyle, "auto">;

/** Sent on the window when songs change with a transition, for visuals that go along. */
export const TRANSITION_EVENT = "glint:transition";

export interface TransitionDetail {
  style: PlayedStyle;
  /** From the start until only the next song is left. */
  ms: number;
  /** When the next song comes in, in milliseconds after the start. */
  startsAt: number;
  phase: "start" | "end";
}

export const readTransition = (saved: unknown): TransitionStyle => TRANSITION_STYLES.find((t) => t.id === saved)?.id ?? "smooth";

export function readCrossfade(saved: unknown): number {
  return typeof saved === "number" && Number.isFinite(saved) ? Math.min(MAX_CROSSFADE, Math.max(0, Math.round(saved))) : 0;
}

/** Whether `next` comes right after `current` on the same album. */
export function followsOnAlbum(current: LocalTrack, next: LocalTrack): boolean {
  const artist = (t: LocalTrack) => t.albumArtist || t.artist;
  if (!current.album || current.album !== next.album || !current.trackNumber || !next.trackNumber) return false;
  // Songs by several artists don't always name one for the album
  if (artist(current) !== artist(next) && (current.albumArtist || next.albumArtist)) return false;
  const disc = (t: LocalTrack) => t.discNumber || 1;
  return disc(current) === disc(next)
    ? next.trackNumber === current.trackNumber + 1
    : disc(next) === disc(current) + 1 && next.trackNumber === 1;
}

/** How many seconds two songs play over each other. 0 means the next one starts right as this one ends. */
export function crossfadeSeconds(
  setting: number,
  current: { track: LocalTrack; seconds: number },
  next: { track: LocalTrack; seconds: number }
): number {
  // A song that repeats should end like it always does, and albums are often made to flow by themselves
  if (setting <= 0 || current.track.path === next.track.path || followsOnAlbum(current.track, next.track)) return 0;
  const fade = Math.min(setting, current.seconds / 3, next.seconds / 3);
  return Number.isFinite(fade) && fade >= 0.5 ? fade : 0;
}

/** The volume of both songs, from 0 to 1, when `part` of the crossfade is over. Together they sound equally loud throughout. */
export function crossfadeVolumes(part: number): { ending: number; starting: number } {
  const angle = (Math.min(1, Math.max(0, part)) * Math.PI) / 2;
  return { ending: Math.cos(angle), starting: Math.sin(angle) };
}
