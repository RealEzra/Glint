import { romanizeCyrillic, romanizeGreek } from "@/lib/lyrics/romanize/alphabets";
import { readKanji, type Reading } from "@/lib/lyrics/romanize/furigana";
import { type JapaneseDictionary, readDictionary, romanizeJapanese } from "@/lib/lyrics/romanize/japanese";
import { romanizeKorean } from "@/lib/lyrics/romanize/korean";

const HANGUL = /[\u3131-\u3163\uac00-\ud7a3]/;
const KANA = /[\u3041-\u3096\u30a1-\u30fa]/;
const HAN = /[\u3005\u3400-\u9fff]/;
const CYRILLIC = /[\u0400-\u045f\u0490\u0491]/;
const GREEK = /[\u0370-\u03ff]/;
const JAPANESE_TEXT = /[\u3005\u3041-\u3096\u30a1-\u30fc\u3400-\u9fff]+/g;

const count = (text: string, letter: RegExp) => text.match(new RegExp(letter, "g"))?.length ?? 0;

export const canRomanize = (text: string) => [HANGUL, KANA, HAN, CYRILLIC, GREEK].some((letters) => letters.test(text));

/** Whose language the Chinese characters of a song are in. Korean songs rarely have any, and then they're left alone. */
export function hanLanguage(song: string): "ja" | "zh" | "ko" | null {
  if (!HAN.test(song)) return KANA.test(song) ? "ja" : null;
  const kana = count(song, KANA);
  const han = count(song, HAN);
  // A Chinese song can have a line or a の in Japanese, while Japanese always has plenty of kana
  if (kana > 0 && kana * 8 >= han) return "ja";
  return count(song, HANGUL) > han ? "ko" : "zh";
}

const PUNCTUATION: Record<string, string> = {
  "、": ", ", "。": ". ", "，": ", ", "！": "! ", "？": "? ", "：": ": ", "；": "; ", "・": " ", "…": "… ",
  "「": " “", "」": "” ", "『": " “", "』": "” ", "（": " (", "）": ") ", "【": " [", "】": "] ", "《": " “", "》": "” ", "〜": "~", "～": "~", "　": " ",
};

function tidy(text: string) {
  return text
    .replace(/[、。，！？：；・…「」『』（）【】《》〜～\u3000]/g, (c) => PUNCTUATION[c])
    .replace(/\s+/g, " ")
    .replace(/([“([]) /g, "$1")
    .replace(/ ([”)\],.!?:;…~])/g, "$1")
    .trim();
}

export interface Readers {
  japanese?: JapaneseDictionary;
  /** Reads Chinese characters, with a space between syllables. */
  chinese?: (text: string) => string;
}

/** One line in Latin letters, or null when it already is or can't be read. */
export function romanizeLine(line: string, song: string, readers: Readers): string | null {
  // Half-width kana and full-width letters are only other shapes of the usual ones
  let text = line.replace(/[\uff10-\uff5a\uff66-\uff9f]+/g, (part) => part.normalize("NFKC"));
  const { japanese, chinese } = readers;
  const language = hanLanguage(song);
  if (japanese && (language === "ja" || KANA.test(text))) {
    text = text.replace(JAPANESE_TEXT, (part) => (language === "ja" || KANA.test(part) ? ` ${romanizeJapanese(japanese, part)} ` : part));
  }
  if (chinese && language === "zh") text = text.replace(/[\u3400-\u9fff]+/g, (part) => ` ${chinese(part)} `);
  if (HANGUL.test(text)) text = romanizeKorean(text);
  if (CYRILLIC.test(text)) text = romanizeCyrillic(text, song);
  if (GREEK.test(text)) text = romanizeGreek(text);
  const latin = tidy(text);
  return latin && latin !== tidy(line) ? latin : null;
}

let dictionary: Promise<JapaneseDictionary> | null = null;

function loadJapanese() {
  dictionary ??= (async () => {
    const response = await fetch(new URL("./japanese.bin", import.meta.url));
    if (!response.ok || !response.body) throw new Error("Couldn't load the Japanese dictionary");
    const unpacked = response.body.pipeThrough(new DecompressionStream("gzip"));
    return readDictionary(new Uint8Array(await new Response(unpacked).arrayBuffer()));
  })().catch((e) => {
    // Try again with the next song
    dictionary = null;
    throw e;
  });
  return dictionary;
}

async function loadChinese() {
  const { pinyin } = await import("pinyin-pro");
  return (text: string) => pinyin(text, { traditional: true });
}

export const canReadKanji = (song: string) => HAN.test(song) && KANA.test(song);

/** How the kanji in a song's lines are read, for the lines that have any. */
export async function readSongKanji(lines: string[]): Promise<Map<string, Reading[]>> {
  const song = lines.join("\n");
  const japanese = await loadJapanese();
  const mixed = hanLanguage(song) !== "ja";
  const read = new Map<string, Reading[]>();
  for (const line of new Set(lines)) {
    const readings = HAN.test(line) ? readKanji(japanese, line, mixed) : [];
    if (readings.length > 0) read.set(line, readings);
  }
  return read;
}

/** Reads all lines of a song. The result has an entry for each line that wasn't in Latin letters. */
export async function romanizeSong(lines: string[]): Promise<Map<string, string>> {
  const song = lines.join("\n");
  const [japanese, chinese] = await Promise.all([
    KANA.test(song) ? loadJapanese() : undefined,
    hanLanguage(song) === "zh" ? loadChinese() : undefined,
  ]);
  const latin = new Map<string, string>();
  for (const line of new Set(lines)) {
    const text = canRomanize(line) ? romanizeLine(line, song, { japanese, chinese }) : null;
    if (text) latin.set(line, text);
  }
  return latin;
}
