import { describe, expect, test } from "bun:test";
import { again, asItWas, deal, findBars, isAsItWas, placeAt, refit, swap } from "@/lib/local/bars";

const now = async () => {};
const wrap = (v: number, p: number) => ((v % p) + p) % p;
/** Always the same "random" numbers. */
const dice = () => {
  let seed = 7;
  return () => (seed = (seed * 16807) % 2147483647) / 2147483647;
};
const sorted = (list: number[]) => [...list].sort((a, b) => a - b);

describe("finding the bars", () => {
  test("every fourth beat, up to the end", async () => {
    const lines = (await findBars({ bpm: 120, beatNear: () => 0.25 }, 60, 0, now))!;
    expect(lines.length).toBeGreaterThan(28);
    lines.slice(1).forEach((at, i) => expect(at - lines[i]).toBeCloseTo(2, 5));
    lines.forEach((at) => expect(wrap(at - 0.25, 0.5)).toBeCloseTo(0, 5));
    expect(lines[0]).toBeLessThan(2);
    expect(lines[lines.length - 1]).toBeGreaterThan(58);
  });

  test("follows a song whose tempo is a little off", async () => {
    // It says 118, and it's 117.6
    const real = 60 / 117.6;
    const beatNear = (at: number) => 0.1 + Math.round((at - 0.1) / real) * real;
    const lines = (await findBars({ bpm: 118, beatNear }, 240, 0, now))!;
    const off = lines.map((at) => Math.abs(at - beatNear(at)));
    expect(Math.max(...off)).toBeLessThan(0.02);
  });

  test("one beat later", async () => {
    const song = { bpm: 120, beatNear: () => 0 };
    const [usual, later] = [(await findBars(song, 60, 0, now))!, (await findBars(song, 60, 1, now))!];
    expect(wrap(later[3] - usual[3], 2)).toBeCloseTo(0.5, 5);
    expect(later[0]).toBeLessThan(2);
  });

  test("not without a clear beat, or in a tiny song", async () => {
    expect(await findBars({ bpm: null, beatNear: () => 0 }, 200, 0, now)).toBeNull();
    expect(await findBars({ bpm: 100, beatNear: () => null }, 200, 0, now)).toBeNull();
    expect(await findBars({ bpm: 100, beatNear: () => 0 }, 6, 0, now)).toBeNull();
  });
});

test("the place at a time", () => {
  const lines = [1, 3, 5];
  expect([0, 1, 2.9, 3, 4.9, 5, 9].map((at) => placeAt(lines, at))).toEqual([-1, 0, 0, 1, 1, 2, 2]);
});

describe("dealing", () => {
  const usual = { order: asItWas(10), locked: [] };

  test("a little stays inside each group of four", () => {
    const order = deal("little", usual, dice());
    expect(isAsItWas(order)).toBe(false);
    expect(sorted(order.slice(0, 4))).toEqual([0, 1, 2, 3]);
    expect(sorted(order.slice(4, 8))).toEqual([4, 5, 6, 7]);
  });

  test("a lot has every bar once", () => {
    const order = deal("lot", usual, dice());
    expect(isAsItWas(order)).toBe(false);
    expect(sorted(order)).toEqual(asItWas(10));
  });

  test("backwards", () => expect(deal("backwards", usual)).toEqual([9, 8, 7, 6, 5, 4, 3, 2, 1, 0]));

  test("locked places keep their bar", () => {
    const order = deal("backwards", { order: swap(asItWas(6), 0, 3), locked: [0, 5] });
    expect(order[0]).toBe(3);
    expect(order[5]).toBe(5);
    expect(sorted(order)).toEqual(asItWas(6));
  });

  test("a bar locked twice still fills every place", () => {
    const order = deal("lot", { order: again(asItWas(5), 1), locked: [1, 2] }, dice());
    expect(order.slice(1, 3)).toEqual([1, 1]);
    expect(order.every((bar) => bar !== undefined)).toBe(true);
  });
});

test("once more", () => {
  expect(again([0, 1, 2, 3], 1)).toEqual([0, 1, 1, 3]);
  expect(again([0, 1], 1)).toEqual([0, 1]);
});

test("another number of bars", () => {
  expect(refit({ order: [3, 1, 2, 0], locked: [0, 3] }, 3)).toEqual({ order: [1, 2, 0], locked: [0] });
  expect(refit({ order: [1, 0], locked: [1] }, 4)).toEqual({ order: [1, 0, 2, 3], locked: [1] });
});
