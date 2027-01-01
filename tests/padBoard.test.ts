import { expect, test } from "bun:test";
import { cutBefore, PADS, padWait, shapesOf } from "../src/lib/local/padBoard";

test("the pads get the eight pieces that were just heard, cut on the beat", () => {
  // At 120 beats a minute, with a beat at 0.1 seconds, the last one before 20.3 is at 20.1
  const { start, each } = cutBefore(20.3, 120, 0.1, 1);
  expect(each).toBe(0.5);
  expect(start + PADS * each).toBeCloseTo(20.1);
  expect(cutBefore(20.3, 120, 0.1, 2).start).toBeCloseTo(12.1);
  // Close to the start there aren't enough beats yet, so it begins with the first one
  expect(cutBefore(2, 120, 0.1, 1).start).toBeCloseTo(0.1);
  expect(cutBefore(4.1, 120, 0.1, 1).start).toBeCloseTo(0.1);
});

test("pads wait for the next step, unless someone was only a little late", () => {
  expect(padWait(0.05, 0.125)).toBeCloseTo(0.05);
  expect(padWait(0.11, 0.125)).toBe(0);
  expect(padWait(0, 0.125)).toBe(0);
  // Very short steps still leave something to wait for
  expect(padWait(0.03, 0.05)).toBeCloseTo(0.03);
});

test("the pictures show where a piece is loud", () => {
  const samples = new Float32Array(800);
  samples[0] = -0.5;
  samples[799] = 0.25;
  const shapes = shapesOf(samples, 8, 10);
  expect(shapes).toHaveLength(8);
  expect(shapes[0][0]).toBe(1);
  expect(shapes[7][9]).toBe(0.5);
  expect(shapes[3]).toEqual(Array(10).fill(0));
  expect(shapesOf(new Float32Array(0), 8, 10).flat().every((peak) => peak === 0)).toBe(true);
});
