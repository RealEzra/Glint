import { expect, test } from "bun:test";
import { mergeSentences, padWords, readSentences, sameWords, type Sentence, sentenceText } from "../src/lib/lyrics/sentences";
import { readRemixes } from "../src/lib/studio/remix";

const word = (text: string, start: number, space = true) => ({ text, space, start, end: start + 0.5 });
const sentence = (id: string, pad: number | null = null): Sentence => ({
  id, pad, words: [word("new", 4), word("day", 1)], onBeat: true, createdAt: Number(id), path: "a.mp3", title: "A", artist: "B", album: "C", durationMs: 1000,
});

test("saved sentences are read again, without the damaged ones", () => {
  const good = sentence("1", 3);
  const read = readSentences(JSON.parse(JSON.stringify([good, good, { ...good, id: "2", words: [{ text: "x", start: 3, end: 2 }] }, { ...good, id: "3", pad: 99 }, null, "x"])));
  expect(read).toEqual([good, { ...good, id: "3", pad: null }]);
  expect(readSentences({})).toEqual([]);
});

test("a sentence is written like its language", () => {
  expect(sentenceText([word("one", 1), word("day", 0, false)])).toBe("one day");
  expect(sentenceText([word("今日", 1, false), word("は", 0, false)])).toBe("今日は");
});

test("only the same pieces in the same order are the same sentence", () => {
  const { words } = sentence("1");
  expect([sameWords(words, [...words]), sameWords(words, [...words].reverse()), sameWords(words, [])]).toEqual([true, false, false]);
});

test("a backup only adds sentences that aren't here", () => {
  const mine = sentence("2", 1);
  expect(mergeSentences([mine], [{ ...mine, pad: null }, sentence("3")]).map((s) => [s.id, s.pad])).toEqual([["3", null], ["2", 1]]);
});

test("a remix remembers the sentences on its pads", () => {
  const words = padWords([sentence("1", 3), sentence("2")]);
  expect(words).toEqual([{ pad: 3, text: "new day", pieces: [{ start: 4, end: 4.5 }, { start: 1, end: 1.5 }], onBeat: true }]);
  const remix = { id: "r", path: "a.mp3", fromMs: 0, toMs: 5000, moves: [{ at: 0, cut: { start: 1, each: 0.5, beats: 1, words: [...words, { pad: 50, pieces: [] }] } }] };
  const [read] = readRemixes([remix]);
  expect((read.moves[0] as { cut: { words: unknown[] } }).cut.words).toMatchObject([{ pad: 3, text: "new day", onBeat: true }]);
});
