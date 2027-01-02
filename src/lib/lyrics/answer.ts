/** Says a sentence with lines from the library: which song sings which part of it. */
import { plainWords, type SongWords, wordsText } from "@/lib/lyrics/findWords";
import { partOfLines } from "@/lib/lyrics/verse";
import { linePieces } from "@/lib/lyrics/wordWalk";

export interface AnswerHit {
  song: SongWords;
  /** The lines it's in, mostly one. */
  from: number;
  to: number;
  /** How much of those lines was asked for, from 0 to 1. */
  share: number;
}

export interface AnswerPart {
  /** As it was typed. */
  text: string;
  /** Who sings it, the closest first. Empty when nobody does. */
  hits: AnswerHit[];
}

export const MOST_TYPED = 160;
const LONGEST_RUN = 14;
const AT_ONCE = 60;
const MOST_HITS = 24;
/** A lone "the" would bring a line about something else. */
const LONE_WORD = 4;
const LONE_SHARE = 0.5;
/** What a word that stays silent costs, next to 1 to 2 for a line. */
const SILENT = 3;
/** Long enough for any line. A break after it isn't part of the answer. */
const LONGEST_MS = 9000;
const SPACELESS = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Thai}]/u;

/** The closest place of these words in a song. */
function closest(song: SongWords, query: string): AnswerHit | null {
  const { text, starts } = wordsText(song);
  const words = SPACELESS.test(query) ? query : ` ${query} `;
  const skip = words.length - query.length > 0 ? 1 : 0;
  let best: AnswerHit | null = null;
  let line = 0;
  for (let at = text.indexOf(words); at >= 0; at = text.indexOf(words, at + 1)) {
    const begin = at + skip;
    while (line + 1 < starts.length && starts[line + 1] <= begin) line++;
    let to = line;
    while (to + 1 < starts.length && starts[to + 1] < begin + query.length) to++;
    if (to - line > 1) continue;
    const share = query.length / ((starts[to + 1] ?? text.length) - 1 - starts[line]);
    if (!best || share > best.share) best = { song, from: line, to, share };
  }
  return best;
}

/**
 * The sentence in as few and as fitting lines as possible. Goes through the songs a few at a time, since there can be
 * thousands. Null when it was stopped.
 */
export async function findAnswer(
  typed: string, songs: Iterable<SongWords>, counts: (song: SongWords) => boolean, rest: () => Promise<unknown>, stopped: () => boolean
): Promise<AnswerPart[] | null> {
  const words: { at: number; end: number }[] = [];
  let at = 0;
  for (const { text } of linePieces(typed.slice(0, MOST_TYPED))) {
    if (plainWords(text)) words.push({ at, end: at + text.length });
    at += text.length;
  }
  const between = (from: number, to: number) => typed.slice(words[from].at, words[to].end);
  const queries = words.map((_, from) => words.slice(from, from + LONGEST_RUN).map((_, n) => plainWords(between(from, from + n))));
  const found = queries.map((runs) => runs.map((): AnswerHit[] => []));

  let looked = 0;
  for (const song of songs) {
    if (++looked % AT_ONCE === 0) {
      await rest();
      if (stopped()) return null;
    }
    if (!song.times || !counts(song)) continue;
    for (const [from, runs] of queries.entries()) {
      for (const [n, query] of runs.entries()) {
        const hit = closest(song, query);
        // What's longer can't be there either
        if (!hit) break;
        if (n > 0 || query.length >= LONE_WORD || SPACELESS.test(query) || hit.share >= LONE_SHARE) found[from][n].push(hit);
      }
    }
  }
  for (const hits of found.flat()) hits.sort((a, b) => b.share - a.share).splice(MOST_HITS);

  // The cheapest way to say everything up to each word
  const ways: { cost: number; from: number; hits: AnswerHit[] }[] = [{ cost: 0, from: -1, hits: [] }];
  for (let end = 1; end <= words.length; end++) {
    let best = { cost: ways[end - 1].cost + SILENT, from: end - 1, hits: [] as AnswerHit[] };
    for (let from = Math.max(0, end - LONGEST_RUN); from < end; from++) {
      const hits = found[from][end - from - 1];
      const cost = hits.length > 0 ? ways[from].cost + 2 - hits[0].share : Infinity;
      if (cost < best.cost) best = { cost, from, hits };
    }
    ways.push(best);
  }
  const parts: { from: number; to: number; hits: AnswerHit[] }[] = [];
  for (let end = words.length; end > 0; end = ways[end].from) {
    const { from, hits } = ways[end];
    // Silent words next to each other are one gap
    if (hits.length === 0 && parts[0]?.hits.length === 0) parts[0].from = from;
    else parts.unshift({ from, to: end - 1, hits });
  }
  return parts.map(({ from, to, hits }) => ({ text: between(from, to), hits }));
}

/** Who sings each part: a close one, from a song that isn't in the answer yet. Null for parts nobody sings. */
export function chooseHits(parts: readonly AnswerPart[], random: () => number): (number | null)[] {
  const taken = new Set<SongWords>();
  return parts.map(({ hits }) => {
    if (hits.length === 0) return null;
    const close = hits.flatMap((h, i) => (h.share >= hits[0].share - 0.15 ? i : []));
    const fresh = close.filter((i) => !taken.has(hits[i].song));
    const from = fresh.length > 0 ? fresh : close;
    const chosen = from[Math.floor(random() * from.length)] ?? 0;
    taken.add(hits[chosen].song);
    return chosen;
  });
}

/** When to play for it, in ms. */
export function hitPart({ song, from, to }: AnswerHit, durationMs: number, offsetMs: number): { startMs: number; lengthMs: number } | null {
  const times = song.times ?? [];
  const lines = times.map((timeMs, i) => ({ timeMs, text: song.lines[i] }));
  const part = partOfLines(lines, times[from], times[to], durationMs, offsetMs);
  return part && { startMs: Math.round(part.from), lengthMs: Math.round(Math.min(LONGEST_MS, part.to - part.from)) };
}

/** A line with the asked words apart from the rest. */
export function splitLine(line: string, typed: string): [before: string, words: string, after: string] {
  const query = plainWords(typed);
  const pieces = linePieces(line).map((p) => p.text);
  for (let from = 0; from < pieces.length; from++) {
    if (!plainWords(pieces[from])) continue;
    for (let to = from + 1; to <= pieces.length; to++) {
      const words = plainWords(pieces.slice(from, to).join(""));
      if (words === query) return [pieces.slice(0, from).join(""), pieces.slice(from, to).join(""), pieces.slice(to).join("")];
      if (words.length > query.length) break;
    }
  }
  return ["", line, ""];
}
