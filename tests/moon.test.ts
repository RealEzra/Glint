import { expect, test } from "bun:test";
import { isFullMoonNight, placeMoon } from "../src/lib/party/moon";

const night = (year: number, month: number, day: number, hour = 22) => isFullMoonNight(new Date(year, month - 1, day, hour));

test("the moon is full on three nights around the real one", () => {
  // Full moons of other years, as the calendars have them
  for (const [y, m, d] of [[2024, 10, 17], [2025, 3, 14], [2026, 8, 28], [2027, 2, 20], [2030, 1, 19]] as const) {
    expect([d - 1, d, d + 1].filter((day) => night(y, m, day)).length).toBeGreaterThanOrEqual(2);
    expect(night(y, m, d - 4) || night(y, m, d + 4)).toBe(false);
  }
  let nights = 0;
  for (let i = 0; i < 295; i++) if (night(2027, 1, 1 + i)) nights++;
  expect(nights).toBeGreaterThanOrEqual(28);
  expect(nights).toBeLessThanOrEqual(32);
});

test("it belongs to the night, also after midnight", () => {
  const full = [...Array(31).keys()].map((i) => i + 1).find((day) => night(2027, 1, day))!;
  expect(night(2027, 1, full, 12)).toBe(false);
  expect(night(2027, 1, full + 1, 3)).toBe(true);
});

test("it crosses a free sky, finds a gap, or doesn't come", () => {
  const open = placeMoon([], [], 1920, 1080)!;
  expect(open.to).toBeGreaterThan(open.from + 1000);
  const middle = placeMoon([{ left: 500, right: 1420, top: 200, bottom: 900 }], [], 1920, 1080)!;
  expect(middle.to).toBeGreaterThan(middle.from);
  expect(middle.y + middle.size).toBeLessThan(1080);
  // It stops before it would get behind the lyrics
  const words = { left: 900, right: 1800, top: 0, bottom: 1080 };
  const beside = placeMoon([], [words], 1920, 1080)!;
  expect(beside.from).toBeLessThan(100);
  expect(beside.to).toBeGreaterThan(beside.from);
  expect(beside.to + beside.size).toBeLessThan(900);
  // A phone with a card over nearly everything has a little room at the top
  const phone = placeMoon([{ left: 10, right: 380, top: 66, bottom: 790 }], [], 390, 800)!;
  expect(phone.to).toBe(phone.from);
  expect(phone.y + phone.size).toBeLessThan(85);
  expect(placeMoon([{ left: 0, right: 390, top: 0, bottom: 800 }], [], 390, 800)).toBe(null);
});
