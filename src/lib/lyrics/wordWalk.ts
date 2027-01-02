/** From word to word through the library: which other songs sing a word of this one, and where. */
import { plainWords, type SongWords, wordsText } from "@/lib/lyrics/findWords";

/** A piece of a line as it's shown. `key` is null for spaces and commas. */
export interface LinePiece {
  text: string;
  key: string | null;
}

export interface WalkHit {
  song: SongWords;
  /** In ms. */
  timeMs: number;
  line: string;
}

/** Languages without spaces. Their words are looked for anywhere in a line. */
const SPACELESS = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Thai}\p{Script=Lao}\p{Script=Khmer}]/u;
/** In Japanese, words in hiragana alone are mostly grammar. */
const MEANS_SOMETHING = /\p{Script=Han}|[\p{Script=Katakana}\p{Script=Thai}\p{Script=Lao}\p{Script=Khmer}]{2}/u;
/** A word in more songs than this leads anywhere, which is nowhere. Short ones are mostly grammar. */
const MOST_SONGS = { short: 0.15, long: 0.45 };
/** In a small library, a few songs are a big part of it. */
const ALWAYS_FINE = 3;
const AT_ONCE = 60;

type Segmenter = { segment: (text: string) => Iterable<{ segment: string }> };
const { Segmenter } = Intl as unknown as { Segmenter?: new (locale: undefined, options: { granularity: "word" }) => Segmenter };
const segmenter = Segmenter ? new Segmenter(undefined, { granularity: "word" }) : null;

/** A line in pieces, each word with the key it's found by. */
export function linePieces(line: string): LinePiece[] {
  // Older webviews can't tell words apart without spaces
  const parts = segmenter ? [...segmenter.segment(line)].map((s) => s.segment) : line.split(/(\s+)/);
  return parts.map((text) => {
    const key = plainWords(text);
    const counts = SPACELESS.test(key) ? MEANS_SOMETHING.test(key) : key.length > 2 && !key.includes(" ") && !/^\p{N}+$/u.test(key);
    return { text, key: counts ? key : null };
  });
}

/**
 * Where each word is sung in other songs, the first time in each. Goes through the songs a few at a time, since there
 * can be thousands. Words that nearly every song has are left out.
 */
export async function findWalks(
  keys: ReadonlySet<string>, songs: Iterable<SongWords>, counts: (song: SongWords) => boolean, rest: () => Promise<unknown>, stopped: () => boolean
): Promise<Map<string, WalkHit[]>> {
  const found = new Map<string, WalkHit[]>();
  const spaceless = [...keys].filter((k) => SPACELESS.test(k));
  let looked = 0;
  let all = 0;
  for (const song of songs) {
    if (++looked % AT_ONCE === 0) {
      await rest();
      if (stopped()) return new Map();
    }
    if (!song.times || !counts(song)) continue;
    all++;
    const { text, starts } = wordsText(song);
    const add = (key: string, line: number) => {
      const hits = found.get(key) ?? [];
      if (hits.length === 0) found.set(key, hits);
      if (hits[hits.length - 1]?.song !== song) hits.push({ song, timeMs: song.times![line], line: song.lines[line] });
    };
    song.lines.forEach((_, line) => {
      const words = text.slice(starts[line], (starts[line + 1] ?? text.length) - 1);
      for (const word of words.split(" ")) if (keys.has(word)) add(word, line);
      for (const key of spaceless) if (words.includes(key)) add(key, line);
    });
  }
  for (const [key, { length }] of found) {
    const part = key.length <= 3 && !SPACELESS.test(key) ? MOST_SONGS.short : MOST_SONGS.long;
    if (length > ALWAYS_FINE && length > all * part) found.delete(key);
  }
  return found;
}

/** One of the songs with a word, and not one from before while there are others. */
export function pickWalk(hits: readonly WalkHit[], visited: ReadonlySet<string>, random: () => number): WalkHit | null {
  const fresh = hits.filter((h) => !visited.has(h.song.key));
  const from = fresh.length > 0 ? fresh : hits;
  return from[Math.floor(random() * from.length)] ?? null;
}

/** When to leave: with the next line, so this one is sung to its end. Long breaks aren't waited for. */
export function leaveAt(times: readonly number[], atMs: number, longestMs = 5000): number {
  const next = times.find((t) => t > atMs + 250);
  return next === undefined ? atMs : Math.min(next, atMs + longestMs);
}
