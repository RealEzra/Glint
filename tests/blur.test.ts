import { expect, test } from "bun:test";
import { blurPixels } from "@/lib/theme/blur";

const SIZE = 64;
const picture = (color: (x: number, y: number) => number[]) =>
  Uint8ClampedArray.from({ length: SIZE * SIZE * 4 }, (_, i) => [...color((i >> 2) % SIZE, Math.floor((i >> 2) / SIZE)), 255][i % 4]);

test("turns a hard edge into a smooth one", () => {
  const data = picture((x) => (x < 32 ? [0, 0, 0] : [255, 255, 255]));
  blurPixels(data, SIZE, SIZE, 1);
  const row = Array.from({ length: SIZE }, (_, x) => data[(20 * SIZE + x) * 4]);
  const steps = row.slice(1).map((v, i) => v - row[i]);
  expect(Math.min(...steps)).toBeGreaterThanOrEqual(0);
  // A Gaussian blur of 6 pixels changes by 17 per pixel at most here
  expect(Math.max(...steps)).toBeLessThanOrEqual(19);
  expect([row[0], row[63]]).toEqual([0, 255]);
});

test("keeps plain colors, and makes them stronger only when asked", () => {
  const plain = picture(() => [120, 80, 100]);
  blurPixels(plain, SIZE, SIZE, 1);
  expect([...plain.slice(0, 4)]).toEqual([120, 80, 100, 255]);
  blurPixels(plain, SIZE, SIZE, 1.65);
  expect(plain[0]).toBeGreaterThan(130);
  expect(plain[1]).toBeLessThan(80);
  expect(plain[3]).toBe(255);
});
