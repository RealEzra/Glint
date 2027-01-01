import { expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import { type Reading, readKanji, readWords } from "@/lib/lyrics/romanize/furigana";
import { readDictionary } from "@/lib/lyrics/romanize/japanese";
import { splitWords } from "@/lib/lyrics/words";

const file = readFileSync(new URL("../src/lib/lyrics/romanize/japanese.bin", import.meta.url));
const japanese = readDictionary(new Uint8Array(gunzipSync(file)));
const read = (line: string, mixed = false) => readKanji(japanese, line, mixed);
const short = (line: string, readings: Reading[]) => readings.map((r) => `${line.slice(r.from, r.to)}=${r.kana}`).join(" ");

test("only the kanji of a word get a reading", () => {
  for (const [line, readings] of Object.entries({
    夜の海に灯りがひとつ: "夜=よる 海=うみ 灯=あか",
    もう二度と会えないと分かっていたのに: "二度=にど 会=あ 分=わ",
    取り消す: "取=と 消=け",
    お前と人々: "前=まえ 人々=ひとびと",
    二人で: "二人=ふたり",
    "今日は Hello 世界": "今日=きょう 世界=せかい",
    ひらがなとカタカナ: "",
    Hello: "",
  })) expect([line, short(line, read(line))]).toEqual([line, readings]);
});

test("Chinese lines in a Chinese song stay as they are", () => {
  expect(read("月亮代表我的心", true)).toEqual([]);
  expect(short("君の声", read("君の声", true))).toBe("君=きみ 声=こえ");
});

test("the readings land on the words that are lit up, wherever those are split", () => {
  const line = "二人で 志を立てる";
  const readings = read(line);
  const show = (words: string[]) => readWords(line, words.map((text) => ({ text })), readings).map((w) => w.map((p) => (p.kana ? `${p.text}(${p.kana})` : p.text)).join("")).join("|");
  expect(show(["二人で", "志を", "立てる"])).toBe("二人(ふたり)で|志(こころざし)を|立(た)てる");
  // One character at a time, as some files have it
  expect(show([..."二人で志を立てる"])).toBe("二(ふた)|人(り)|で|志(こころざし)|を|立(た)|て|る");
  for (const text of ["夜の海に灯りがひとつ", line, "また明日、ここで会おう！"]) {
    const words = splitWords(text);
    expect(readWords(text, words, read(text)).map((w) => w.map((p) => p.text).join(""))).toEqual(words.map((w) => w.text));
  }
});
