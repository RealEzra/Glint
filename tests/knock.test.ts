import { expect, test } from "bun:test";
import { KnockEar } from "@/lib/party/knock";

const play = (gaps: number[], ear = new KnockEar()) => {
  let at = 1000;
  let heard = ear.tap(at);
  for (const gap of gaps) heard = ear.tap((at += gap));
  return heard;
};

test("hears the knock at any tempo", () => {
  expect(play([500, 250, 250, 500])).toBeCloseTo(500);
  expect(play([800, 400, 400, 800])).toBeCloseTo(800);
  // As people really knock
  expect(play([430, 190, 235, 450])).not.toBeNull();
});

test("not in other rhythms", () => {
  expect(play([400, 400, 400, 400])).toBeNull();
  expect(play([250, 250, 500, 500])).toBeNull();
  expect(play([500, 250, 250])).toBeNull();
  expect(play([120, 60, 60, 120])).toBeNull();
  expect(play([2000, 1000, 1000, 2000])).toBeNull();
});

test("after other taps too, and only once", () => {
  const ear = new KnockEar();
  expect(play([300, 900, 500, 250, 250, 500], ear)).toBeCloseTo(500);
  expect(ear.tap(9000)).toBeNull();
});
