import { expect, test } from "bun:test";
import { seeded } from "../src/lib/foryou/random";
import { arpAt, arpNotes } from "../src/lib/studio/arpeggio";
import { fits } from "../src/lib/studio/musicKey";
import { readStudio } from "../src/lib/studio/tools";

test("one key gets the chord that the song has there", () => {
  const c = { root: 0, minor: false };
  expect(arpNotes([60], c)).toEqual([60, 64, 67, 72]);
  expect(arpNotes([62], c)).toEqual([62, 65, 69, 74]);
  expect(arpNotes([57], { root: 9, minor: true })).toEqual([57, 60, 64, 69]);
  for (let root = 0; root < 12; root++) for (const minor of [true, false]) for (let n = 48; n < 60; n++) {
    if (fits({ root, minor }, n)) expect(arpNotes([n], { root, minor }).every((x) => fits({ root, minor }, x))).toBe(true);
  }
  // A note from outside, or a song whose key isn't known
  expect(arpNotes([61], c)).toEqual([61, 68, 73]);
  expect(arpNotes([60], null)).toEqual([60, 67, 72]);
});

test("several keys stay as they are, from low to high", () => {
  expect(arpNotes([67, 60, 60, 63], { root: 0, minor: false })).toEqual([60, 63, 67]);
  expect(arpNotes([], null)).toEqual([]);
});

test("the orders", () => {
  const go = (order: Parameters<typeof arpAt>[0], count = 4) => Array.from({ length: 7 }, (_, i) => arpAt(order, count, i, null, () => 0));
  expect(go("up")).toEqual([0, 1, 2, 3, 0, 1, 2]);
  expect(go("down")).toEqual([3, 2, 1, 0, 3, 2, 1]);
  expect(go("both")).toEqual([0, 1, 2, 3, 2, 1, 0]);
  expect(go("both", 1)).toEqual([0, 0, 0, 0, 0, 0, 0]);
  const random = seeded(3);
  const seen = new Set<number>();
  for (let i = 0, before: number | null = null; i < 200; i++) {
    const at = arpAt("random", 4, i, before, random);
    expect(at).not.toBe(before as number);
    seen.add((before = at));
  }
  expect(seen.size).toBe(4);
  // The chord got smaller meanwhile
  expect(arpAt("random", 2, 0, 3, () => 0.99)).toBe(1);
});

test("damaged settings turn it off", () => {
  expect(readStudio(JSON.stringify({ keysArp: "sideways", keysArpBeats: 3 }))).toMatchObject({ keysArp: null, keysArpBeats: 0.5 });
  expect(readStudio(JSON.stringify({ keysArp: "both", keysArpBeats: 0.25 }))).toMatchObject({ keysArp: "both", keysArpBeats: 0.25 });
});
