import { expect, test } from "bun:test";
import { EQUALIZER_BANDS, EQUALIZER_PRESETS, equalizerDb, equalizerHeadroom, FLAT, readGains, readSpeed } from "../src/lib/local/sound";

const only = (band: number, db: number) => FLAT.map((_, i) => (i === band ? db : 0));

test("each band changes its own part of the sound", () => {
  expect(equalizerDb(FLAT, 1000)).toBeCloseTo(0, 6);
  EQUALIZER_BANDS.forEach((hertz, i) => {
    expect(equalizerDb(only(i, 6), hertz)).toBeCloseTo(6, 3);
    expect(equalizerDb(only(i, -12), hertz)).toBeCloseTo(-12, 3);
  });
  expect(Math.abs(equalizerDb(only(5, 12), 60))).toBeLessThan(0.2);
});

test("there's always enough headroom for the boosts", () => {
  expect(equalizerHeadroom(FLAT)).toBeCloseTo(0, 6);
  expect(equalizerHeadroom(FLAT.map(() => -6))).toBe(0);
  expect(equalizerHeadroom(only(3, 6))).toBeCloseTo(6, 1);
  // Bands next to each other add up
  expect(equalizerHeadroom(FLAT.map(() => 12))).toBeGreaterThan(12);
  for (const { gains } of EQUALIZER_PRESETS) {
    expect(gains).toHaveLength(EQUALIZER_BANDS.length);
    expect(equalizerHeadroom(gains)).toBeGreaterThanOrEqual(Math.max(...gains) - 0.1);
  }
});

test("damaged settings can't break the sound", () => {
  expect(readSpeed(1.25)).toBe(1.25);
  expect([readSpeed(0), readSpeed(99), readSpeed("2"), readSpeed(NaN), readSpeed(undefined)]).toEqual([0.5, 2, 1, 1, 1]);
  expect(readGains([1, 2])).toEqual(FLAT);
  expect(readGains(null)).toEqual(FLAT);
  expect(readGains([99, -99, "a", null, 3, 0, 0, 0, 0, 0])).toEqual([12, -12, 0, 0, 3, 0, 0, 0, 0, 0]);
});
