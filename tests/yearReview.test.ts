import { expect, test } from "bun:test";
import { mondayOf, recapWeek } from "../src/lib/foryou/weekRecap";
import { dayOf, startOfDay, statsFor } from "../src/lib/history/statsRange";
import type { ListeningRecord } from "../src/lib/history/types";
import { cardsFor, describeCard, reviewYear, timeWords, yearsPlayed } from "../src/lib/history/yearReview";

const NOW = new Date(2026, 11, 23, 12);
const play = (name: string, at: Date, x: Partial<ListeningRecord> = {}): ListeningRecord => ({
  trackId: name, name, artist: "Artist", durationMs: 180_000, playedAt: at.getTime(), ...x,
});
const hour = (h: number) => `${h}:00`;

test("splits years at midnight in the person's own time zone", () => {
  const history = [
    play("Old", new Date(2025, 11, 31, 23, 59, 59, 999)),
    play("New", new Date(2026, 0, 1)),
    play("Older", new Date(2023, 5, 1)),
  ];
  expect(yearsPlayed(history)).toEqual([2026, 2025, 2023]);
  expect(reviewYear(history, 2025, NOW).topSongs.map((s) => s.name)).toEqual(["Old"]);
  expect(reviewYear(history, 2026, NOW).topSongs.map((s) => s.name)).toEqual(["New"]);
  expect(reviewYear(history, 2026, NOW).soFar).toBe(true);
  expect(reviewYear(history, 2025, NOW).soFar).toBe(false);
});

test("counts the time that was heard, like Stats, and whole songs for old plays", () => {
  const at = new Date(2026, 2, 4, 21);
  const r = reviewYear([play("A", at, { listenedMs: 60_000 }), play("B", at)], 2026, NOW);
  expect(r.totalMs).toBe(240_000);
});

test("ranks by plays, then by time, and finds a cover from any play", () => {
  const day = (d: number) => new Date(2026, 4, d, 20);
  const r = reviewYear([
    play("Twice", day(1), { artist: "X" }),
    play("Long", day(1), { artist: "Y", durationMs: 400_000 }),
    play("Short", day(2), { artist: "Z" }),
    play("Twice", day(4), { artist: "X", albumArt: "data:cover" }),
    play("Nameless", day(4), { artist: " ", durationMs: 1000 }),
  ], 2026, NOW);
  expect(r.topSongs.map((s) => s.name)).toEqual(["Twice", "Long", "Short", "Nameless"]);
  expect(r.topSongs[0]).toMatchObject({ plays: 2, albumArt: "data:cover" });
  expect(r.topArtists.map((a) => a.name)).toEqual(["X", "Y", "Z"]);
  expect([r.plays, r.songs, r.artists, r.days]).toEqual([5, 4, 3, 3]);
});

test("finds the busiest month, day and hour, and the longest streak", () => {
  // The clocks change in late March and early November in many places
  const streak = Array.from({ length: 12 }, (_, i) => play("S", new Date(2026, 2, 24 + i, 7)));
  const fall = Array.from({ length: 10 }, (_, i) => play("F", new Date(2026, 9, 28 + i, 7)));
  const party = Array.from({ length: 9 }, (_, i) => play("P", new Date(2026, 6, 4, 22, i)));
  const r = reviewYear([...party, ...streak, ...fall], 2026, NOW);
  expect(r.streak).toBe(12);
  expect(r.busiestMonth).toBe(6);
  expect(r.busiestHour).toBe(7);
  expect(r.busiestDay?.plays).toBe(9);
  expect(r.busiestDay?.date.getDate()).toBe(4);
  expect(reviewYear(fall, 2026, NOW).streak).toBe(10);
});

test("works with one play, no plays and no artists", () => {
  const one = reviewYear([play("Only", new Date(2026, 0, 9, 8))], 2026, NOW);
  expect(cardsFor(one)).toEqual(["overview", "artists", "songs", "habits"]);
  expect(describeCard("overview", one, hour)).toBe("2026 so far: 3 minutes of music, 1 play, 1 song, 1 artist, music on 1 day.");
  expect(describeCard("habits", one, hour)).toContain("Longest streak 1 day.");

  const none = reviewYear([], 2026, NOW);
  expect(none).toMatchObject({ plays: 0, streak: 0, busiestDay: null, topSongs: [] });
  expect(cardsFor(none)).toEqual([]);
  expect(yearsPlayed([])).toEqual([]);

  expect(cardsFor(reviewYear([play("Only", NOW, { artist: "" })], 2026, NOW))).not.toContain("artists");
});

test("writes listening time in plain words", () => {
  const minutes = (n: number) => Object.values(timeWords(n * 60_000)).join(" ");
  expect(minutes(0.2)).toBe("<1 minute of music");
  expect(minutes(1)).toBe("1 minute of music");
  expect(minutes(59.6)).toBe("1 hour of music");
  expect(minutes(61)).toBe("1 hour and 1 minute of music");
  expect(minutes(150)).toBe("2 hours and 30 minutes of music");
});

test("stays quick with a lot of plays", () => {
  const start = new Date(2026, 0, 1).getTime();
  const history = Array.from({ length: 100_000 }, (_, i) => play(`Song ${i % 5000}`, new Date(start + i * 300_000), { artist: `Artist ${i % 700}` }));
  const began = performance.now();
  expect(reviewYear(history, 2026, NOW).plays).toBeGreaterThan(90_000);
  expect(performance.now() - began).toBeLessThan(2000);
});

test("an artist written with other capitals is still the same one", () => {
  const at = (d: number) => new Date(2026, 5, d, 20);
  const history = [
    ...[1, 2, 3].map((d) => play("Yonkers", at(d), { artist: "Tyler, The Creator" })),
    ...[1, 2].map((d) => play("Igor", at(d), { artist: "Tyler, the Creator" })),
    ...[1, 2, 3, 4].map((d) => play("Kids", at(d), { artist: "MGMT" })),
  ];
  const expected = [["Tyler, The Creator", 5], ["MGMT", 4]];
  const review = reviewYear(history, 2026, NOW);
  expect(review.topArtists.map((a) => [a.name, a.plays])).toEqual(expected);
  expect(review.artists).toBe(2);
  const today = dayOf(at(7));
  const stats = statsFor(history, { kind: "7d" }, today);
  expect(stats.topArtists.map((a) => [a.name, a.plays])).toEqual(expected);
  expect(stats.uniqueArtists).toBe(2);
  // The seven days before count them the same way
  expect(statsFor(history, { kind: "7d" }, today + 7).comparison?.uniqueArtists.previous).toBe(2);
  const monday = mondayOf(today);
  expect(recapWeek(history.filter((p) => p.playedAt >= startOfDay(monday)), monday)?.topArtist).toMatchObject({ name: "Tyler, The Creator", plays: 5 });
});
