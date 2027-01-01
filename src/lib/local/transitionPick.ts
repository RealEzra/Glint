import { keyToCamelot } from "@/lib/history/statsRange";
import { matchTempo } from "@/lib/local/beatMatch";
import type { PlayedStyle } from "@/lib/local/transitions";
import type { LocalTrack } from "@/lib/local/types";

export type SongFacts = Pick<LocalTrack, "bpm" | "key" | "genre" | "durationMs">;

/** Music that a trick would spoil. */
const CALM = /classical|ambient|jazz|acoustic|folk|piano|orchestr|soundtrack|score|new age|sleep|meditat|lullab|audiobook|podcast|spoken|speech|gospel|choral|opera/i;
const DANCE = /electro|edm|house|techno|trance|dance|dubstep|drum ?(&|and|n) ?bass|dnb|garage|disco|synth|hyperpop/i;
const RECORDS = /hip.?hop|rap|trap|funk|soul|r ?& ?b|rnb|reggae|lo-?fi/i;
const LOUD = /rock|metal|punk|grunge|indie|alternative|blues|country/i;

/** Skits and interludes are over too soon for anything special. */
const SHORT_MS = 60_000;

/** Whether two songs can play over each other without sounding wrong: the same or a neighboring place on the Camelot wheel. Null when a key isn't known. */
export function keysFit(a?: string, b?: string): boolean | null {
  const [first, second] = [keyToCamelot(a)?.camelot, keyToCamelot(b)?.camelot];
  if (!first || !second) return null;
  const apart = Math.abs(parseInt(first) - parseInt(second));
  const steps = Math.min(apart, 12 - apart);
  return first.slice(-1) === second.slice(-1) ? steps <= 1 : steps === 0;
}

/**
 * Picks the transition for "Auto". `last` is the style before this one, which only plain ones may repeat.
 * "smooth" and "beat" are plain, because they don't draw attention.
 */
export function pickStyle(current: SongFacts, next: SongFacts, last: PlayedStyle | null, canMatch = true): PlayedStyle {
  const calm = [current, next].some((song) => CALM.test(song.genre ?? ""));
  const short = [current, next].some((song) => song.durationMs > 0 && song.durationMs < SHORT_MS);
  if (calm || short) return "smooth";

  const fits = keysFit(current.key, next.key);
  if (canMatch && fits !== false && matchTempo(current.bpm, next.bpm)) return "beat";
  return ranked(current, next, fits).find((style) => style !== last) ?? "smooth";
}

/** What suits the ending song, best first. */
function ranked({ genre = "", bpm }: SongFacts, next: SongFacts, fits: boolean | null): PlayedStyle[] {
  // Songs whose keys clash shouldn't be heard together, and a sweep has the most of both
  const sweep: PlayedStyle[] = fits === false ? [] : ["sweep"];
  if (DANCE.test(genre)) return ["echo", ...sweep, "tape"];
  if (RECORDS.test(genre)) return ["vinyl", "echo", ...sweep];
  if (LOUD.test(genre)) return next.genre && !LOUD.test(next.genre) ? ["static", "tape", ...sweep] : ["tape", "echo", ...sweep];
  // With a tempo, an echo falls on the beat
  return bpm ? ["echo", ...sweep, "tape"] : [...sweep, "echo", "tape"];
}
