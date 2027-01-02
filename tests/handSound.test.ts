import { expect, test } from "bun:test";
import { travelled, turnsAt } from "../src/lib/local/handSound";

test("a hand that changes the speed moves the record as far as it should", () => {
  // At one speed
  expect(travelled(1, 1, 0, 2)).toBe(2);
  // Half a second to stop from full speed is half of that
  expect(travelled(1, 0, 0.5, 0.5)).toBeCloseTo(0.25);
  expect(travelled(1, 0, 0.5, 9)).toBeCloseTo(0.25);
  // Forwards, and as far back again
  expect(travelled(1, -1, 1, 1)).toBeCloseTo(0);
  expect(travelled(1, -1, 1, 3)).toBeCloseTo(-2);
  // In small steps it's the same
  let at = 0;
  for (let t = 0; t < 1; t += 0.001) at += (1 - 2 * t) * 0.001;
  expect(travelled(1, -1, 1, 1)).toBeCloseTo(at, 2);
});

test("the record turns around when its speed goes through zero", () => {
  expect(turnsAt(1, -1, 0.4)).toBeCloseTo(0.2);
  expect(turnsAt(-3, 1, 0.4)).toBeCloseTo(0.3);
  expect([turnsAt(1, 2, 0.4), turnsAt(0, -1, 0.4), turnsAt(1, 0, 0.4)]).toEqual([null, null, null]);
});
