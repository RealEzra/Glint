import type { Piece } from "@/lib/local/joinPieces";
import type { LyricLine } from "@/lib/lyrics/lrclib";
import { buildTimeline, seekTarget } from "@/lib/lyrics/timeline";
import { sungWords } from "@/lib/lyrics/words";

/** Something sung that can be played: a word when its time is known, or else the whole line. */
export interface SungPiece extends Piece {
  id: string;
  text: string;
  /** A space follows. */
  space: boolean;
}

export interface SungLine {
  timeMs: number;
  /** Its words have times of their own. */
  exact: boolean;
  pieces: SungPiece[];
}

/** The lines of a song in pieces to play. `offsetMs` is how much earlier they're shown than they're sung. */
export function sungLines(lines: LyricLine[], durationMs: number, offsetMs: number): SungLine[] {
  const seconds = (ms: number) => seekTarget(ms, offsetMs) / 1000;
  return buildTimeline(lines, durationMs)
    .filter((item) => item.kind === "lyric")
    .map((item, line) => {
      const { timeMs, endMs, text, words } = item;
      const sung = words ? sungWords(item) : [{ text, space: false, startMs: timeMs, endMs }];
      return {
        timeMs,
        exact: words !== undefined,
        pieces: sung.map((w, i) => ({ id: `${line}-${i}`, text: w.text, space: w.space, start: seconds(w.startMs), end: seconds(w.endMs) })),
      };
    });
}

/** Puts one of a row somewhere else in it. */
export function moveInRow<T>(row: T[], from: number, to: number): T[] {
  if (from === to || !(from in row) || !(to in row)) return row;
  const next = [...row];
  next.splice(to, 0, ...next.splice(from, 1));
  return next;
}
