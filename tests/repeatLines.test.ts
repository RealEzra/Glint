import { expect, test } from "bun:test";
import type { LyricLine } from "../src/lib/lyrics/lrclib";
import { partOfLines, verseAt } from "../src/lib/lyrics/verse";
import { labelAt, markNear, seekMarks } from "../src/lib/player/seekMarks";

/** One line each 4 seconds. An empty one is a gap. */
const lines = (...texts: string[]): LyricLine[] => texts.map((text, i) => ({ timeMs: 10_000 + i * 4000, text: text || "♪" }));
const at = (i: number) => 10_000 + i * 4000;

test("a verse goes from one gap to the next", () => {
  const song = lines("a", "b", "", "c", "d", "e");
  expect(verseAt(song, null, at(1) + 500)).toEqual({ first: at(0), last: at(1) });
  // In the gap, the verse that was just sung
  expect(verseAt(song, null, at(2) + 500)).toEqual({ first: at(0), last: at(1) });
  expect(verseAt(song, null, at(5) + 60_000)).toEqual({ first: at(3), last: at(5) });
  // Before anyone sings
  expect(verseAt(song, null, 0)).toEqual({ first: at(0), last: at(1) });
  expect(verseAt(lines("", ""), null, 0)).toBeNull();
});

test("a long pause also starts a new verse", () => {
  const song = [...lines("a", "b"), { timeMs: 40_000, text: "c" }, { timeMs: 43_000, text: "d" }];
  expect(verseAt(song, null, 41_000)).toEqual({ first: 40_000, last: 43_000 });
});

test("the untimed lyrics tell where verses start when the timed ones have no gaps", () => {
  const song = lines("One", "Two", "Three", "Four", "Five");
  expect(verseAt(song, "One\nTwo\n\n[Chorus]\nThree!\nFour\nFive", at(3))).toEqual({ first: at(2), last: at(4) });
  // Other words, so they say nothing about these lines
  expect(verseAt(song, "One\nTwo\n\nSomething else\nFour\nFive", at(3))).toEqual({ first: at(0), last: at(4) });
});

test("lyrics without any gaps are repeated in parts", () => {
  const song = lines(...Array.from({ length: 30 }, (_, i) => `line ${i}`));
  expect(verseAt(song, null, at(9))).toEqual({ first: at(8), last: at(11) });
  expect(verseAt(song, null, at(29))).toEqual({ first: at(28), last: at(29) });
});

test("repeating lines ends before the next one, and follows the timing people set", () => {
  const song = lines("a", "b", "c");
  expect(partOfLines(song, at(0), at(1), 60_000, 0)).toEqual({ from: at(0) - 200, to: at(2) - 100 });
  expect(partOfLines(song, at(1), at(0), 60_000, 0)).toEqual({ from: at(0) - 200, to: at(2) - 100 });
  expect(partOfLines(song, at(0), at(0), 60_000, 300)).toEqual({ from: at(0) - 500, to: at(1) - 400 });
  // The first line can be right at the start
  expect(partOfLines([{ timeMs: 0, text: "a" }, ...song], 0, 0, 60_000, 0)?.from).toBe(0);
  expect(partOfLines(song, 1, 2, 60_000, 0)).toBeNull();
});

test("the last line of a song doesn't let the next song start", () => {
  const song = lines("a", "b");
  const part = partOfLines(song, at(1), at(1), at(1) + 2000, 0)!;
  expect(part.to).toBeLessThanOrEqual(at(1) + 1500);
  expect(part.to).toBeGreaterThan(part.from + 500);
  // With time left, the pause after it isn't repeated
  expect(partOfLines(song, at(1), at(1), 300_000, 0)!.to).toBeLessThan(at(1) + 8000);
});

const saved = {
  durationMs: 100_000,
  bookmarks: [{ id: "b1", timeMs: 20_000, label: "Solo" }, { id: "b2", timeMs: 150_000, label: "Not in this version" }],
  moments: [{ id: "m1", startMs: 18_000, lengthMs: 15_000, note: "" }, { id: "m2", startMs: 90_000, lengthMs: 20_000, note: "The end" }],
  loop: { from: 40_000, to: 50_000 },
};

test("the seek bar shows what fits in the song", () => {
  const marks = seekMarks(saved);
  expect(marks.map((m) => m.id)).toEqual(["loop", "m1", "m2", "b1"]);
  expect(marks[2]).toMatchObject({ fromMs: 90_000, toMs: 100_000, label: "The end" });
  expect(seekMarks({ ...saved, durationMs: 0 })).toEqual([]);
});

test("a click goes to the closest bookmark or moment, and never to a loop", () => {
  const marks = seekMarks(saved);
  expect(markNear(marks, 19_500, 1000)?.id).toBe("b1");
  expect(markNear(marks, 18_300, 1000)?.id).toBe("m1");
  expect(markNear(marks, 25_000, 1000)).toBeNull();
  expect(markNear(marks, 40_000, 1000)).toBeNull();
  expect([labelAt(marks, 20_200, 1000), labelAt(marks, 28_000, 1000), labelAt(marks, 45_000, 1000)]).toEqual(["Solo", "Moment", null]);
});
