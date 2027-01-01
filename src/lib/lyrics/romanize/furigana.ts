import { type JapaneseDictionary, splitWords } from "@/lib/lyrics/romanize/japanese";
import type { Word } from "@/lib/lyrics/words";

/** How some of a line's characters are read, in hiragana. */
export interface Reading {
  from: number;
  to: number;
  kana: string;
}

const KANJI = /[\u3005\u3400-\u9fff]+/g;
const JAPANESE_TEXT = /[\u3005\u3041-\u3096\u30a1-\u30fc\u3400-\u9fff]+/g;
const HAS_KANA = /[\u3041-\u3096\u30a1-\u30fa]/;
const hasKanji = (text: string) => /[\u3005\u3400-\u9fff]/.test(text);

const toHiragana = (text: string) => text.replace(/[\u30a1-\u30f6]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 0x60));

/** Only the kanji of a word need a reading: トリケス for 取り消す is と above 取 and け above 消. */
function readWord(word: string, reading: string): Reading[] {
  const kana = toHiragana(reading);
  if (!hasKanji(word) || hasKanji(kana)) return [];
  const runs = [...word.matchAll(KANJI)];
  const around = word.split(KANJI).map((part) => toHiragana(part));
  const fits = new RegExp(`^${around.join("(.+?)")}$`).exec(kana);
  // The kana in the word are said another way, so the reading is for all of it
  if (!fits) return [{ from: 0, to: word.length, kana }];
  return runs.map((run, i) => ({ from: run.index, to: run.index + run[0].length, kana: fits[i + 1] }));
}

/** The readings of the kanji in a line. With `mixed`, kanji without any kana around them are Chinese and stay as they are. */
export function readKanji(dict: JapaneseDictionary, line: string, mixed: boolean): Reading[] {
  return [...line.matchAll(JAPANESE_TEXT)].flatMap(({ 0: part, index }) => {
    if (!hasKanji(part) || (mixed && !HAS_KANA.test(part))) return [];
    let at = index;
    return splitWords(dict, part).flatMap(({ text, reading }) => {
      const start = at;
      at += text.length;
      return readWord(text, reading).map((r) => ({ ...r, from: start + r.from, to: start + r.to }));
    });
  });
}

export interface Piece {
  text: string;
  kana?: string;
}

/** The part of a reading that goes with some of its characters, for words that are lit up one character at a time. */
function share({ from, to, kana }: Reading, start: number, end: number): string {
  const at = (index: number) => Math.round(((index - from) / (to - from)) * kana.length);
  return kana.slice(at(Math.max(from, start)), at(Math.min(to, end)));
}

/** Puts the readings of a line above the words it's shown in. */
export function readWords(line: string, words: readonly Pick<Word, "text">[], readings: readonly Reading[]): Piece[][] {
  let after = 0;
  return words.map(({ text }) => {
    const start = line.indexOf(text, after);
    if (start < 0) return [{ text }];
    const end = (after = start + text.length);
    const pieces: Piece[] = [];
    let at = start;
    for (const reading of readings) {
      const from = Math.max(reading.from, start);
      const to = Math.min(reading.to, end);
      if (from >= to) continue;
      if (from > at) pieces.push({ text: line.slice(at, from) });
      pieces.push({ text: line.slice(from, to), kana: share(reading, start, end) || undefined });
      at = to;
    }
    if (at < end) pieces.push({ text: line.slice(at, end) });
    return pieces;
  });
}
