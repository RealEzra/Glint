import { expect, test } from "bun:test";
import { countIn } from "../src/lib/karaoke/countIn";
import { buildTimeline } from "../src/lib/lyrics/timeline";

const timeline = buildTimeline(
  [
    { timeMs: 10_000, text: "First line" },
    { timeMs: 13_000, text: "Second line" },
    { timeMs: 16_000, text: "" },
    { timeMs: 30_000, text: "After the solo" },
  ],
  60_000
);

test("counts down before the first words and after a long break", () => {
  expect(countIn(timeline, 0)).toBe(null);
  expect(countIn(timeline, 7000)).toBe(3);
  expect(countIn(timeline, 8500)).toBe(2);
  expect(countIn(timeline, 9999)).toBe(1);
  expect(countIn(timeline, 10_000)).toBe(null);
  // No break before this one
  expect(countIn(timeline, 12_500)).toBe(null);
  expect(countIn(timeline, 20_000)).toBe(null);
  expect(countIn(timeline, 28_100)).toBe(2);
  expect(countIn(timeline, 40_000)).toBe(null);
  expect(countIn([], 0)).toBe(null);
});

test("a song that starts to sing right away has no time to count", () => {
  expect(countIn(buildTimeline([{ timeMs: 1500, text: "Now" }], 60_000), 0)).toBe(null);
});
