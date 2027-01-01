import type { ListeningRecord } from "@/lib/history/types";
import { compact, mainArtist } from "@/lib/songName";

/** When the small surprises happen. The time and the dice are passed in, so all of this can be tested. */

export type Weather = "snow" | "sparkle" | null;

/** What drifts over the Ambient player: snow in December and with songs about snow, and sparkles on New Year's Day. */
export function weatherFor(date: Date, title: string | undefined): Weather {
  if (title && /\b(snow(ing|fall|flakes?|man|men|y|ed|s|storms?|blind|birds?|drops?|bound)?|blizzards?|white christmas|winter wonderland)\b/i.test(title)) return "snow";
  if (date.getMonth() === 0 && date.getDate() === 1) return "sparkle";
  return date.getMonth() === 11 ? "snow" : null;
}

/* ---- Disco ball ---- */

const DISCO_BPM = [118, 122];
const STEADY_MS = 20_000;
const DISCO_GAP_MS = 40 * 60_000;
const DISCO_CHANCE = 0.35;
export const DISCO_MS = 48_000;

export interface DiscoWatch {
  song: string | null;
  steadySince: number | null;
  /** The dice were already thrown for this song. */
  decided: boolean;
  lastAt: number;
}

export const NO_DISCO: DiscoWatch = { song: null, steadySince: null, decided: false, lastAt: -Infinity };

/** Looks at the tempo now and then. `lower` is true when it's time for the disco ball. */
export function watchForDisco(
  watch: DiscoWatch,
  heard: { song: string | null; bpm: number | null; at: number },
  roll: () => number
): { watch: DiscoWatch; lower: boolean } {
  // Paused. The same song may go on, and only gets one throw.
  if (heard.song === null) return { watch: { ...watch, steadySince: null }, lower: false };
  const next = heard.song === watch.song ? { ...watch } : { ...NO_DISCO, song: heard.song, lastAt: watch.lastAt };
  const fits = heard.bpm !== null && Math.round(heard.bpm) >= DISCO_BPM[0] && Math.round(heard.bpm) <= DISCO_BPM[1];
  if (!fits) return { watch: { ...next, steadySince: null }, lower: false };
  next.steadySince ??= heard.at;
  if (next.decided || heard.at - next.steadySince < STEADY_MS) return { watch: next, lower: false };
  next.decided = true;
  const lower = heard.at - next.lastAt >= DISCO_GAP_MS && roll() < DISCO_CHANCE;
  if (lower) next.lastAt = heard.at;
  return { watch: next, lower };
}

/* ---- Cat ---- */

const CAT_CHANCE = 1 / 300;

/** Asked once for each new song. */
export const catComesBy = (roll: number) => roll < CAT_CHANCE;

/** "dreaming" is purring without waking up. */
export type CatMood = "sitting" | "purring" | "napping" | "dreaming" | "waking" | "leaving";

/** What the cat does next, and after how long. While the music is paused it sleeps, and stays until it goes on. */
export function catNext(mood: CatMood, playing: boolean): { mood: CatMood | "gone"; afterMs: number } | null {
  switch (mood) {
    case "sitting":
      // Not in the short silence between two songs
      return playing ? { mood: "leaving", afterMs: 90_000 } : { mood: "napping", afterMs: 1500 };
    case "purring":
      return { mood: "leaving", afterMs: 3200 };
    case "napping":
      return playing ? { mood: "waking", afterMs: 250 } : null;
    case "dreaming":
      return { mood: "napping", afterMs: 3200 };
    case "waking":
      return { mood: "sitting", afterMs: 1400 };
    case "leaving":
      return { mood: "gone", afterMs: 450 };
  }
}

/** Petting it twice while it sleeps sends it away, so it's never stuck in front of something. */
export function petCat(mood: CatMood): CatMood {
  if (mood === "sitting") return "purring";
  if (mood === "napping") return "dreaming";
  return mood === "dreaming" ? "leaving" : mood;
}

/* ---- Shooting star ---- */

const STAR_CHANCE = 1 / 15;

/** Asked once a minute. Only late at night, for people who are still listening. */
export const starFalls = (date: Date, roll: number) => date.getHours() < 5 && roll < STAR_CHANCE;

/* ---- Dust ---- */

const FORGOTTEN_MS = 365 * 24 * 60 * 60_000;

/** Whether a song that starts now was played before, but not for a year. Then its cover has dust on it. */
export function gathersDust(history: readonly ListeningRecord[], song: { id: string; title: string; artist: string }, now: number): boolean {
  const title = song.title.trim().toLowerCase();
  const artist = compact(mainArtist(song.artist));
  // Newest first, so a song from last week is found right away
  for (let i = history.length - 1; i >= 0; i--) {
    const play = history[i];
    const same = play.trackId === song.id || (play.name.trim().toLowerCase() === title && compact(mainArtist(play.artist)) === artist);
    if (same) return now - play.playedAt > FORGOTTEN_MS;
  }
  return false;
}

const DUST_CELLS = 12;
/** Round covers have no corners to wipe, so this can't be much more. */
const CLEAN_ENOUGH = 0.6;

/** Remembers which parts of the cover were wiped. Positions go from 0 to 1. */
export class DustCloth {
  private wiped = new Set<number>();

  /** Wipes a round spot. True once so little is left that the rest can go. */
  wipe(x: number, y: number, radius: number): boolean {
    for (let row = 0; row < DUST_CELLS; row++) {
      for (let column = 0; column < DUST_CELLS; column++) {
        if (Math.hypot((column + 0.5) / DUST_CELLS - x, (row + 0.5) / DUST_CELLS - y) <= radius) this.wiped.add(row * DUST_CELLS + column);
      }
    }
    return this.wiped.size >= DUST_CELLS * DUST_CELLS * CLEAN_ENOUGH;
  }
}

/* ---- Smiling equalizer ---- */

/** Bass and treble well up, the middle down, and one smooth bend between them. None of the presets go that far. */
export function isSmile(gains: readonly number[]): boolean {
  const low = Math.min(...gains);
  const middle = gains.indexOf(low);
  const end = gains.length - 1;
  if (low > -3 || middle < 3 || middle > end - 3 || gains[0] < 5 || gains[end] < 5) return false;
  // Points dragged by hand may be a little off
  return gains.every((db, i) => i === 0 || (i <= middle ? db <= gains[i - 1] + 1 : db >= gains[i - 1] - 1));
}

/* ---- Feeling the same in a Jam ---- */

const TOGETHER_MS = 2500;
const COMBO_GAP_MS = 8000;

export interface Combo {
  /** The same while more people join in. */
  id: number;
  reaction: string;
  people: number;
}

interface ComboRun {
  id: number;
  people: Set<number>;
  lastAt: number;
  /** Too soon after the last one, so it passes quietly. */
  quiet: boolean;
}

/** Notices when different people in a Jam send the same reaction at nearly the same time. */
export class ComboWatch {
  private runs = new Map<string, ComboRun>();
  private shownAt = new Map<string, number>();
  private nextId = 1;

  /** Returns a combo when someone starts it or joins in, and null for everything else. */
  add(by: number, reaction: string, at: number): Combo | null {
    let run = this.runs.get(reaction);
    if (!run || at - run.lastAt > TOGETHER_MS) {
      run = { id: this.nextId++, people: new Set(), lastAt: at, quiet: at - (this.shownAt.get(reaction) ?? -Infinity) < COMBO_GAP_MS };
      this.runs.set(reaction, run);
    }
    run.lastAt = at;
    if (run.people.has(by)) return null;
    run.people.add(by);
    if (run.quiet || run.people.size < 2) return null;
    this.shownAt.set(reaction, at);
    return { id: run.id, reaction, people: run.people.size };
  }
}

/* ---- Milestones ---- */

export const MILESTONES = [100, 1000, 5000, 10_000];

const highestMark = (plays: number) => MILESTONES.filter((mark) => mark <= plays).pop() ?? 0;

/**
 * Whether the play that was just added is a milestone. `reached` is the highest one so far. A history that was loaded or
 * restored grows by more than one play at once, so its old milestones pass quietly.
 */
export function passMilestone(reached: number, before: number, now: number): { reached: number; celebrate: number | null } {
  const mark = highestMark(now);
  if (mark <= reached) return { reached, celebrate: null };
  return { reached: mark, celebrate: now - before === 1 ? mark : null };
}

/** Reads the highest milestone from what was saved, whatever that is. */
export function readReached(saved: string | null): number {
  const value = Number(saved);
  return MILESTONES.includes(value) ? value : 0;
}
