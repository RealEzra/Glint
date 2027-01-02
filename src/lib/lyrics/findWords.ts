import { normalizeText } from "@/lib/local/libraryIndex";
import type { LyricsResult } from "@/lib/lyrics/lrclib";

/** A song's words, kept to find it by them. */
export interface SongWords {
  /** From `wordsKey`. */
  key: string;
  title: string;
  artist: string;
  durationMs: number;
  lines: string[];
  /** When each line is sung. Null for lyrics without times. */
  times: number[] | null;
}

export interface FoundWords {
  song: SongWords;
  /** The line with the words, as it's written. */
  line: string;
  timeMs: number | null;
}

/** Fewer letters are in nearly every song. */
const MIN_LETTERS = 6;

export const wordsKey = ({ title, artist }: { title: string; artist: string }) => normalizeText(`${title}|${artist.split(/,\s*|;\s*/)[0]}`);

/** Only letters and numbers, so nobody has to know where the commas are. */
export const plainWords = (text: string) => normalizeText(text).replace(/['’]/g, "").replace(/[^\p{L}\p{N}\p{M}]+/gu, " ").trim();

/** What to keep of a song's lyrics, or null when it has no words. */
export function toSongWords(song: { title: string; artist: string; durationMs: number }, lyrics: LyricsResult | null | undefined): SongWords | null {
  if (!lyrics || lyrics.instrumental || !song.title) return null;
  const timed = lyrics.syncedLines.map(({ text, timeMs }) => ({ text: text.trim(), timeMs })).filter((l) => plainWords(l.text));
  const plain = (lyrics.plainLyrics ?? "").split("\n").map((l) => l.trim()).filter((l) => plainWords(l));
  const lines = timed.length > 0 ? timed.map((l) => l.text) : plain;
  if (lines.length === 0) return null;
  const { title, artist, durationMs } = song;
  return { key: wordsKey(song), title, artist, durationMs, lines, times: timed.length > 0 ? timed.map((l) => Math.round(l.timeMs)) : null };
}

/** One word of this length says enough by itself. */
const LONG_WORD = 10;

/** Whether it's worth looking through lyrics for this: a few words, or a longer one. Japanese and Chinese say more with less. */
export function canFindWords(typed: string): boolean {
  const query = plainWords(typed);
  if (/[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}\p{Script=Thai}]/u.test(query)) return query.replace(/ /g, "").length >= 3;
  return query.length >= (query.includes(" ") ? MIN_LETTERS : LONG_WORD);
}

interface Ready {
  text: string;
  /** Where each line begins in the text. */
  starts: number[];
}
/** Made once for each song, since people search letter by letter. */
const ready = new WeakMap<SongWords, Ready>();

/** All lines as one plain text, with where each begins. */
export function wordsText(song: SongWords): Ready {
  let found = ready.get(song);
  if (!found) {
    const starts: number[] = [];
    let text = " ";
    for (const line of song.lines) {
      starts.push(text.length);
      text += `${plainWords(line)} `;
    }
    ready.set(song, (found = { text, starts }));
  }
  return found;
}

/** Gets songs ready for the first search, a few hundred at a time, because thousands at once would hold up the typing. */
export async function prepareWords(songs: Iterable<SongWords>, rest: () => Promise<unknown>, stopped: () => boolean, atOnce = 200): Promise<void> {
  let n = 0;
  for (const song of songs) {
    if (ready.has(song)) continue;
    wordsText(song);
    if (++n % atOnce > 0) continue;
    await rest();
    if (stopped()) return;
  }
}

/** Songs with these words in a row, also across two lines. Ones where a word is only half typed at the end count too. */
export function findWords(songs: Iterable<SongWords>, typed: string, most: number, wanted: (song: SongWords) => boolean = () => true): FoundWords[] {
  if (!canFindWords(typed)) return [];
  const query = ` ${plainWords(typed)}`;
  const spaceless = !/^[\p{Script=Latin}\p{Script=Cyrillic}\p{Script=Greek}\p{N} ]+$/u.test(query);
  const found: FoundWords[] = [];
  for (const song of songs) {
    const { text, starts } = wordsText(song);
    let at = text.indexOf(query);
    if (at >= 0) at++;
    // Languages without spaces have no word to begin with
    else if (spaceless) at = text.indexOf(query.trim());
    // Only asked about songs that fit, since it takes longer
    if (at < 0 || !wanted(song)) continue;
    let line = 0;
    while (line + 1 < starts.length && starts[line + 1] <= at) line++;
    found.push({ song, line: song.lines[line], timeMs: song.times?.[line] ?? null });
    if (found.length >= most) break;
  }
  return found;
}
