import type { LyricLine } from "@/lib/lyrics/lrclib";
import { buildTimeline, type TimelineItem } from "@/lib/lyrics/timeline";
import { partOfLines, verseAt } from "@/lib/lyrics/verse";

/** Sing it back: a part plays as it is, and then once more without the singer. The time is passed in, so it can be tested. */

/** Someone who sings needs a breath and a few beats to find the way in. */
export const LEAD_MS = 2600;
/** Further away than this, someone went somewhere else in the song. */
const JUMP_MS = 1500;
/** Music without words longer than this between two parts is skipped. */
const LONG_GAP_MS = 7000;

/** More lines than this are hard to keep in mind. */
const MOST_LINES = 6;

export type PartSize = "lines" | "verse";

export interface SingPart {
  /** What's sung, with its times in the lyrics. */
  lines: TimelineItem[];
  /** Where it plays from and to, as positions in the song. */
  from: number;
  to: number;
}

export interface SingState {
  /** Past the last one when the song is through. */
  part: number;
  turn: "listen" | "sing";
}

/** The whole song in verses, or in pairs of lines within them. Long verses fall into halves. */
export function singParts(lines: LyricLine[], plain: string | null, durationMs: number, offsetMs: number, size: PartSize): SingPart[] {
  const sung = buildTimeline(lines, durationMs).filter((item) => item.kind === "lyric");
  const parts: SingPart[] = [];
  const add = (some: TimelineItem[]) => {
    const part = partOfLines(lines, some[0].timeMs, some[some.length - 1].timeMs, durationMs, offsetMs);
    if (part) parts.push({ lines: some, ...part });
  };
  for (let i = 0; i < sung.length; ) {
    const last = verseAt(lines, plain, sung[i].timeMs)?.last ?? sung[i].timeMs;
    let end = i + 1;
    while (end < sung.length && sung[end].timeMs <= last) end++;
    const most = size === "verse" ? MOST_LINES : 3;
    for (let at = i; at < end; ) {
      // What's left over stays with the lines before it when it's short
      const to = end - at <= most ? end : at + (size === "verse" ? 4 : 2);
      add(sung.slice(at, to));
      at = to;
    }
    i = end;
  }
  return parts;
}

/** The part at a position, or the next one. After the last, there's none left. */
export const partAt = (parts: readonly SingPart[], atMs: number): number => {
  const i = parts.findIndex((p) => p.to > atMs);
  return i < 0 ? parts.length : i;
};

/** Where to start playing so there's time to get ready. */
export const leadIn = ({ from }: SingPart) => Math.max(0, from - LEAD_MS);

/** Whose turn it is by now, and where the song has to go for it. Null when nothing changes. */
export function followTurn(parts: readonly SingPart[], { part, turn }: SingState, atMs: number): { state: SingState; seek?: number } | null {
  const now = parts[part];
  const last = parts[parts.length - 1];
  if (!last) return null;
  if (!now || atMs > now.to + JUMP_MS || atMs < leadIn(now) - JUMP_MS) {
    const next = partAt(parts, atMs);
    return next === part && (turn === "listen" || !now) ? null : { state: { part: next, turn: "listen" } };
  }
  if (atMs < now.to) return null;
  if (turn === "listen") return { state: { part, turn: "sing" }, seek: leadIn(now) };
  const next = parts[part + 1];
  const state: SingState = { part: part + 1, turn: "listen" };
  return next && next.from - atMs > LONG_GAP_MS ? { state, seek: leadIn(next) } : { state };
}

/** A word with its first letter to help, and the rest to remember. */
export function firstLetter(word: string): [shown: string, hidden: string] {
  const shown = word.match(/^[^\p{L}\p{N}]*[\p{L}\p{N}]\p{M}*/u)?.[0] ?? word;
  return [shown, word.slice(shown.length)];
}
