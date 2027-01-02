import { type TrackFinder, toRef, type TrackRef } from "@/lib/local/playlists";
import type { LocalTrack } from "@/lib/local/types";

/** How long the whole tape is. Half of it is on each side. */
export const TAPE_MINUTES = [60, 90] as const;
export type TapeMinutes = (typeof TAPE_MINUTES)[number];
export const TAPE_COLORS = ["#e4572e", "#2e86ab", "#3fa34d", "#f2b134", "#8e5bd0", "#d6538c"] as const;
/** 0 is side A, 1 is side B. */
export type Side = 0 | 1;
export const SIDE_NAMES = ["A", "B"] as const;

/** A song on a tape. One that was recorded live can begin later and end sooner. In milliseconds of the song. */
export interface TapeSong extends TrackRef {
  fromMs?: number;
  toMs?: number;
}

export interface Mixtape {
  id: string;
  label: string;
  /** A few words for whoever gets it. */
  note: string;
  color: string;
  minutes: TapeMinutes;
  sides: [TapeSong[], TapeSong[]];
  createdAt: number;
  /** How many of its sides were heard to the end. It wears in a little. A tape that's given away is new again. */
  heard?: number;
}

export const MAX_LABEL = 40;
export const MAX_NOTE = 140;
/** Real tapes are always a little longer than they say. */
const SPARE_MS = 60_000;
/** Songs whose length isn't known. */
const USUAL_MS = 210_000;
const MAX_SONGS = 60;

type Long = Pick<TapeSong, "durationMs" | "fromMs" | "toMs">;
const lengthOf = (t: Long) => Math.max(0, (t.toMs ?? (t.durationMs || USUAL_MS)) - (t.fromMs ?? 0));
export const sideMs = (side: readonly Long[]) => side.reduce((sum, t) => sum + lengthOf(t), 0);
export const sideRoom = (minutes: TapeMinutes) => (minutes * 60_000) / 2 + SPARE_MS;
export const fitsSide = (side: readonly TapeSong[], track: Pick<TrackRef, "durationMs">, minutes: TapeMinutes) =>
  side.length < MAX_SONGS && sideMs(side) + lengthOf(track) <= sideRoom(minutes);

export const newTape = (now: number, id: string): Mixtape => ({
  id, label: "", note: "", color: TAPE_COLORS[now % TAPE_COLORS.length], minutes: 60, sides: [[], []], createdAt: now,
});

/** Fills side A and then side B, in order. A song that's too long for what's left is skipped, and a shorter one may still fit. */
export function fillTape(tracks: readonly LocalTrack[], minutes: TapeMinutes, sides: Mixtape["sides"] = [[], []]): { sides: Mixtape["sides"]; left: number } {
  const next: Mixtape["sides"] = [[...sides[0]], [...sides[1]]];
  const on = new Set(next.flat().map((t) => t.path));
  let left = 0;
  let side: Side = 0;
  for (const track of tracks) {
    if (on.has(track.path)) continue;
    // Once the other side has begun, the order stays
    if (side === 0 && !fitsSide(next[0], track, minutes)) side = 1;
    if (!fitsSide(next[side], track, minutes)) {
      left++;
      continue;
    }
    on.add(track.path);
    next[side].push(toRef(track));
  }
  return { sides: next, left };
}

/** Moves a song up or down. Past the end of a side it goes to the other one, if it fits there. */
export function moveSong(tape: Mixtape, side: Side, index: number, by: 1 | -1): Mixtape {
  const sides: Mixtape["sides"] = [[...tape.sides[0]], [...tape.sides[1]]];
  const song = sides[side][index];
  if (!song) return tape;
  const to = index + by;
  if (to >= 0 && to < sides[side].length) {
    sides[side].splice(index, 1);
    sides[side].splice(to, 0, song);
    return { ...tape, sides };
  }
  const other: Side = side === 0 ? 1 : 0;
  if ((by === 1) !== (side === 0) || !fitsSide(sides[other], song, tape.minutes)) return tape;
  sides[side].splice(index, 1);
  if (side === 0) sides[1].unshift(song);
  else sides[0].push(song);
  return { ...tape, sides };
}

// ---- Files to give to someone ----

const FORMAT = 1;

/** Only names and lengths. The music and where it lies stay on this device. */
export function tapeFile({ label, note, color, minutes, sides }: Mixtape): string {
  const songs = (side: TapeSong[]) => side.map(({ title, artist, album, durationMs, fromMs, toMs }) => ({ title, artist, album, durationMs, fromMs, toMs }));
  return JSON.stringify({ app: "glint", kind: "mixtape", format: FORMAT, label, note, color, minutes, sides: sides.map(songs) }, null, 2);
}

type Loose = Record<string, unknown>;
const isObject = (v: unknown): v is Loose => typeof v === "object" && v !== null && !Array.isArray(v);
const line = (v: unknown, max: number) => (typeof v === "string" ? [...v.replace(/[\p{C}\s]+/gu, " ").trim()].slice(0, max).join("") : "");

const place = (v: unknown) => (typeof v === "number" && Number.isFinite(v) && v > 0 ? Math.round(v) : undefined);

function readSide(v: unknown, paths: boolean): TapeSong[] {
  return (Array.isArray(v) ? v : []).filter(isObject).slice(0, MAX_SONGS).flatMap((t) => {
    const title = line(t.title, 300);
    if (!title) return [];
    const durationMs = typeof t.durationMs === "number" && Number.isFinite(t.durationMs) ? Math.max(0, Math.round(t.durationMs)) : 0;
    const [fromMs, toMs] = [place(t.fromMs), place(t.toMs)];
    return [{
      path: paths && typeof t.path === "string" ? t.path : "", title, artist: line(t.artist, 300), album: line(t.album, 300), durationMs,
      ...((toMs ?? (durationMs || Infinity)) > (fromMs ?? 0) && { ...(fromMs && { fromMs }), ...(toMs && { toMs }) }),
    }];
  });
}

function readTape(v: Loose, paths: boolean): Omit<Mixtape, "id" | "createdAt"> {
  const sides = Array.isArray(v.sides) ? v.sides : [];
  return {
    label: line(v.label, MAX_LABEL),
    note: line(v.note, MAX_NOTE),
    color: TAPE_COLORS.find((c) => c === v.color) ?? TAPE_COLORS[0],
    minutes: TAPE_MINUTES.find((m) => m === v.minutes) ?? 90,
    sides: [readSide(sides[0], paths), readSide(sides[1], paths)],
  };
}

/** Reads a tape someone sent, or throws an error that can be shown as it is. */
export function readTapeFile(raw: string, now: number, id: string): Mixtape {
  let file: unknown;
  try {
    file = JSON.parse(raw.replace(/^\uFEFF/, ""));
  } catch {
    throw new Error("This file is damaged or isn't a mixtape from Glint.");
  }
  if (!isObject(file) || file.app !== "glint" || file.kind !== "mixtape") throw new Error("This file isn't a mixtape from Glint.");
  if (typeof file.format !== "number" || file.format > FORMAT) throw new Error("This mixtape is from a newer version of Glint. Update Glint, then try again.");
  const tape = readTape(file, false);
  if (tape.sides[0].length + tape.sides[1].length === 0) throw new Error("There are no songs on this mixtape.");
  return { ...tape, id, createdAt: now };
}

/** Reads saved tapes and leaves out damaged ones. */
export function readTapes(saved: unknown): Mixtape[] {
  const ids = new Set<string>();
  return (Array.isArray(saved) ? saved : []).filter(isObject).flatMap((t) => {
    if (typeof t.id !== "string" || !t.id || ids.has(t.id)) return [];
    ids.add(t.id);
    return [{ ...readTape(t, true), id: t.id, createdAt: typeof t.createdAt === "number" && Number.isFinite(t.createdAt) ? t.createdAt : 0, ...(place(t.heard) && { heard: place(t.heard) }) }];
  });
}

/** So many times through for a fold, then a worn corner, then a strip of sticky tape. */
const WORN_AFTER = [5, 15, 40];

/** How worn its label is, from 0 to 3. */
export const wearOf = ({ heard = 0, sides }: Partial<Pick<Mixtape, "heard" | "sides">>) =>
  WORN_AFTER.filter((times) => heard >= times * Math.max(1, (sides ?? []).filter((s) => s.length > 0).length)).length;

/** Whether anyone would miss it. */
export const isBlank = ({ label, note, sides }: Mixtape) => !label.trim() && !note.trim() && sides[0].length + sides[1].length === 0;

/** Adds tapes from a backup. What's already here stays as it is. */
export function mergeTapes(current: Mixtape[], saved: Mixtape[]): Mixtape[] {
  const known = new Set(current.map((t) => t.id));
  return [...current, ...saved.filter((t) => !known.has(t.id))].sort((a, b) => b.createdAt - a.createdAt);
}

/**
 * The copy of each song: the one that came with the tape, whose paths are in `files`, or the library's. Tapes from someone
 * else may only know names, so those are looked up by name.
 */
export const tapeSongs = (side: readonly TrackRef[], finder: TrackFinder, files: ReadonlySet<string>): (LocalTrack | null)[] =>
  side.map((ref) => {
    if (files.has(ref.path)) return { path: ref.path, title: ref.title, artist: ref.artist, album: ref.album, durationMs: ref.durationMs };
    const track = (ref.path ? finder.find(ref) : null) ?? finder.findSong(ref.title, ref.artist, ref.durationMs);
    return track && !track.missing ? track : null;
  });

/** Puts the files that came with a tape in their places. They're in the order of its songs, side A first. */
export function withFiles(tape: Mixtape, files: readonly (string | null)[]): Mixtape {
  const put = (side: TapeSong[], from: number) => side.map((song, i) => ({ ...song, path: files[from + i] ?? song.path }));
  return { ...tape, sides: [put(tape.sides[0], 0), put(tape.sides[1], tape.sides[0].length)] };
}

// ---- Playing it ----

export interface DeckSeen {
  path: string | null;
  isPlaying: boolean;
  positionMs: number;
  /** How many songs come after it. */
  left: number;
}
export type DeckMove = "wait" | "over" | "let-go";

/** Close enough to the end to be it. */
const END_MS = 3000;
/** Where the player waits when nothing comes after a skipped song. */
const START_MS = 300;

/** Follows one side: whether it goes on, is over, or someone put on something else. `before` is what was seen last. */
export function stepDeck(side: readonly LocalTrack[], before: DeckSeen | null, seen: DeckSeen): DeckMove {
  const last = side[side.length - 1];
  // The same song can be on a side twice
  const wasLast = before?.path === last.path && before.left === 0;
  const atEnd = wasLast && before.positionMs >= (last.durationMs || Infinity) - END_MS;
  // The song stops, goes back to its start, or a repeating queue begins again
  if (atEnd && (!seen.isPlaying || seen.path !== last.path || seen.positionMs < END_MS)) return "over";
  // Someone skipped it: the player stops at its start, or a repeating queue begins again
  if (wasLast && before.isPlaying) {
    if (seen.path === last.path && !seen.isPlaying && seen.positionMs < Math.min(START_MS, before.positionMs)) return "over";
    if (side.length > 2 && seen.path === side[0].path && seen.left === side.length - 1) return "over";
  }
  if (seen.path !== null && !side.some((t) => t.path === seen.path)) return "let-go";
  return "wait";
}
