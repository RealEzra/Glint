import { afterEach, expect, test } from "bun:test";
import { shiftLines } from "../src/lib/lyrics/computerLyrics";
import { setInterlude } from "../src/lib/lyrics/interlude";
import { parseSyncedLrc } from "../src/lib/lyrics/lrclib";
import { toLrc } from "../src/lib/lyrics/songLyrics";
import { buildTimeline, isJump, itemAt, itemProgress, longBreaks, seekTarget } from "../src/lib/lyrics/timeline";
import { byCharacter, splitWords, sungWords } from "../src/lib/lyrics/words";

const words = (lrc: string) => parseSyncedLrc(lrc)[0].words;
const asLrc = (lrc: string) =>
  toLrc({ id: 0, trackName: "", artistName: "", instrumental: false, plainLyrics: null, syncedLines: parseSyncedLrc(lrc) });

test("reads word times in the forms files use", () => {
  expect(words("[00:12.00]<00:12.00>Two <00:12.50>words<00:13.00>")).toEqual([
    { timeMs: 12_000, text: "Two " },
    { timeMs: 12_500, text: "words", endMs: 13_000 },
  ]);
  // The first word goes with the line, spaces are on both sides
  expect(words("[00:12.00] Two <00:12.50> words")).toEqual([{ timeMs: 12_000, text: "Two " }, { timeMs: 12_500, text: "words" }]);
  // Syllables, and a pause between words
  expect(words("[00:12.00]<00:12.00>Stran<00:12.20>gers<00:12.40> <00:13.00>in")).toEqual([
    { timeMs: 12_000, text: "Stran" },
    { timeMs: 12_200, text: "gers ", endMs: 12_400 },
    { timeMs: 13_000, text: "in" },
  ]);
  for (const line of parseSyncedLrc("[00:01.00] <00:01.00>  A  <00:01.50>  b<00:01.70>c  \n[00:05.00]Plain")) {
    if (line.words) expect(line.words.map((w) => w.text).join("")).toBe(line.text);
  }
});

test("word times that can't be right are left out, and the line stays", () => {
  for (const bad of ["<00:12.00>One <00:11.00>two", "<00:00.00>One <00:00.50>two", "<00:12.00>One <00:12.00>two", "<00:12.00>One two", "<00:12.00>", "<12>One <x>two"]) {
    const [line] = parseSyncedLrc(`[00:12.00]${bad}`);
    expect(line.words).toBeUndefined();
    expect(line.timeMs).toBe(12_000);
  }
  // Later than the next line, or for words that were changed since
  const late = parseSyncedLrc("[00:01.00]<00:01.00>One <00:09.00>two\n[00:03.00]Next");
  expect(buildTimeline(late, 10_000)[0].words).toBeUndefined();
  const [line] = parseSyncedLrc("[00:01.00]<00:01.00>One <00:02.00>two");
  expect(buildTimeline([{ ...line, text: "Uno due" }], 10_000)[0].words).toBeUndefined();
});

test("offsets and repeated lines move the word times too", () => {
  const times = (lrc: string) => parseSyncedLrc(lrc).map((l) => [l.timeMs, ...(l.words ?? []).flatMap((w) => [w.timeMs, w.endMs])]);
  expect(times("[offset:+500]\n[00:02.00]<00:02.00>A <00:03.00>b<00:04.00>")).toEqual([[1500, 1500, undefined, 2500, 3500]]);
  expect(times("[offset:-500]\n[00:02.00]<00:02.00>A <00:03.00>b")).toEqual([[2500, 2500, undefined, 3500, undefined]]);
  const chorus = [[10_000, 10_000, undefined, 11_000, undefined], [60_000, 60_000, undefined, 61_000, undefined]];
  expect(times("[00:10.00][01:00.00]<00:10.00>A <00:11.00>b")).toEqual(chorus);
  expect(times("[00:10.00][01:00.00]<01:00.00>A <01:01.00>b")).toEqual(chorus);
  const [moved] = shiftLines(parseSyncedLrc("[00:01.00]<00:01.00>A <00:03.00>b<00:04.00>"), 2000);
  expect(moved).toEqual({ timeMs: 0, text: "A b", words: [{ timeMs: 0, text: "A " }, { timeMs: 1000, text: "b", endMs: 2000 }] });
});

test("lyrics with word times stay the same as text and back", () => {
  const lrc = "[00:12.00]<00:12.00>Stran<00:12.20>gers<00:12.40> <00:13.00>in<00:13.90>\n[00:15.00]Plain\n[00:20.00]";
  expect(asLrc(lrc)).toBe(lrc);
  expect(parseSyncedLrc(asLrc(lrc))).toEqual(parseSyncedLrc(lrc));
});

test("splits lines into words, also without spaces", () => {
  const text = (line: string, split?: typeof byCharacter) => splitWords(line, split).map((w) => w.text);
  expect(splitWords("Hello,  my friend")).toEqual([{ text: "Hello,", space: true }, { text: "my", space: true }, { text: "friend", space: false }]);
  for (const line of ["夜空に咲く花、綺麗だね。", "我爱你 今天晚上", "「君の名は」baby", "ฉันรักเธอมาก"]) {
    const parts = splitWords(line);
    expect(parts.length).toBeGreaterThan(2);
    expect(parts.map((w) => w.text + (w.space ? " " : "")).join("")).toBe(line);
    expect(parts.every((w) => !/^[、。」]/.test(w.text))).toBe(true);
  }
  // Without Intl.Segmenter
  expect(text("「きょう、」love", byCharacter)).toEqual(["「きょ", "う、」", "love"]);
  expect(text("スーパー", byCharacter)).toEqual(["スー", "パー"]);
  expect(text("、。", byCharacter)).toEqual(["、。"]);
  expect(splitWords("")).toEqual([]);
});

test("words use their own times, or share the line's", () => {
  const [item] = buildTimeline(parseSyncedLrc("[00:01.00]<00:01.00>Stran<00:01.20>gers <00:02.00>in the<00:03.00>"), 4000);
  const sung = sungWords(item);
  expect(sung.map((w) => [w.text, w.space])).toEqual([["Stran", false], ["gers", true], ["in", true], ["the", false]]);
  expect(sung.slice(0, 3).map((w) => w.startMs)).toEqual([1000, 1200, 2000]);
  expect(sung[3].endMs).toBe(3000);
  expect(item.endMs).toBe(3000);

  const guessed = sungWords({ timeMs: 1000, endMs: 5000, text: "愛してる, forever" });
  expect(guessed[0].startMs).toBe(1000);
  guessed.reduce((before, w) => (expect(w.startMs).toBeGreaterThanOrEqual(before.endMs), w));
  expect(guessed[guessed.length - 1].endMs).toBeCloseTo(5000);
});

test("long pauses become instrumental parts", () => {
  const lines = [{ timeMs: 9000, text: "One" }, { timeMs: 12_000, text: "Two" }, { timeMs: 40_000, text: "Three" }, { timeMs: 43_000, text: "♪" }];
  expect(buildTimeline(lines, 60_000).map((i) => [i.kind, i.timeMs, i.endMs])).toEqual([
    ["interlude", 0, 9000],
    ["lyric", 9000, 11_600],
    ["lyric", 12_000, 15_500],
    ["interlude", 15_500, 40_000],
    ["lyric", 40_000, 42_600],
    ["interlude", 43_000, 60_000],
  ]);
  expect(buildTimeline(lines, 60_000, false).every((i) => i.kind === "lyric")).toBe(true);
  expect(buildTimeline([], 60_000)).toEqual([]);
  // With word times, the pause starts right after the last word
  const timed = parseSyncedLrc("[00:01.00]<00:01.00>A <00:02.00>b<00:03.00>\n[00:08.00]Next");
  expect(buildTimeline(timed, 10_000)[1]).toMatchObject({ kind: "interlude", timeMs: 3000, endMs: 8000 });

  expect(longBreaks(lines, 60_000).map((b) => b.timeMs)).toEqual([0, 15_500, 43_000]);
  expect(longBreaks([{ timeMs: 5000, text: "One" }, { timeMs: 8000, text: "Two" }], 12_000)).toEqual([]);
  // The end of a song without a known length isn't a break
  expect(longBreaks([{ timeMs: 0, text: "One" }], 0)).toEqual([]);
});

test("a clicked line is the current one, whatever the timing", () => {
  const timeline = buildTimeline([{ timeMs: 1000, text: "A" }, { timeMs: 4000, text: "B" }, { timeMs: 8000, text: "C" }], 12_000);
  for (const offset of [0, 1500, -1500, 0.4, -0.4]) {
    timeline.forEach((item, i) => {
      expect(itemAt(timeline, seekTarget(item.timeMs, offset) + offset)).toBe(seekTarget(item.timeMs, offset) === 0 ? itemAt(timeline, Math.max(item.timeMs, offset)) : i);
    });
  }
  expect(seekTarget(1000, 1500)).toBe(0);
  expect(seekTarget(4000, 1500)).toBe(2500);
  expect(seekTarget(4000, -1500)).toBe(5500);
  expect(itemAt(timeline, 500)).toBe(-1);
  expect(itemProgress(timeline[0], 0)).toBe(0);
  expect(itemProgress(timeline[0], 99_000)).toBe(1);
});

test("dragging is told apart from the song playing on", () => {
  const at = (progressMs: number, progressUpdatedAt: number, speed = 1) => ({ progressMs, progressUpdatedAt, speed });
  expect(isJump(at(5000, 1000), at(6000, 2000))).toBe(false);
  expect(isJump(at(5000, 1000, 1.5), at(6500, 2000, 1.5))).toBe(false);
  expect(isJump(at(5000, 1000), at(5300, 1010))).toBe(true);
  expect(isJump(at(5000, 1000), at(4900, 1010))).toBe(true);
});

const realWindow = globalThis.window;
afterEach(() => {
  globalThis.window = realWindow;
});

test("a break is announced once, however many places show lyrics", () => {
  const heard: boolean[] = [];
  globalThis.window = { dispatchEvent: (e: CustomEvent) => heard.push(e.detail.active) } as never;
  const [a, b] = [{}, {}];
  setInterlude(a, false);
  setInterlude(a, true);
  setInterlude(a, true);
  setInterlude(b, true);
  setInterlude(a, false);
  setInterlude(b, false);
  setInterlude(b, false);
  expect(heard).toEqual([true, false]);
});
