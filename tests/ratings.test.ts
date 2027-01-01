import { expect, test } from "bun:test";
import { backupContents, type BackupData, createBackup, mergePlaylists, parseBackup } from "../src/lib/backup/backup";
import { sortSongs } from "../src/lib/local/libraryIndex";
import { toRef, TrackFinder } from "../src/lib/local/playlists";
import { rateSong, type Rating, readRatings } from "../src/lib/local/ratings";
import { NO_RULES, readRules, smartSongs, type SmartRules, suggestName } from "../src/lib/local/smartPlaylists";
import type { LocalTrack } from "../src/lib/local/types";

const song = (title: string, x: Partial<LocalTrack> = {}): LocalTrack => ({ path: `/${title}.mp3`, title, artist: "A", album: "B", durationMs: 200_000, ...x });
const rated = (title: string, stars: number): Rating => ({ ...toRef(song(title)), stars });

test("a song has one rating, and 0 takes it away", () => {
  let ratings = rateSong([], toRef(song("One")), 3);
  ratings = rateSong(ratings, toRef(song("Two")), 5);
  ratings = rateSong(ratings, toRef(song("One")), 4);
  expect(ratings.map((r) => [r.title, r.stars])).toEqual([["Two", 5], ["One", 4]]);
  expect(rateSong(ratings, toRef(song("One")), 0)).toEqual([rated("Two", 5)]);
});

test("a moved file keeps its stars, and new ones replace the old entry", () => {
  const moved = song("One", { path: "/new/One.mp3" });
  const saved = [rated("One", 2)];
  expect(new TrackFinder([moved]).find(saved[0])?.path).toBe("/new/One.mp3");
  expect(rateSong(saved, toRef(moved), 5, saved[0])).toEqual([{ ...toRef(moved), stars: 5 }]);
});

test("only 1 to 5 stars are read", () => {
  expect(readRatings([rated("a", 5), rated("b", 0), rated("c", 6), { ...rated("d", 1), stars: "4" }, { ...rated("e", 1), stars: NaN }, rated("f", 2.2)]).map((r) => [r.title, r.stars])).toEqual([["a", 5], ["f", 2]]);
});

test("backups hold stars, and restoring keeps the ones given here", () => {
  const data: BackupData = { settings: null, notes: {}, songLyrics: {}, pinned: [], plays: [], playlists: { favorites: [], playlists: [], ratings: [rated("One", 2), rated("Two", 4)] } };
  expect(parseBackup(createBackup(data, "0.8.0"), "0.8.0").playlists).toEqual(data.playlists);
  expect(backupContents(data)).toEqual(["2 songs with stars"]);
  const here = { favorites: [], playlists: [], ratings: [{ ...toRef(song("One", { path: "/elsewhere.mp3" })), stars: 5 }] };
  const merged = mergePlaylists(here, data.playlists);
  expect(merged.ratings).toEqual([here.ratings[0], rated("Two", 4)]);
  expect(mergePlaylists(merged, data.playlists)).toEqual(merged);
  // Backups from before there were stars
  expect(mergePlaylists(here, { favorites: [], playlists: [] }).ratings).toEqual(here.ratings);
});

test("smart playlists and the library use stars", () => {
  const tracks = [song("None"), song("Two"), song("Five"), song("Four")];
  const stars: Record<string, number> = { "/Two.mp3": 2, "/Five.mp3": 5, "/Four.mp3": 4 };
  const starsOf = (path: string) => stars[path] ?? 0;
  const titles = (rules: Partial<SmartRules>) => smartSongs({ ...NO_RULES, ...rules }, { tracks, counts: new Map(), isFavorite: () => false, starsOf, now: 0 }).map((t) => t.title);
  expect(titles({ minStars: 4 })).toEqual(["Five", "Four"]);
  expect(titles({ order: "stars" })).toEqual(["Five", "Four", "Two"]);
  expect(titles({})).toHaveLength(4);
  expect(sortSongs(tracks, "rating", starsOf).map((t) => t.title)).toEqual(["Five", "Four", "Two", "None"]);
  expect(readRules({ minStars: 9 })?.minStars).toBe(5);
  expect(suggestName({ ...NO_RULES, minStars: 5, genre: "Jazz" })).toBe("Jazz, 5 stars");
});
