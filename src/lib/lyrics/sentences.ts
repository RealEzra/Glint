import type { Piece } from "@/lib/local/joinPieces";
import type { PadWords } from "@/lib/local/padBoard";
import { PADS } from "@/lib/local/pads";
import type { TrackRef } from "@/lib/local/playlists";
import { hasSpacelessWords } from "@/lib/lyrics/words";

/** More doesn't fit, and nobody would remember the start. */
export const MOST_WORDS = 32;

export interface SentenceWord extends Piece {
  text: string;
  /** A space follows. */
  space: boolean;
}

/** Words of a song that someone lined up, to make the singer say something new. */
export interface Sentence extends TrackRef {
  id: string;
  words: SentenceWord[];
  onBeat: boolean;
  /** It's also on this pad of the Studio. */
  pad: number | null;
  createdAt: number;
}

/** What it says, in one line. Whole lines of a song have a stroke between them. */
export function sentenceText(words: SentenceWord[]): string {
  const texts = words.map((w) => w.text.trim());
  return texts.join(texts.some((t) => /\s/.test(t)) ? " / " : texts.every(hasSpacelessWords) ? "" : " ");
}

export const sameWords = (a: Piece[], b: Piece[]) => a.length === b.length && a.every((w, i) => w.start === b[i].start && w.end === b[i].end);

/** The sentences that are on pads. */
export const padWords = (sentences: Sentence[]): PadWords[] =>
  sentences.flatMap(({ pad, words, onBeat }) => (pad === null ? [] : [{ pad, text: sentenceText(words), pieces: words.map(({ start, end }) => ({ start, end })), onBeat }]));

/* ---- Reading what was saved ---- */

const text = (v: unknown) => (typeof v === "string" ? v : "");
const isNumber = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v);
const isObject = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);

/** Null when nothing of it can be played. */
export function readWords(saved: unknown): SentenceWord[] | null {
  if (!Array.isArray(saved)) return null;
  const words = saved.slice(0, MOST_WORDS).flatMap((w: unknown) =>
    isObject(w) && isNumber(w.start) && isNumber(w.end) && w.start >= 0 && w.end > w.start ? [{ text: text(w.text), space: w.space === true, start: w.start, end: w.end }] : []
  );
  return words.length > 0 ? words : null;
}

/** Reads saved sentences and leaves out damaged ones. */
export function readSentences(saved: unknown): Sentence[] {
  if (!Array.isArray(saved)) return [];
  const ids = new Set<string>();
  return saved.flatMap((s: unknown) => {
    if (!isObject(s) || !text(s.id) || !text(s.path) || ids.has(text(s.id))) return [];
    const words = readWords(s.words);
    if (!words) return [];
    ids.add(text(s.id));
    return [{
      id: text(s.id), words, onBeat: s.onBeat === true, createdAt: isNumber(s.createdAt) ? s.createdAt : 0,
      pad: Number.isInteger(s.pad) && (s.pad as number) >= 0 && (s.pad as number) < PADS ? (s.pad as number) : null,
      path: text(s.path), title: text(s.title), artist: text(s.artist), album: text(s.album), durationMs: isNumber(s.durationMs) ? s.durationMs : 0,
    }];
  });
}

/** Adds sentences from a backup. What's already here stays as it is. */
export function mergeSentences(current: Sentence[], saved: Sentence[]): Sentence[] {
  const known = new Set(current.map((s) => s.id));
  const added = saved.filter((s) => !known.has(s.id));
  return added.length > 0 ? [...current, ...added].sort((a, b) => b.createdAt - a.createdAt) : current;
}
