import { expect, test } from "bun:test";
import { createBackup, parseBackup } from "../src/lib/backup/backup";
import type { ListeningRecord } from "../src/lib/history/types";
import { TrackFinder } from "../src/lib/local/playlists";
import { countPlays, countsSince, NO_RULES, PRESETS, readRules, smartSongs, type SmartRules, suggestName } from "../src/lib/local/smartPlaylists";
import type { LocalTrack } from "../src/lib/local/types";

const DAY = 86_400_000;
const NOW = 1_800_000_000_000;

const song = (title: string, x: Partial<LocalTrack> = {}): LocalTrack => ({
  path: `/${title}`, title, artist: "Artist", album: "Album", durationMs: 200_000, addedAt: (NOW - 400 * DAY) / 1000, ...x,
});
const play = (name: string, daysAgo: number, x: Partial<ListeningRecord> = {}): ListeningRecord => ({
  trackId: name, name, artist: "Artist", durationMs: 200_000, playedAt: NOW - daysAgo * DAY, ...x,
});

function titles(rules: Partial<SmartRules>, tracks: LocalTrack[], history: ListeningRecord[] = [], favorites: string[] = []) {
  const all = { ...NO_RULES, ...rules };
  const counts = countPlays(history, new TrackFinder(tracks), countsSince(all, NOW));
  return smartSongs(all, { tracks, counts, isFavorite: (p) => favorites.includes(p), now: NOW }).map((t) => t.title);
}

test("counts plays, also when another app names or measures the song a little differently", () => {
  const tracks = [song("Déjà Vu"), song("Live", { durationMs: 400_000 })];
  const history = [play("Déjà Vu", 3), play("DEJA VU", 1, { durationMs: 201_000 }), play("Live", 2), play("Gone", 1)];
  const counts = countPlays(history, new TrackFinder(tracks));
  expect([...counts]).toEqual([["/Déjà Vu", { plays: 2, first: NOW - 3 * DAY, last: NOW - DAY }]]);
});

test("ranks by plays, and only by recent ones when asked", () => {
  const tracks = [song("A"), song("B"), song("C"), song("Unplayed")];
  const history = [play("A", 100), play("A", 101), play("A", 102), play("B", 1), play("B", 2), play("C", 3), play("A", 4)];
  expect(titles({ order: "plays" }, tracks, history)).toEqual(["A", "B", "C"]);
  expect(titles({ order: "plays", played: "in30" }, tracks, history)).toEqual(["B", "C", "A"]);
  expect(titles({ order: "lastPlayed" }, tracks, history)).toEqual(["B", "C", "A"]);
  expect(titles({ order: "plays", limit: 1 }, tracks, history)).toEqual(["A"]);
});

test("finds forgotten and unplayed songs", () => {
  const tracks = [song("Old"), song("Older"), song("New"), song("Unplayed")];
  const history = [play("Old", 200), play("Older", 300), play("New", 1), play("New", 250)];
  expect(titles({ played: "not180", order: "oldest" }, tracks, history)).toEqual(["Unplayed", "Older", "Old"]);
  expect(titles({ played: "never", order: "plays" }, tracks, history)).toEqual(["Unplayed"]);
  expect(titles({ order: "title" }, tracks, history)).toEqual(["New", "Old", "Older", "Unplayed"]);
});

test("filters by artist, genre, year, date added and favorites", () => {
  const tracks = [
    song("Rap", { genre: "Hip-Hop/Rap", year: 1999, artist: "Beyoncé feat. Someone" }),
    song("Trap", { genre: "Trap", year: 2020, addedAt: (NOW - 2 * DAY) / 1000 }),
    song("Rock", { genre: "Rock", year: 2005, artist: "Guest", albumArtist: "!!!" }),
    song("Untagged"),
  ];
  expect(titles({ genre: "rap" }, tracks)).toEqual(["Rap"]);
  expect(titles({ genre: "hip hop, rock," }, tracks)).toEqual(["Rap", "Rock"]);
  expect(titles({ artist: "beyonce" }, tracks)).toEqual(["Rap"]);
  expect(titles({ artist: "!!!" }, tracks)).toEqual(["Rock"]);
  expect(titles({ artist: "दिल" }, [song("Heart", { artist: "दिल" }), song("Lentils", { artist: "दाल" })])).toEqual(["Heart"]);
  expect(titles({ yearFrom: 2000, yearTo: 2009 }, tracks)).toEqual(["Rock"]);
  expect(titles({ yearTo: 2009 }, tracks)).toEqual(["Rap", "Rock"]);
  expect(titles({ addedDays: 7 }, tracks)).toEqual(["Trap"]);
  expect(titles({ favorites: true }, tracks, [], ["/Rock"])).toEqual(["Rock"]);
  expect(titles({ genre: " , " }, tracks)).toHaveLength(4);
});

test("reads saved rules and ignores what it doesn't know", () => {
  for (const { rules } of PRESETS) expect(readRules(JSON.parse(JSON.stringify(rules)))).toEqual(rules);
  expect(readRules({ order: "mood", played: "in5", limit: -3, yearFrom: "x" })).toEqual({ ...NO_RULES, limit: 0 });
  for (const bad of [undefined, null, "x", []]) expect(readRules(bad)).toBeNull();
});

test("backups keep smart playlists", () => {
  const smart = { id: "s", name: "Top", createdAt: 1, tracks: [], rules: PRESETS[0].rules };
  const plain = { id: "p", name: "Mix", createdAt: 2, tracks: [] };
  const file = createBackup({ settings: null, notes: {}, songLyrics: {}, pinned: [], plays: [], playlists: { favorites: [], playlists: [smart, plain] } }, "0.4.0");
  expect(parseBackup(file, "0.4.0").playlists.playlists).toEqual([smart, plain]);
});

test("stays quick with a big library and history", () => {
  const tracks = Array.from({ length: 20_000 }, (_, i) => song(`Song ${i}`));
  const history = Array.from({ length: 100_000 }, (_, i) => play(`Song ${i % 5000}`, i / 100));
  const start = performance.now();
  expect(titles({ order: "plays", limit: 25 }, tracks, history)).toHaveLength(25);
  expect(performance.now() - start).toBeLessThan(2000);
});

test("filters by BPM range using track tags or bpmLookup", () => {
  const tracks = [
    song("Slow", { bpm: 85 }),
    song("Mid", { bpm: 120 }),
    song("Fast", { bpm: 155 }),
    song("Cached"),
    song("Unknown"),
  ];
  const all = (rules: Partial<SmartRules>) => {
    const full = { ...NO_RULES, ...rules };
    const counts = countPlays([], new TrackFinder(tracks), countsSince(full, NOW));
    return smartSongs(full, {
      tracks,
      counts,
      isFavorite: () => false,
      now: NOW,
      bpmLookup: (t) => (t.title === "Cached" ? 128 : undefined),
    }).map((t) => t.title);
  };
  expect(all({ bpmFrom: 100, bpmTo: 140 })).toEqual(["Cached", "Mid"]);
  expect(all({ bpmFrom: 125 })).toEqual(["Cached", "Fast"]);
  expect(all({ bpmTo: 100 })).toEqual(["Slow"]);
});

test("filters by duration range in seconds", () => {
  const tracks = [
    song("Interlude", { durationMs: 45_000 }),
    song("Pop", { durationMs: 210_000 }),
    song("Epic", { durationMs: 480_000 }),
  ];
  expect(titles({ minSeconds: 60, maxSeconds: 300 }, tracks)).toEqual(["Pop"]);
  expect(titles({ minSeconds: 200 }, tracks)).toEqual(["Epic", "Pop"]);
  expect(titles({ maxSeconds: 60 }, tracks)).toEqual(["Interlude"]);
});

test("filters by minimum plays", () => {
  const tracks = [song("A"), song("B"), song("C")];
  const history = [play("A", 1), play("A", 2), play("A", 3), play("B", 1)];
  expect(titles({ minPlays: 2 }, tracks, history)).toEqual(["A"]);
  expect(titles({ minPlays: 1 }, tracks, history)).toEqual(["A", "B"]);
});

test("excludes matching artists and genres", () => {
  const tracks = [
    song("One", { artist: "Daft Punk", genre: "Electronic" }),
    song("Two", { artist: "Guest", albumArtist: "Beyoncé", genre: "Pop" }),
    song("Three", { artist: "Miles Davis", genre: "Jazz" }),
    song("Four", { artist: "Holiday Choir", genre: "Holiday, Classical" }),
  ];
  expect(titles({ excludeArtist: "beyonce, holiday choir" }, tracks)).toEqual(["One", "Three"]);
  expect(titles({ excludeGenre: "holiday, pop" }, tracks)).toEqual(["One", "Three"]);
  expect(titles({ genre: "electronic, pop, jazz", excludeGenre: "pop" }, tracks)).toEqual(["One", "Three"]);
});

test("orders randomly with deterministic stability per seed", () => {
  const tracks = Array.from({ length: 20 }, (_, i) => song(`Track ${String(i).padStart(2, "0")}`));
  const counts = countPlays([], new TrackFinder(tracks), 0);
  const run = (seed: number, limit = 0) =>
    smartSongs({ ...NO_RULES, order: "random", limit }, { tracks, counts, isFavorite: () => false, now: NOW, seed }).map((t) => t.title);

  const first = run(42);
  const again = run(42);
  const other = run(99);
  const alpha = tracks.map((t) => t.title);

  expect(first).toEqual(again);
  expect(first).not.toEqual(alpha);
  expect(first).not.toEqual(other);
  expect(run(42, 5)).toEqual(first.slice(0, 5));
});

test("readRules preserves new optional fields and drops invalid ones", () => {
  const saved = {
    ...NO_RULES,
    order: "random",
    bpmFrom: 110,
    bpmTo: 135,
    minSeconds: 90,
    maxSeconds: 300,
    minPlays: 3,
    excludeArtist: "Skits",
    excludeGenre: "Holiday",
  };
  expect(readRules(JSON.parse(JSON.stringify(saved)))).toEqual(saved);
  expect(readRules({ ...NO_RULES, bpmFrom: -10, minSeconds: "bad", excludeGenre: 123 })).toEqual(NO_RULES);
});

test("a new smart playlist is named after its rules", () => {
  for (const p of PRESETS) expect(suggestName(p.rules)).toBe(p.name);
  const name = (rules: Partial<SmartRules>) => suggestName({ ...NO_RULES, ...rules });
  expect(name({ artist: "Daft Punk", order: "plays" })).toBe("Daft Punk, most played");
  expect(name({ genre: "rock", yearFrom: 1990, yearTo: 2005 })).toBe("Rock, 1990–2005");
  expect(name({ yearFrom: 2020, favorites: true })).toBe("Since 2020, favorites");
  expect(name({ addedDays: 7 })).toBe("Added in the last 7 days");
  expect(name({})).toBe("All songs");
});
