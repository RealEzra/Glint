import { expect, test } from "bun:test";
import { gripAt } from "../src/components/effects/stripHand";
import { readDrops, withDrops } from "../src/lib/local/ownDrops";
import { beatNear, canLandOn, snapTo } from "../src/lib/local/road";

const road = { beats: Array.from({ length: 101 }, (_, i) => i * 0.5), drops: [30, 62] };
const toX = (at: number) => at * 20;

test("a finger gets what's under it, and the landing comes before a drop in the same place", () => {
  const aimed = { place: 2, aimed: true, landing: { at: 15, from: 11, sure: true } };
  expect(gripAt(aimed, road, 303, toX, 9).on).toBe("landing");
  expect(gripAt(aimed, road, 216, toX, 9).on).toBe("start");
  expect(gripAt(aimed, road, 260, toX, 9).on).toBe("song");
  expect(gripAt(aimed, road, 615, toX, 9)).toEqual({ on: "drop", beat: 62, others: [30] });
  // The build-up has begun, so its start can't be moved anymore
  expect(gripAt({ ...aimed, place: 12 }, road, 220, toX, 9).on).toBe("song");
  expect(gripAt({ place: 2, aimed: false, landing: null }, road, 300, toX, 9).on).toBe("drop");
});

test("the closest beat is meant", () => {
  expect([0, 7.2, 7.3, 50, 52].map((at) => beatNear(road, at))).toEqual([0, 14, 15, 100, 100]);
  expect(canLandOn(road, 5, 13)).toBe(true);
  expect(canLandOn(road, 5, 12)).toBe(false);
  expect(canLandOn(road, 5, 101)).toBe(false);
});

test("own drops are kept for each song, and the oldest make room", () => {
  let kept = withDrops([], "a", [1.5, 30]);
  kept = withDrops(kept, "b", []);
  expect(readDrops(JSON.stringify(kept))).toEqual([["a", [1.5, 30]], ["b", []]]);
  expect(withDrops(kept, "a", null)).toEqual([["b", []]]);
  for (let i = 0; i < 400; i++) kept = withDrops(kept, `s${i}`, [i]);
  expect(kept).toHaveLength(300);
  expect(kept.at(-1)).toEqual(["s399", [399]]);
});

test("damaged drops are left out", () => {
  expect(readDrops("{")).toEqual([]);
  expect(readDrops('{"a":1}')).toEqual([]);
  expect(readDrops('[["a",[1,"2",null,-3]],[4,[]],"x"]')).toEqual([["a", [1]]]);
});

test("a hand puts things on the closest bar, or on the closest beat", () => {
  const bars = { beats: road.beats, first: 2 };
  // Bars begin at 1, 3, 5 and so on
  expect([0, 1.9, 2.1, 6.8, 49.2, 60].map((at) => snapTo(bars, at, "bar"))).toEqual([2, 2, 6, 14, 98, 98]);
  expect([0, 1.9, 2.1, 6.8, 49.2, 60].map((at) => snapTo(bars, at, "beat"))).toEqual([0, 4, 4, 14, 98, 100]);
});
