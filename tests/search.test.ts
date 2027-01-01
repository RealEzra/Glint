import { expect, test } from "bun:test";
import type { LocalTrack } from "../src/lib/local/types";
import { buildSearchIndex, matchRank, searchLibrary, searchNamed } from "../src/lib/search";

const song = (title: string, artist: string, album: string, extra: Partial<LocalTrack> = {}): LocalTrack => ({
  path: `${artist}/${album}/${title}.mp3`, title, artist, album, durationMs: 200_000, ...extra,
});
const MAX = { songs: 5, groups: 3 };

test("finds songs, albums and artists, best names first", () => {
  const index = buildSearchIndex([
    song("Into the Blue", "Moby", "Everything Is Wrong"),
    song("Blue Monday", "New Order", "Substance"),
    song("Bluebird", "Beyoncé", "Blue Notes"),
    song("Crazy", "Blue Room", "One"),
    song("Gone", "Moby", "Everything Is Wrong", { missing: true }),
  ]);
  const found = searchLibrary(index, " blue", MAX);
  expect(found.songs.map((s) => s.title)).toEqual(["Blue Monday", "Bluebird", "Into the Blue", "Crazy"]);
  expect(found.albums.map((a) => a.name)).toEqual(["Blue Notes", "One"]);
  expect(found.artists.map((a) => a.name)).toEqual(["Blue Room"]);
  expect(searchLibrary(index, "beyonce", MAX).artists[0]).toMatchObject({ name: "Beyoncé", songs: 1 });
  // Files that can't be reached now can't be played either
  expect(searchLibrary(index, "gone", MAX).songs).toEqual([]);
  expect(searchLibrary(index, "  ", MAX)).toEqual({ songs: [], albums: [], artists: [] });
});

test("ranks by where the name matches", () => {
  expect(["sun up", "the sun", "unsung", "moon"].map((n) => matchRank(n, "sun"))).toEqual([0, 1, 2, 3]);
});

test("pages and actions are found by the start of any word", () => {
  const items = [{ name: "Ambient player", words: "full screen" }, { name: "Play" }, { name: "Shuffle", words: "random" }];
  expect(searchNamed(items, "pla", 5).map((i) => i.name)).toEqual(["Play", "Ambient player"]);
  expect(searchNamed(items, "screen", 5).map((i) => i.name)).toEqual(["Ambient player"]);
  // "dom" is only in the middle of a word
  expect(searchNamed(items, "dom", 5)).toEqual([]);
});

test("stays quick with a large library", () => {
  const tracks = Array.from({ length: 20_000 }, (_, i) => song(`Song ${i}`, `Artist ${i % 900}`, `Album ${i % 1800}`));
  const index = buildSearchIndex(tracks);
  searchLibrary(index, "warm up", MAX);
  const start = performance.now();
  for (const typed of ["s", "so", "song 199", "artist 12", "nothing like it"]) searchLibrary(index, typed, MAX);
  const each = (performance.now() - start) / 5;
  expect(searchLibrary(index, "song", MAX).songs).toHaveLength(5);
  // Far more than it takes, so a busy machine doesn't fail it
  expect(each).toBeLessThan(100);
});
