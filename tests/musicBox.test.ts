import { expect, test } from "bun:test";
import { boxTune, LULLABY, TUNES } from "../src/lib/party/musicBox";
import { fits } from "../src/lib/studio/musicKey";

const SUNDAY = new Date(2027, 2, 7);
const day = (n: number) => new Date(2027, 2, 7 + n);
const C = { root: 0, minor: false };

test("the first two times it's the lullaby, and then each weekday has its own tune", () => {
  const lullaby = LULLABY.notes.map(([note]) => note + 12);
  for (const times of [0, 1]) expect(boxTune(times, day(3), C).map((n) => n.note)).toEqual(lullaby);
  expect(boxTune(2, SUNDAY, C).map((n) => n.note)).toEqual(lullaby);
  expect(new Set([0, 1, 2, 3, 4, 5, 6].map((n) => JSON.stringify(boxTune(2, day(n), C)))).size).toBe(7);
  for (const { beatMs, notes } of TUNES) {
    const seconds = (notes.reduce((sum, [, beats]) => sum + beats, 0) * beatMs) / 1000;
    expect(seconds).toBeGreaterThan(10);
    expect(seconds).toBeLessThan(40);
  }
});

test("every note is in the key of the song that ended", () => {
  for (let n = 0; n < 7; n++) {
    for (let root = 0; root < 12; root++) {
      for (const minor of [false, true]) {
        const notes = boxTune(2, day(n), { root, minor }).map((t) => t.note);
        expect(notes.every((note) => fits({ root, minor }, note))).toBe(true);
        expect(Math.min(...notes)).toBeGreaterThan(55);
        expect(Math.max(...notes)).toBeLessThan(100);
      }
    }
  }
  expect(boxTune(0, SUNDAY, null)).toEqual(boxTune(0, SUNDAY, C));
});

test("in December it's an octave higher and slower", () => {
  const [may, december] = [boxTune(0, new Date(2027, 4, 2), C), boxTune(0, new Date(2027, 11, 5), C)];
  expect(december[0].note - may[0].note).toBe(12);
  expect(december[0].ms).toBeGreaterThan(may[0].ms);
});
