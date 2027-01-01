import { expect, test } from "bun:test";
import { greeting } from "../src/lib/greeting";

const at = (day: number, hour: number, minute = 0) => greeting(new Date(2027, 2, day, hour, minute));

test("greets by the time of day, and night isn't morning", () => {
  expect([at(3, 5), at(3, 11, 59), at(3, 12), at(3, 18), at(3, 23, 59)]).toEqual(["Good morning", "Good morning", "Good afternoon", "Good evening", "Good evening"]);
  const nights = [1, 2, 3].map((day) => at(day, 2, 30));
  expect(new Set(nights).size).toBe(3);
  expect(nights.join()).not.toContain("morning");
  expect(at(3, 4, 59)).toBe(nights[2]);
});

test("says Happy New Year for one day", () => {
  expect(greeting(new Date(2027, 0, 1, 0, 1))).toBe("Happy New Year");
  expect(greeting(new Date(2027, 0, 2, 9))).toBe("Good morning");
});
