import { expect, test } from "bun:test";
import { occasionOf } from "../src/lib/tape/occasion";

const song = (path: string) => ({ path, title: "A", artist: "B", album: "", durationMs: 1 });
const tape = (label: string, made: Date, path = "/a.mp3") => ({ label, createdAt: made.getTime(), sides: [[song(path)], []] as [ReturnType<typeof song>[], ReturnType<typeof song>[]] });
const MADE = new Date(2026, 2, 9, 22);

test("a tape for someone or with a date on it comes up each year on its day", () => {
  const today = new Date(2027, 2, 9, 7);
  for (const label of ["For Ana", "für Oma", "Roadtrip 2026", "9.3.26", "March 9", "Best of '26"]) expect(occasionOf(tape(label, MADE), today)).toBe("You made this a year ago");
  for (const label of ["Forever young", "Foreigner", "Songs", "Top 40", "Maybe 3 songs", ""]) expect(occasionOf(tape(label, MADE), today)).toBe(null);
  expect(occasionOf(tape("For Ana", MADE), new Date(2029, 2, 9))).toBe("You made this 3 years ago");
  expect(occasionOf(tape("For Ana", MADE), new Date(2027, 2, 10))).toBe(null);
  expect(occasionOf(tape("For Ana", MADE), MADE)).toBe(null);
  // Someone else made this one
  expect(occasionOf(tape("For Ana", MADE, ""), today)).toBe("You got this a year ago");
});

test("one with a season on it comes up on the first day of that season", () => {
  expect(occasionOf(tape("Summer 2026", new Date(2026, 3, 1)), new Date(2026, 5, 21))).toBe("Summer begins today");
  expect(occasionOf(tape("Summer 2026", new Date(2026, 6, 1)), new Date(2027, 5, 21))).toBe("Summer begins today");
  // Not on its own day too, and not right after it was made
  expect(occasionOf(tape("Summer 2026", new Date(2026, 6, 1)), new Date(2027, 6, 1))).toBe(null);
  expect(occasionOf(tape("Summer 2026", new Date(2026, 5, 20)), new Date(2026, 5, 21))).toBe(null);
  // Made in January, it was summer in the south
  expect(occasionOf(tape("Summer nights", new Date(2026, 0, 12)), new Date(2026, 11, 21))).toBe("Summer begins today");
  expect(occasionOf(tape("Fall 2026", new Date(2026, 9, 1)), new Date(2027, 8, 22))).toBe("Fall begins today");
  expect(occasionOf(tape("Songs to fall asleep", new Date(2026, 9, 1)), new Date(2027, 8, 22))).toBe(null);
});
