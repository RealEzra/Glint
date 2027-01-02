import { expect, test } from "bun:test";
import {
  dayOf,
  dayToText,
  keyToCamelot,
  priorRange,
  rangeDays,
  splitGenres,
  startOfDay,
  type StatsRange,
  statsFor,
  summarizeArtist,
  summarizeTrack,
  textToDay,
} from "../src/lib/history/statsRange";
import type { ListeningRecord } from "../src/lib/history/types";

const day = (text: string) => textToDay(text)!;
const play = (name: string, at: Date, x: Partial<ListeningRecord> = {}): ListeningRecord => ({
  trackId: name, name, artist: "Artist", durationMs: 180_000, playedAt: at.getTime(), ...x,
});
const names = (history: ListeningRecord[], range: StatsRange, today: number) => statsFor(history, range, today).topTracks.map((t) => t.name).sort();

test("ranges begin and end at midnight in the person's own time zone", () => {
  const today = day("2026-12-23");
  const history = [
    play("Last year", new Date(2025, 11, 31, 23, 59, 59, 999)),
    play("New year", new Date(2026, 0, 1)),
    play("8 days", new Date(2026, 11, 16, 23, 59, 59, 999)),
    play("7 days", new Date(2026, 11, 17)),
    play("Tonight", new Date(2026, 11, 23, 23, 59, 59, 999)),
  ];
  expect(names(history, { kind: "7d" }, today)).toEqual(["7 days", "Tonight"]);
  expect(names(history, { kind: "30d" }, today)).toEqual(["7 days", "8 days", "Tonight"]);
  expect(names(history, { kind: "year" }, today)).toEqual(["7 days", "8 days", "New year", "Tonight"]);
  expect(names(history, { kind: "all" }, today)).toHaveLength(5);
  expect(names(history, { kind: "custom", from: day("2025-12-31"), to: day("2026-01-01") }, today)).toEqual(["Last year", "New year"]);
  expect(names(history, { kind: "custom", from: day("2026-12-16"), to: day("2026-12-16") }, today)).toEqual(["8 days"]);
  // The days can be picked in any order
  expect(rangeDays({ kind: "custom", from: 20, to: 10 }, today)).toEqual({ from: 10, to: 20 });
});

test("days stay whole when the clock changes", () => {
  const before = process.env.TZ;
  try {
    // Changes at 2:00, at midnight, by half an hour, and never
    for (const zone of ["America/New_York", "Africa/Cairo", "Australia/Lord_Howe", "UTC"]) {
      process.env.TZ = zone;
      const first = day("2025-12-31");
      for (let d = first; d < first + 367; d++) {
        const start = startOfDay(d);
        expect(dayOf(new Date(start))).toBe(d);
        expect(dayOf(new Date(start - 1))).toBe(d - 1);
      }
    }
    process.env.TZ = "America/New_York";
    // Only 23 hours long
    expect(startOfDay(day("2026-03-09")) - startOfDay(day("2026-03-08"))).toBe(23 * 3_600_000);
    const late = play("Late", new Date(2026, 10, 1, 23, 30));
    expect(names([late], { kind: "custom", from: day("2026-11-01"), to: day("2026-11-01") }, day("2026-12-01"))).toEqual(["Late"]);
  } finally {
    if (before === undefined) delete process.env.TZ;
    else process.env.TZ = before;
  }
});

test("totals, trend and top lists all count the same plays", () => {
  const today = day("2026-12-23");
  const history = Array.from({ length: 400 }, (_, i) => play(`Song ${i % 9}`, new Date(2026, 11, 23 - i, 12), { artist: i % 2 ? "Odd" : " " }));
  for (const [range, plays, unit, points] of [
    [{ kind: "7d" }, 7, "day", 7],
    [{ kind: "30d" }, 30, "day", 30],
    [{ kind: "custom", from: today - 99, to: today }, 100, "week", 15],
    [{ kind: "year" }, 357, "month", 12],
    [{ kind: "all" }, 400, "month", 14],
  ] as const) {
    const s = statsFor(history, range, today);
    const sum = (list: number[]) => list.reduce((a, b) => a + b, 0);
    expect([s.totalPlays, sum(s.trend.map((p) => p.plays)), sum(s.byHour), sum(s.byWeekday), s.activeDaysCount]).toEqual([plays, plays, plays, plays, plays]);
    expect([s.unit, s.trend.length]).toEqual([unit, points]);
    expect(s.totalMinutes).toBe(plays * 3);
    expect(s.topArtists).toEqual([{ name: "Odd", plays: Math.floor(plays / 2), ms: Math.floor(plays / 2) * 180_000 }]);
    expect(s.recent[0].playedAt).toBe(history[0].playedAt);
    expect(s.recent).toHaveLength(Math.min(10, plays));
  }
  // The newest week is whole, and the oldest one takes what's left
  const weeks = statsFor(history, { kind: "custom", from: today - 99, to: today }, today).trend.map((p) => p.plays);
  expect([weeks[0], weeks[1], weeks[14]]).toEqual([2, 7, 7]);
});

test("streaks run up to today for all time, and are the longest one in other ranges", () => {
  const today = day("2026-12-23");
  const on = (...days: number[]) => days.map((d) => play("A", new Date(2026, 11, d, 23)));
  expect(statsFor(on(20, 21, 22), { kind: "all" }, today).streak).toBe(3);
  expect(statsFor(on(20, 21), { kind: "all" }, today).streak).toBe(0);
  expect(statsFor(on(1, 2, 3, 4, 22, 23), { kind: "30d" }, today).streak).toBe(4);
  expect(statsFor(on(1, 2, 3, 4, 22, 23), { kind: "7d" }, today).streak).toBe(2);
  expect(statsFor([], { kind: "7d" }, today)).toMatchObject({ streak: 0, totalPlays: 0, topTracks: [], recent: [] });
});

test("the current streak goes back further than the range", () => {
  const today = day("2026-12-23");
  const daily = Array.from({ length: 100 }, (_, i) => play("A", new Date(2026, 11, 22 - i, 20)));
  for (const range of [{ kind: "7d" }, { kind: "30d" }, { kind: "year" }, { kind: "all" }, { kind: "custom", from: today - 60, to: today - 50 }] as StatsRange[]) {
    expect(statsFor(daily, range, today).currentStreak).toBe(100);
  }
  expect(statsFor(daily, { kind: "7d" }, today)).toMatchObject({ longestStreak: 6, streak: 6 });
  expect(statsFor(daily.slice(1), { kind: "7d" }, today).currentStreak).toBe(0);
});

test("only whole dates count while someone types", () => {
  expect(dayToText(day("2024-02-29"))).toBe("2024-02-29");
  for (const text of ["", "2026-1-2", "2026-02-30", "0002-12-23", "soon"]) expect(textToDay(text)).toBeNull();
});

test("a long history stays fast", () => {
  const start = new Date(2020, 0, 1).getTime();
  const history = Array.from({ length: 200_000 }, (_, i) => play(`Song ${i % 5000}`, new Date(start + i * 1_000_000)));
  const began = performance.now();
  statsFor(history, { kind: "all" }, day("2026-12-23"));
  const took = performance.now() - began;
  expect(took).toBeLessThan(2000);
});

test("period-over-period comparison computes deltas for bounded ranges", () => {
  const today = day("2026-12-23");
  expect(priorRange({ kind: "7d" }, today)).toEqual({ from: today - 13, to: today - 7 });
  expect(priorRange({ kind: "30d" }, today)).toEqual({ from: today - 59, to: today - 30 });
  expect(priorRange({ kind: "custom", from: day("2026-12-10"), to: day("2026-12-12") }, today)).toEqual({
    from: day("2026-12-07"),
    to: day("2026-12-09"),
  });
  expect(priorRange({ kind: "year" }, today)).toBeNull();
  expect(priorRange({ kind: "all" }, today)).toBeNull();

  const history = [
    // Prior 7d (Dec 10..16): 2 plays, 2 artists, 360_000 ms
    play("Old 1", new Date(2026, 11, 11, 10), { artist: "A", durationMs: 180_000 }),
    play("Old 2", new Date(2026, 11, 15, 10), { artist: "B", durationMs: 180_000 }),
    // Current 7d (Dec 17..23): 4 plays, 1 artist, 720_000 ms
    play("New 1", new Date(2026, 11, 18, 10), { artist: "A", durationMs: 180_000 }),
    play("New 2", new Date(2026, 11, 19, 10), { artist: "A", durationMs: 180_000 }),
    play("New 3", new Date(2026, 11, 20, 10), { artist: "A", durationMs: 180_000 }),
    play("New 4", new Date(2026, 11, 21, 10), { artist: "A", durationMs: 180_000 }),
  ];

  const s = statsFor(history, { kind: "7d" }, today);
  expect(s.comparison).not.toBeNull();
  expect(s.comparison!.totalPlays).toEqual({ current: 4, previous: 2, diff: 2, percent: 100 });
  expect(s.comparison!.totalMs).toEqual({ current: 720_000, previous: 360_000, diff: 360_000, percent: 100 });
  expect(s.comparison!.uniqueArtists).toEqual({ current: 1, previous: 2, diff: -1, percent: -50 });
  expect(statsFor(history, { kind: "all" }, today).comparison).toBeNull();
});

test("the comparison ends at the same time of day while today isn't over", () => {
  const today = day("2026-12-23");
  // An hour every evening
  const evenings = Array.from({ length: 40 }, (_, i) => play("A", new Date(2026, 11, 22 - i, 20), { durationMs: 3_600_000 }));
  const percent = (range: StatsRange, now: Date, history = evenings) => statsFor(history, range, today, { now }).comparison?.totalMs.percent;
  const [morning, night] = [new Date(2026, 11, 23, 9), new Date(2026, 11, 23, 23)];
  expect(percent({ kind: "7d" }, morning)).toBe(0);
  expect(percent({ kind: "7d" }, night)).toBe(-14);
  expect(percent({ kind: "7d" }, night, [play("A", new Date(2026, 11, 23, 20), { durationMs: 3_600_000 }), ...evenings])).toBe(0);
  // Whole days when the range is over
  expect(percent({ kind: "custom", from: today - 7, to: today - 1 }, morning)).toBe(0);
});

test("completion rate averages clamped listenedMs / durationMs", () => {
  const today = day("2026-12-23");
  const history = [
    play("Half", new Date(2026, 11, 23, 10), { durationMs: 200_000, listenedMs: 100_000 }), // 0.5
    play("Full", new Date(2026, 11, 23, 11), { durationMs: 200_000, listenedMs: 250_000 }), // clamped to 1.0
    play("Legacy", new Date(2026, 11, 23, 12), { durationMs: 200_000 }), // omitted listenedMs -> ignored
  ];
  const s = statsFor(history, { kind: "7d" }, today);
  expect(s.completionRate).toBeCloseTo(0.75, 5);
  expect(statsFor([play("LegacyOnly", new Date(2026, 11, 23, 12))], { kind: "7d" }, today).completionRate).toBeNull();
});

test("discovery rate measures plays of tracks and artists unseen before range start", () => {
  const today = day("2026-12-23");
  const history = [
    play("Known", new Date(2026, 11, 1, 10), { artist: "Old Artist" }),
    // Inside 7d range (Dec 17..23): 1 repeat + 3 new plays (2 from new artist)
    play("Known", new Date(2026, 11, 20, 10), { artist: "Old Artist" }),
    play("Fresh 1", new Date(2026, 11, 21, 10), { artist: "Old Artist" }),
    play("Fresh 2", new Date(2026, 11, 22, 10), { artist: "New Artist" }),
    play("Fresh 2", new Date(2026, 11, 23, 10), { artist: "New Artist" }),
  ];
  const s = statsFor(history, { kind: "7d" }, today);
  expect(s.discoveryRate).toBeCloseTo(0.75, 5);
  expect(s.artistDiscoveryRate).toBeCloseTo(0.5, 5);
  expect(s.newTracksCount).toBe(2);
  expect(s.newArtistsCount).toBe(1);
  expect(statsFor(history, { kind: "all" }, today).discoveryRate).toBeNull();
});

test("listening sessions group chronological plays separated by less than 30 minutes", () => {
  const today = day("2026-12-23");
  // Out-of-order input to ensure sorting works
  const history = [
    // Session 2 (1 play, 4m)
    play("S2-1", new Date(2026, 11, 23, 14, 0), { durationMs: 240_000 }),
    // Session 1 (3 plays, 3m each = 9m)
    play("S1-2", new Date(2026, 11, 23, 10, 10), { durationMs: 180_000 }),
    play("S1-1", new Date(2026, 11, 23, 10, 0), { durationMs: 180_000 }),
    play("S1-3", new Date(2026, 11, 23, 10, 35), { durationMs: 180_000 }), // 22m after S1-2 ended (<30m)
  ];
  const s = statsFor(history, { kind: "7d" }, today);
  expect(s.sessions.count).toBe(2);
  expect(s.sessions.longestMs).toBe(540_000);
  expect(s.sessions.longestPlays).toBe(3);
  expect(s.sessions.avgMs).toBe(390_000);
  expect(s.sessions.avgPlays).toBe(2);
});

test("dayHourMatrix, peakWindow, topAlbums, sortBy ms, and trend topTrack", () => {
  const today = day("2026-12-23"); // Wednesday (dow = 3)
  const wed = new Date(2026, 11, 23, 21, 0);
  const tue = new Date(2026, 11, 22, 9, 0);
  const history = [
    play("Short Hit", wed, { artist: "Alpha", album: "Debut", durationMs: 60_000 }),
    play("Short Hit", new Date(wed.getTime() + 120_000), { artist: "Alpha", album: "Debut", durationMs: 60_000 }),
    play("Epic Suite", tue, { artist: "Beta", album: "Odyssey", durationMs: 900_000 }),
  ];

  const byPlays = statsFor(history, { kind: "7d" }, today, { sortBy: "plays", limit: 25 });
  expect(byPlays.dayHourMatrix[wed.getDay()][21]).toBe(2);
  expect(byPlays.dayHourMsMatrix[wed.getDay()][21]).toBe(120_000);
  expect(byPlays.peakWindow).toEqual({ day: wed.getDay(), hour: 21, plays: 2, ms: 120_000 });
  expect(byPlays.topTracks[0].name).toBe("Short Hit");
  expect(byPlays.topAlbums[0]).toMatchObject({ name: "Debut", artist: "Alpha", plays: 2, ms: 120_000 });
  expect(byPlays.trend[byPlays.trend.length - 1].topTrack).toEqual({ name: "Short Hit", artist: "Alpha", plays: 2 });

  const byTime = statsFor(history, { kind: "7d" }, today, { sortBy: "ms", limit: 25 });
  expect(byTime.topTracks[0].name).toBe("Epic Suite");
  expect(byTime.topArtists[0].name).toBe("Beta");
  expect(byTime.topAlbums[0].name).toBe("Odyssey");
  expect(byTime.currentStreak).toBe(2);
  expect(byTime.longestStreak).toBe(2);
  expect(byTime.dailyAvgMinutes).toBe(9);
});

test("summarizeArtist returns full artist breakdown", () => {
  const t1 = new Date(2026, 0, 15, 12);
  const t2 = new Date(2026, 2, 10, 18);
  const t3 = new Date(2026, 2, 11, 18);
  const history = [
    play("Song A", t1, { artist: "Daft Punk", album: "Discovery", durationMs: 240_000, listenedMs: 240_000 }),
    play("Song A", t2, { artist: "daft punk", album: "Discovery", durationMs: 240_000, listenedMs: 120_000 }),
    play("Song B", t3, { artist: "Daft Punk", album: "Homework", durationMs: 180_000, listenedMs: 180_000 }),
    play("Other", t3, { artist: "Justice", durationMs: 180_000 }),
  ];

  const summary = summarizeArtist(history, "DAFT PUNK");
  expect(summary.artist).toBe("Daft Punk");
  expect(summary.totalPlays).toBe(3);
  expect(summary.totalMs).toBe(540_000);
  expect(summary.totalMinutes).toBe(9);
  expect(summary.uniqueTracks).toBe(2);
  expect(summary.firstPlayedAt).toBe(t1.getTime());
  expect(summary.lastPlayedAt).toBe(t3.getTime());
  expect(summary.completionRate).toBeCloseTo(2.5 / 3, 5);
  expect(summary.topTracks.map((t) => t.name)).toEqual(["Song A", "Song B"]);
  expect(summary.byMonth).toHaveLength(2);
  expect(summary.byMonth[0].month).toBe("2026-01");
  expect(summary.byMonth[1].month).toBe("2026-03");
  expect(summary.byDay).toHaveLength(3);
});

test("splitGenres splits delimiters, trims, and deduplicates case-insensitively", () => {
  expect(splitGenres(undefined)).toEqual([]);
  expect(splitGenres("   ")).toEqual([]);
  expect(splitGenres("Electronic; Synthwave / Ambient, electronic | Chill; ; /")).toEqual([
    "Electronic",
    "Synthwave",
    "Ambient",
    "Chill",
  ]);
  expect(splitGenres("R&B / Hip-Hop")).toEqual(["R&B", "Hip-Hop"]);
});

test("keyToCamelot maps standard musical keys, enharmonics, and Camelot codes", () => {
  expect(keyToCamelot("C minor")).toEqual({ camelot: "5A", mode: "minor" });
  expect(keyToCamelot("Cm")).toEqual({ camelot: "5A", mode: "minor" });
  expect(keyToCamelot("F# major")).toEqual({ camelot: "2B", mode: "major" });
  expect(keyToCamelot("Gb")).toEqual({ camelot: "2B", mode: "major" });
  expect(keyToCamelot("A")).toEqual({ camelot: "11B", mode: "major" });
  expect(keyToCamelot("Am")).toEqual({ camelot: "8A", mode: "minor" });
  expect(keyToCamelot("Eb min")).toEqual({ camelot: "2A", mode: "minor" });
  expect(keyToCamelot("D♯ minor")).toEqual({ camelot: "2A", mode: "minor" });
  expect(keyToCamelot("Bb")).toEqual({ camelot: "6B", mode: "major" });
  expect(keyToCamelot("E")).toEqual({ camelot: "12B", mode: "major" });
  expect(keyToCamelot("5a")).toEqual({ camelot: "5A", mode: "minor" });
  expect(keyToCamelot("12B")).toEqual({ camelot: "12B", mode: "major" });
  expect(keyToCamelot("")).toBeNull();
  expect(keyToCamelot("Not a key")).toBeNull();
  expect(keyToCamelot(undefined)).toBeNull();
});

test("topGenres, sourceBreakdown, and trackLookup fallback", () => {
  const today = day("2026-12-23");
  const t = (h: number) => new Date(2026, 11, 23, h);
  const history = [
    play("T1", t(10), { genre: "Electronic; Ambient", source: "Local" }),
    play("T2", t(11), { genre: "electronic / House", source: "local" }),
    play("T3", t(12), { source: "Spotify" }), // genre comes from trackLookup
    play("T4", t(13)), // no genre, no source
  ];

  const s = statsFor(history, { kind: "7d" }, today, {
    trackLookup: (r) => (r.trackId === "T3" ? { genre: "Ambient" } : undefined),
  });

  // 3 genre-tagged plays: Electronic (2/3), Ambient (2/3), House (1/3)
  expect(s.topGenres).toHaveLength(3);
  expect(s.topGenres[0]).toMatchObject({ genre: "Electronic", plays: 2 });
  expect(s.topGenres[0].share).toBeCloseTo(2 / 3, 5);
  expect(s.topGenres[1]).toMatchObject({ genre: "Ambient", plays: 2 });
  expect(s.topGenres[1].share).toBeCloseTo(2 / 3, 5);
  expect(s.topGenres[2]).toMatchObject({ genre: "House", plays: 1 });
  expect(s.topGenres[2].share).toBeCloseTo(1 / 3, 5);

  // 3 source-tagged plays: Local (2/3), Spotify (1/3)
  expect(s.sourceBreakdown).toHaveLength(2);
  expect(s.sourceBreakdown[0]).toMatchObject({ source: "Local", plays: 2 });
  expect(s.sourceBreakdown[0].share).toBeCloseTo(2 / 3, 5);
  expect(s.sourceBreakdown[1]).toMatchObject({ source: "Spotify", plays: 1 });
  expect(s.sourceBreakdown[1].share).toBeCloseTo(1 / 3, 5);
});

test("decades and avgReleaseYear sort chronologically and ignore out-of-range years", () => {
  const today = day("2026-12-23");
  const t = (h: number) => new Date(2026, 11, 23, h);
  const history = [
    play("Modern", t(10), { year: 2024 }),
    play("Classic", t(11), { year: 1975 }),
    play("Nineties", t(12), { year: 1998 }),
    play("BogusLow", t(13), { year: 1850 }),
    play("BogusHigh", t(14), { year: 2200 }),
    play("Lookup", t(15)),
  ];

  const s = statsFor(history, { kind: "7d" }, today, {
    trackLookup: (r) => (r.trackId === "Lookup" ? { year: 1995 } : undefined),
  });

  expect(s.decades.map((d) => d.decade)).toEqual(["1970s", "1990s", "2020s"]);
  expect(s.decades.map((d) => d.plays)).toEqual([1, 2, 1]);
  // (2024 + 1975 + 1998 + 1995) / 4 = 1998
  expect(s.avgReleaseYear).toBe(1998);

  const empty = statsFor([play("NoYear", t(10))], { kind: "7d" }, today);
  expect(empty.decades).toEqual([]);
  expect(empty.avgReleaseYear).toBeNull();
});

test("bpmProfile and keyProfile summarize tempo buckets and harmonic keys", () => {
  const today = day("2026-12-23");
  const t = (h: number) => new Date(2026, 11, 23, h);
  const history = [
    play("Slow", t(10), { bpm: 78, key: "C minor" }),
    play("Mid", t(11), { bpm: 102, key: "Cm" }), // merges with C minor -> 5A
    play("Fast", t(12), { bpm: 124, key: "F# major" }),
    play("Rave", t(13), { bpm: 148, key: "A" }),
    play("FromLookup", t(14)),
  ];

  const s = statsFor(history, { kind: "7d" }, today, {
    trackLookup: (r) => (r.trackId === "FromLookup" ? { bpm: 128, key: "WeirdKey" } : undefined),
  });

  expect(s.bpmProfile).toEqual({
    count: 5,
    avgBpm: 116, // (78+102+124+148+128)/5 = 116
    minBpm: 78,
    maxBpm: 148,
    buckets: [
      { label: "Chill", range: "<90", plays: 1 },
      { label: "Groove", range: "90–115", plays: 1 },
      { label: "Upbeat", range: "115–135", plays: 2 },
      { label: "High energy", range: "135+", plays: 1 },
    ],
  });

  expect(s.keyProfile).not.toBeNull();
  expect(s.keyProfile!.count).toBe(5);
  // 2 major (F# major, A), 2 minor (C minor, Cm) -> 50 / 50
  expect(s.keyProfile!.majorPct).toBe(50);
  expect(s.keyProfile!.minorPct).toBe(50);
  expect(s.keyProfile!.topKeys[0]).toEqual({ key: "C minor", camelot: "5A", plays: 2 });
  expect(s.keyProfile!.topKeys.some((k) => k.key === "WeirdKey" && k.camelot === null && k.plays === 1)).toBe(true);

  const empty = statsFor([play("None", t(10))], { kind: "7d" }, today);
  expect(empty.bpmProfile).toBeNull();
  expect(empty.keyProfile).toBeNull();
});

test("nerdMetrics computes albumListenerPct, top10ConcentrationPct, avgTrackDurationMs, and lengthBuckets", () => {
  const today = day("2026-12-23");
  const base = new Date(2026, 11, 23, 10, 0).getTime();
  // 4 plays within 30m: Album A -> Album A (same), Album A -> Album B (diff), Album B -> Album B (same) => 2/3 = 67%
  // Then a play 2 hours later (not a <30m transition)
  const history = [
    play("S1", new Date(base), { album: "Album A", durationMs: 120_000 }), // Short (<2:30)
    play("S2", new Date(base + 180_000), { album: "album a", durationMs: 200_000 }), // Standard
    play("S3", new Date(base + 420_000), { album: "Album B", durationMs: 240_000 }), // Standard
    play("S4", new Date(base + 700_000), { album: "Album B", durationMs: 360_000 }), // Long (5m+)
    play("S5", new Date(base + 7_200_000), { album: "Album C", durationMs: 180_000 }), // Standard (gap > 30m)
  ];

  const s = statsFor(history, { kind: "7d" }, today);
  expect(s.nerdMetrics.albumListenerPct).toBe(67);
  expect(s.nerdMetrics.top10ConcentrationPct).toBe(100);
  expect(s.nerdMetrics.avgTrackDurationMs).toBe(220_000);
  expect(s.nerdMetrics.lengthBuckets).toEqual([
    { label: "Short (<2:30)", plays: 1, share: 0.2 },
    { label: "Standard (2:30–5m)", plays: 3, share: 0.6 },
    { label: "Long (5m+)", plays: 1, share: 0.2 },
  ]);

  // Fewer than 2 album-tagged transitions -> null
  const tiny = statsFor(history.slice(0, 2), { kind: "7d" }, today);
  expect(tiny.nerdMetrics.albumListenerPct).toBeNull();

  // Top 10 concentration with 20 distinct tracks (1 play each) -> 10/20 = 50%
  const spread = Array.from({ length: 20 }, (_, i) => play(`Track ${i}`, new Date(base + i * 60_000)));
  expect(statsFor(spread, { kind: "7d" }, today).nerdMetrics.top10ConcentrationPct).toBe(50);
});

test("summarizeTrack aggregates plays, totalMs, completionRate, and first/last timestamps", () => {
  const t1 = new Date(2026, 5, 1, 10).getTime();
  const t2 = new Date(2026, 5, 5, 14).getTime();
  const t3 = new Date(2026, 5, 10, 18).getTime();
  const history = [
    play("Target", new Date(t2), { durationMs: 200_000, listenedMs: 100_000 }),
    play("Target", new Date(t1), { durationMs: 200_000, listenedMs: 220_000 }), // clamped to 1.0
    play("Target", new Date(t3), { durationMs: 200_000 }), // legacy (no listenedMs)
    play("Other", new Date(t3), { durationMs: 180_000, listenedMs: 180_000 }),
  ];

  const sum = summarizeTrack(history, "Target");
  expect(sum.plays).toBe(3);
  expect(sum.totalMs).toBe(520_000);
  expect(sum.completionRate).toBeCloseTo(0.75, 5);
  expect(sum.firstPlayedAt).toBe(t1);
  expect(sum.lastPlayedAt).toBe(t3);

  expect(summarizeTrack(history, "Missing")).toEqual({
    plays: 0,
    totalMs: 0,
    completionRate: null,
    firstPlayedAt: null,
    lastPlayedAt: null,
  });
});

test("keys as Traktor writes them, and with sharp and flat as words", () => {
  const camelot = (key: string) => keyToCamelot(key)?.camelot;
  expect(["1m", "1d", "4d", "6m", "12m", "01m"].map(camelot)).toEqual(["8A", "8B", "11B", "1A", "7A", "8A"]);
  expect(["A-Flat Major", "a flat minor", "F-sharp minor", "F Sharp"].map(camelot)).toEqual(["4B", "1A", "11A", "2B"]);
});

test("a play from an empty clock doesn't stretch the chart to 1970", () => {
  const today = day("2026-12-23");
  const s = statsFor([play("Old", new Date(1970, 0, 6)), play("New", new Date(2026, 11, 20))], { kind: "all" }, today);
  expect(s.totalPlays).toBe(2);
  expect(s.unit).toBe("day");
  expect(s.trend).toHaveLength(14);
});
