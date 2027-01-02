import { expect, test } from "bun:test";
import { createWheelSteps } from "../src/lib/wheelSteps";

const run = (events: [delta: number, at: number][]) => {
  const step = createWheelSteps();
  return events.map(([delta, at]) => step(delta, at)).filter((s) => s !== 0);
};

test("each notch of a mouse wheel is a step", () => {
  expect(run([[100, 0], [100, 110], [100, 220], [-100, 600]])).toEqual([1, 1, 1, -1]);
});

test("a swipe on a trackpad is one step, however long it runs out", () => {
  const swipe = Array.from({ length: 60 }, (_, i): [number, number] => [Math.round(90 * 0.93 ** i) + (i % 2), i * 16]);
  expect(run(swipe)).toEqual([1]);
  // The next one begins before the first has ended
  expect(run([...swipe.slice(0, 30), ...swipe.map(([d, at]): [number, number] => [d, at + 480])])).toEqual([1, 1]);
});
