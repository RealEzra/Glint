import { expect, test } from "bun:test";
import { Hall, SEATED_MS } from "../src/lib/party/hall";
import { clapping } from "../src/lib/party/noises";

const PIECE = 273_000;

test("whoever moves during 4'33'' hears each of the others once", () => {
  const hall = new Hall(1000, 0);
  expect(hall.stir(1000 + SEATED_MS - 1)).toBe(null);
  expect(hall.stir(10_000)).toBe("throat");
  expect(hall.stir(11_000)).toBe(null);
  expect(hall.stir(20_000)).toBe("program");
  expect(hall.stir(30_000)).toBe("chair");
  expect(hall.stir(40_000)).toBe(null);
  expect(hall.applauds(1000 + PIECE, PIECE)).toBe(false);
});

test("a nudged desk isn't moving", () => {
  const hall = new Hall(0, 0);
  expect(hall.move(5, 20_000)).toBe(null);
  expect(hall.move(5, 20_500)).toBe(null);
  expect(hall.move(5, 40_000)).toBe(null);
  expect(hall.applauds(PIECE, PIECE)).toBe(true);
  expect(hall.move(30, 50_000)).toBe("throat");
  expect(hall.applauds(PIECE, PIECE)).toBe(false);
});

test("there's only applause for the whole piece", () => {
  expect(new Hall(0, 400).applauds(PIECE - 2000, PIECE)).toBe(true);
  expect(new Hall(0, 0).applauds(PIECE / 2, PIECE)).toBe(false);
  expect(new Hall(0, 0).applauds(PIECE / 2, PIECE, 2)).toBe(true);
  expect(new Hall(0, 100_000).applauds(PIECE, PIECE)).toBe(false);
  // Nobody claps between movements
  expect(new Hall(0, 0).applauds(33_000, 33_000)).toBe(false);
  expect(new Hall(0, 0).applauds(0, 0)).toBe(false);
});

test("the applause begins at once, is never too loud and dies down", () => {
  let seed = 7;
  const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  const rate = 8000;
  const samples = clapping(rate, random);
  const loud = (from: number, to: number) => Math.sqrt(samples.slice(from * rate, to * rate).reduce((sum, s) => sum + s * s, 0) / ((to - from) * rate));
  expect(samples.every((s) => Number.isFinite(s) && Math.abs(s) <= 1)).toBe(true);
  expect(loud(1, 3)).toBeGreaterThan(0.03);
  expect(loud(0, 1)).toBeGreaterThan(loud(6, 7));
  expect(loud(6.9, 7.3)).toBeLessThan(loud(1, 3) / 4);
});
