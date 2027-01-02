import { describe, expect, test } from "bun:test";
import { bestPart, knowsLongAgo, ownsAlbums, unplayedAlbums } from "../src/lib/foryou/crates";
import { addTry, currentStreak, DAILY_STEPS, type DailyRecord, dailyText, isDone, LATELY, NO_RECORD, pickDaily, readDaily, startDaily, triesText } from "../src/lib/foryou/daily";
import type { LocalTrack } from "../src/lib/local/types";

const track = (n: number, more: Partial<LocalTrack> = {}): LocalTrack => ({ path: `/${n}.mp3`, title: `Song ${n}`, artist: `Artist ${n}`, album: `Album ${n}`, durationMs: 200_000, ...more });
const songs = Array.from({ length: 60 }, (_, i) => track(i));
const solve = (record: DailyRecord, day: number) => addTry(startDaily(record, day, track(day)), { kind: "right" });

describe("the song of the day", () => {
  test("is the same all day, in any order, and another one tomorrow", () => {
    const first = pickDaily(songs, () => 0, 20_000, [])!;
    expect(pickDaily([...songs].reverse(), () => 0, 20_000, [])).toBe(first);
    const week = new Set(Array.from({ length: 7 }, (_, i) => pickDaily(songs, () => 0, 20_000 + i, [])!.path));
    expect(week.size).toBeGreaterThan(4);
  });

  test("is one that's known, and not one from lately", () => {
    const plays = (t: LocalTrack) => (Number(t.title.slice(5)) < 25 ? 5 : 0);
    for (let day = 1; day < 40; day++) expect(plays(pickDaily(songs, plays, day, [])!)).toBe(5);
    const first = pickDaily(songs, () => 0, 9, [])!;
    const record = startDaily(NO_RECORD, 9, first);
    expect(pickDaily(songs, () => 0, 9, record.past)).not.toBe(first);
    expect(pickDaily([], () => 0, 9, [])).toBeNull();
  });

  test("streaks grow day by day, and end with a miss or a day without it", () => {
    let record = solve(solve(solve(NO_RECORD, 10), 11), 12);
    expect(record).toMatchObject({ streak: 3, best: 3 });
    expect([currentStreak(record, 12), currentStreak(record, 13), currentStreak(record, 14)]).toEqual([3, 3, 0]);
    expect(solve(record, 14).streak).toBe(1);
    record = startDaily(record, 13, track(1));
    for (const _ of DAILY_STEPS) record = addTry(record, { kind: "skip" });
    expect(record).toMatchObject({ streak: 0, best: 3 });
    // Nothing counts after the end
    expect(addTry(record, { kind: "right" })).toBe(record);
  });

  test("the result tells how it went, but not which song it was", () => {
    let record = startDaily(NO_RECORD, 20_000, track(7));
    record = addTry(addTry(addTry(record, { kind: "skip" }), { kind: "wrong", label: "Song 3" }), { kind: "right" });
    expect(isDone(record.today!)).toBe(true);
    const text = dailyText(record.today!, 4);
    expect(text).toContain("⬛🟥🟩⬜⬜⬜");
    expect(text).toContain("after 4 seconds");
    expect(text).toContain("4 days in a row");
    expect(text).not.toContain("Song");
  });

  test("damaged data starts over", () => {
    expect(readDaily("x")).toEqual(NO_RECORD);
    expect(readDaily({ today: { day: 5, path: "/a", tries: [{ kind: "wrong", label: "B" }, null, { kind: "no" }] }, streak: -3, past: [1, "a"] }))
      .toEqual({ today: { day: 5, path: "/a", tries: [{ kind: "wrong", label: "B" }] }, lately: [], streak: 0, best: 0, wonDay: 0, past: ["a"] });
  });

  test("the last seven days that were played are remembered, and how they went", () => {
    let record = startDaily(solve(NO_RECORD, 10), 11, track(11));
    expect(record.lately).toEqual([{ day: 10, path: "/10.mp3", solved: true }]);
    record = addTry(record, { kind: "skip" });
    // Opened and not played doesn't count as missed
    record = startDaily(startDaily(record, 12, track(12)), 13, track(13));
    expect(record.lately.map((d) => [d.day, d.solved])).toEqual([[10, true], [11, false]]);
    for (let day = 13; day < 30; day++) record = solve(record, day);
    expect(record.lately).toHaveLength(LATELY);
    expect(record.lately[LATELY - 1].day).toBe(28);
    expect(readDaily(JSON.parse(JSON.stringify(record)))).toEqual(record);
    expect(readDaily({ lately: [null, { day: 4 }, { day: 5, path: "/a" }] }).lately).toEqual([{ day: 5, path: "/a", solved: false }]);
  });

  test("a screen reader hears how it's going", () => {
    let record = startDaily(NO_RECORD, 5, track(1));
    expect(triesText(record.today!, true)).toBe("");
    record = addTry(record, { kind: "wrong", label: "Other" });
    expect(triesText(record.today!, true)).toBe("Not it. Try 2 of 6, 2 seconds.");
    record = addTry(record, { kind: "skip" });
    expect(triesText(record.today!, false)).toBe("Skipped. Try 3 of 6.");
    expect(triesText(addTry(record, { kind: "right" }).today!, true)).toBe("");
  });
});

describe("the crate", () => {
  const album = (name: string, size: number) => Array.from({ length: size }, (_, i) => track(i, { path: `/${name}/${i}.mp3`, album: name, artist: name, albumArtist: name, trackNumber: size - i }));

  test("has whole albums that nobody played", () => {
    const library = [...album("Played", 5), ...album("Single", 2), ...album("New", 4), ...album("Other", 3)];
    const found = unplayedAlbums(library, (t) => (t.path === "/Played/3.mp3" ? 1 : 0), 5);
    expect(found.map((a) => a.title).sort()).toEqual(["New", "Other"]);
    const fresh = found.find((a) => a.title === "New")!;
    expect(fresh.tracks.map((t) => t.trackNumber)).toEqual([1, 2, 3, 4]);
    expect(unplayedAlbums([...library].reverse(), (t) => (t.path === "/Played/3.mp3" ? 1 : 0), 5).map((a) => a.key)).toEqual(found.map((a) => a.key));
  });

  test("only says never once the history is a month old", () => {
    const day = 86_400_000;
    expect(knowsLongAgo([], 100 * day)).toBe(false);
    expect(knowsLongAgo([{ playedAt: 80 * day }], 100 * day)).toBe(false);
    expect(knowsLongAgo([{ playedAt: 60 * day }, { playedAt: 99 * day }], 100 * day)).toBe(true);
  });

  test("finds the liveliest part, but not the last one", () => {
    const bars = Array.from({ length: 100 }, (_, i) => (i >= 60 && i < 75 ? 0.9 : i > 92 ? 1 : 0.3));
    const at = bestPart(bars, 200_000);
    expect(at).toBeGreaterThanOrEqual(0.59);
    expect(at).toBeLessThan(0.7);
    expect(bestPart(null, 200_000)).toBe(0.35);
  });
});

test("a library of singles has no albums that could all be played", () => {
  const single = Array.from({ length: 5 }, (_, i) => track(i));
  expect(ownsAlbums(single)).toBe(false);
  expect(ownsAlbums([0, 1, 2].map((i) => track(i, { album: "Whole", albumArtist: "A" })))).toBe(true);
  expect(ownsAlbums([0, 1, 2].map((i) => track(i, { album: "Whole", albumArtist: "A", missing: true })))).toBe(false);
});

test("Luna comes after a week in a row, and the bunnies after a month, never one alone", async () => {
  const { dailyGuests } = await import("../src/lib/foryou/daily");
  expect([0, 6, 7, 29, 30, 400].map((days) => dailyGuests(days).join("+"))).toEqual(["", "", "luna", "luna", "luna+bunnies", "luna+bunnies"]);
});
