import { expect, test } from "bun:test";
import { type MusicKey, playedNote } from "../src/lib/studio/musicKey";

const C: MusicKey = { root: 0, minor: false };

test("keys play higher or lower, and still fit the song", () => {
  expect(playedNote(60, 0, null)).toBe(60);
  expect(playedNote(60, 2, null)).toBe(62);
  expect(playedNote(60, -3, null)).toBe(57);
  // D fits C major, and C sharp doesn't
  expect(playedNote(60, 2, C)).toBe(62);
  expect([60, 62]).toContain(playedNote(60, 1, C));
  expect([playedNote(127, 12, null), playedNote(3, -12, null)]).toEqual([127, 0]);
});
