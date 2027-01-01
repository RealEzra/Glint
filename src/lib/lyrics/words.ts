import type { TimedWord } from "@/lib/lyrics/computerLyrics";

/** Scripts that don't put spaces between words. */
const NO_SPACES = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Thai}\p{Script=Lao}\p{Script=Khmer}\p{Script=Myanmar}]/u;
/** One character each, with the small kana, marks and long-vowel signs that belong to it. */
const CHARACTERS = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}][\p{M}ーぁぃぅぇぉっゃゅょゎァィゥェォッャュョヮ]*|[^\p{L}\p{N}]+|[^\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}]+/gu;
const WIDE = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}]/gu;
const HAS_WORD = /[\p{L}\p{N}]/u;
const OPENS = /[\p{Ps}\p{Pi}]$/u;

export interface Word {
  text: string;
  /** A space follows. Syllables and words in Japanese or Chinese follow each other without one. */
  space: boolean;
}

type Segment = (text: string) => string[];

/** Older webviews and Firefox don't have Intl.Segmenter. */
function wordSegmenter(): Segment | null {
  const { Segmenter } = Intl as unknown as {
    Segmenter?: new (locale?: string, options?: object) => { segment: (text: string) => Iterable<{ segment: string }> };
  };
  if (!Segmenter) return null;
  const segmenter = new Segmenter(undefined, { granularity: "word" });
  return (text) => Array.from(segmenter.segment(text), (s) => s.segment);
}

let segment: Segment | null | undefined;

export const byCharacter: Segment = (text) => text.match(CHARACTERS) ?? [text];

export const hasSpacelessWords = (text: string) => NO_SPACES.test(text);

/** Punctuation stays with its word, so it never starts a row on its own. */
function keepPunctuation(parts: string[]): string[] {
  const words: string[] = [];
  let open = "";
  for (const part of parts) {
    if (HAS_WORD.test(part)) {
      words.push(open + part);
      open = "";
    } else if (words.length === 0 || open || OPENS.test(part)) open += part;
    else words[words.length - 1] += part;
  }
  if (open && words.length > 0) words[words.length - 1] += open;
  else if (open) words.push(open);
  return words;
}

/** The words of a line, for lighting them up one after another. */
export function splitWords(text: string, split?: Segment): Word[] {
  const chunks = text.split(/\s+/).filter(Boolean);
  return chunks.flatMap((chunk, i) => {
    if (segment === undefined) segment = wordSegmenter();
    const parts = hasSpacelessWords(chunk) ? keepPunctuation((split ?? segment ?? byCharacter)(chunk)) : [chunk];
    return parts.map((part, j) => ({ text: part, space: j === parts.length - 1 && i < chunks.length - 1 }));
  });
}

/** About how long a word takes to sing, and the breath after it. */
function weigh(word: string): { sung: number; slot: number } {
  // One of these characters is a whole syllable or more
  const letters = (word.match(/[\p{L}\p{N}]/gu)?.length ?? 0) + (word.match(WIDE)?.length ?? 0);
  const sung = Math.max(1.5, letters + 1.2);
  const pause = /[,;—–、，；-]$/.test(word) ? 2.8 : /[.!?。！？]$/.test(word) ? 3.2 : 0;
  return { sung, slot: sung + pause };
}

export interface SungWord extends Word {
  startMs: number;
  endMs: number;
}

function spread(text: string, startMs: number, endMs: number): SungWord[] {
  const words = splitWords(text);
  const weights = words.map((w) => weigh(w.text));
  const total = weights.reduce((sum, w) => sum + w.slot, 0);
  let before = 0;
  return words.map((word, i) => {
    const at = (weight: number) => startMs + (weight / total) * (endMs - startMs);
    const sung = { ...word, startMs: at(before), endMs: at(before + weights[i].sung) };
    before += weights[i].slot;
    return sung;
  });
}

/** When each word is sung: the times in the file, or a guess from how long the words are. */
export function sungWords({ timeMs, endMs, text, words }: { timeMs: number; endMs: number; text: string; words?: TimedWord[] }): SungWord[] {
  if (!words) return spread(text, timeMs, endMs);
  const sung: SungWord[] = [];
  words.forEach((word, i) => {
    const end = Math.max(word.timeMs, word.endMs ?? words[i + 1]?.timeMs ?? endMs);
    const parts = spread(word.text, word.timeMs, end);
    if (sung.length > 0 && /^\s/.test(word.text)) sung[sung.length - 1].space = true;
    if (parts.length > 0 && i < words.length - 1 && /\s$/.test(word.text)) parts[parts.length - 1].space = true;
    sung.push(...parts);
  });
  return sung;
}
