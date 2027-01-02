import { expect, test } from "bun:test";
import type { TapeSong } from "@/lib/tape/mixtape";
import { isBrimful } from "@/lib/tape/sideC";

const side = (minutes: number): TapeSong[] => [{ path: `${minutes}`, title: "", artist: "", album: "", durationMs: minutes * 60_000 }];

test("only a tape that's full on both sides has a side C", () => {
  expect(isBrimful({ minutes: 60, sides: [side(30), side(29.5)] })).toBe(true);
  expect(isBrimful({ minutes: 60, sides: [side(30), side(25)] })).toBe(false);
  expect(isBrimful({ minutes: 90, sides: [side(30), side(30)] })).toBe(false);
  expect(isBrimful({ minutes: 60, sides: [[], []] })).toBe(false);
});
