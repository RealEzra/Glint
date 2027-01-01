import { describe, expect, test } from "bun:test";
import { bestEvenings, eveningArtists, eveningDay, eveningTitle, longestSitting, sittings } from "../src/lib/history/evenings";
import { dayOf } from "../src/lib/history/statsRange";
import type { ListeningRecord } from "../src/lib/history/types";

const MINUTE = 60_000;
/** Songs of four minutes, one after another. */
const evening = (at: Date, songs: number, name = "Song"): ListeningRecord[] =>
  Array.from({ length: songs }, (_, i) => ({ trackId: `${name} ${i}`, name: `${name} ${i}`, artist: i % 3 ? "Ada" : "Ben", durationMs: 4 * MINUTE, playedAt: at.getTime() + i * 4 * MINUTE }));
const today = dayOf(new Date(2026, 11, 31));

describe("sittings", () => {
  test("a break of half an hour begins a new one, in the order it was played", () => {
    const first = evening(new Date(2026, 5, 1, 20), 3);
    const second = evening(new Date(2026, 5, 1, 21), 2, "Later");
    const found = sittings([...second, ...first].reverse());
    expect(found.map((s) => s.plays.map((p) => p.name))).toEqual([["Song 0", "Song 1", "Song 2"], ["Later 0", "Later 1"]]);
  });

  test("the longest needs a few songs", () => {
    expect(longestSitting(evening(new Date(2026, 5, 1, 9), 3))).toBeNull();
    expect(longestSitting([...evening(new Date(2026, 5, 1, 9), 7), ...evening(new Date(2026, 5, 2, 9), 9)])?.plays).toHaveLength(9);
  });
});

describe("evenings", () => {
  test("only evenings count, and not ones from this week", () => {
    const morning = evening(new Date(2026, 5, 1, 9), 10);
    const night = evening(new Date(2026, 5, 3, 23, 30), 10);
    const lately = evening(new Date(2026, 11, 29, 20), 12);
    const found = bestEvenings([...morning, ...night, ...lately], today);
    expect(found.map((s) => s.from)).toEqual([night[0].playedAt]);
  });

  test("one that began after midnight belongs to the day before", () => {
    const [sitting] = sittings(evening(new Date(2026, 5, 4, 1), 8));
    expect(eveningDay(sitting)).toBe(dayOf(new Date(2026, 5, 3)));
  });

  test("this date in earlier years comes first", () => {
    const big = evening(new Date(2026, 3, 1, 19), 20);
    const then = evening(new Date(2025, 11, 31, 20), 7);
    const found = bestEvenings([...big, ...then], today);
    expect(found[0].from).toBe(then[0].playedAt);
    expect(eveningTitle(found[0], today)).toBe("A year ago today");
    expect(eveningTitle(found[1], today)).toContain("April");
    expect(eveningArtists(found[0])).toEqual(["Ada", "Ben"]);
  });
});
