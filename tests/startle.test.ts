import { expect, test } from "bun:test";
import { LoudWatch } from "../src/lib/party/startle";

const MINUTE = 60_000;
const hear = (steps: [volume: number, at: number][], watch = new LoudWatch()) => steps.map(([volume, at]) => watch.add(volume, at));

test("only quiet to very loud in one move is a fright", () => {
  // A click, and a hand that drags
  expect(hear([[20, 0], [90, 60_000]])).toEqual([false, true]);
  expect(hear([[20, 0], [25, 5000], [45, 5200], [70, 5400], [85, 5600]])).toEqual([false, false, false, false, true]);
  // Slowly, not far enough, or loud before
  expect(hear([[20, 0], [45, 1000], [65, 2500], [85, 4000]])).not.toContain(true);
  expect(hear([[20, 0], [70, 100]])).not.toContain(true);
  expect(hear([[60, 0], [100, 100]])).not.toContain(true);
  // When Glint opens
  expect(hear([[95, 0]])).not.toContain(true);
});

test("they have their peace for ten minutes after one", () => {
  const watch = new LoudWatch();
  expect(hear([[10, 0], [95, 100], [10, MINUTE], [95, MINUTE + 100]], watch)).toEqual([false, true, false, false]);
  expect(hear([[10, 11 * MINUTE], [95, 11 * MINUTE + 100]], watch)).toEqual([false, true]);
});
