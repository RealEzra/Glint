import { expect, test } from "bun:test";
import { secondsToBeat } from "../src/lib/local/beatMatch";
import { BUILD_BEATS, dropWait, tensionAt } from "../src/lib/local/buildUp";

test("a build-up only gets more tense, and stays at the top", () => {
  const steps = Array.from({ length: BUILD_BEATS * 4 + 1 }, (_, i) => tensionAt(i / 4));
  steps.slice(1).forEach((now, i) => {
    expect(now.highPass).toBeGreaterThan(steps[i].highPass);
    expect(now.level).toBeLessThan(steps[i].level);
    expect(now.hiss).toBeGreaterThan(steps[i].hiss);
  });
  expect(tensionAt(BUILD_BEATS * 5)).toEqual(tensionAt(BUILD_BEATS));
  // The song is untouched at first, then goes around in shorter and shorter pieces
  expect([0, 1.9, 2, 4, 6, 7, 40].map((beats) => tensionAt(beats).repeat)).toEqual([0, 0, 1, 0.5, 0.25, 0.125, 0.125]);
});

test("the drop comes with the song's next beat, but not too soon to hear it coming", () => {
  const grid = { bpm: 120, beatAt: 0.1, rate: 1 };
  expect(secondsToBeat(grid, 10.3)).toBeCloseTo(0.3);
  expect(dropWait(secondsToBeat(grid, 10.3), 0.5)).toBeCloseTo(0.3);
  expect(dropWait(secondsToBeat(grid, 10.05), 0.5)).toBeCloseTo(0.55);
  // Played twice as fast, the beats come twice as fast
  expect(secondsToBeat({ ...grid, rate: 2 }, 10.3)).toBeCloseTo(0.15);
});
