import { describe, expect, test } from "bun:test";
import { type AlbumSort, buildAlbums, buildArtists, buildGenres, findLetters, songMatcher, sortAlbums, sortSongs } from "../src/lib/local/libraryIndex";
import type { LocalTrack } from "../src/lib/local/types";

const song = (title: string, extra: Partial<LocalTrack> = {}): LocalTrack => ({
  path: `/music/${extra.album ?? ""}/${title}.mp3`,
  title,
  artist: "Artist",
  album: "",
  durationMs: 1000,
  ...extra,
});
const titles = (tracks: LocalTrack[]) => tracks.map((t) => t.title).join(",");

describe("albums", () => {
  test("orders by disc and track, and joins discs in separate folders", () => {
    const [album, ...rest] = buildAlbums([
      song("d2t1", { path: "/x/cd2/1.mp3", album: "Live", albumArtist: "Band", discNumber: 2, trackNumber: 1 }),
      song("t10", { path: "/x/cd1/10.mp3", album: "Live", albumArtist: "Band", discNumber: 1, trackNumber: 10 }),
      song("t2", { path: "/x/cd1/2.mp3", album: "live", albumArtist: "Band", trackNumber: 2 }),
    ]);
    expect(rest).toEqual([]);
    expect(titles(album.tracks)).toBe("t2,t10,d2t1");
    expect(album.artist).toBe("Band");
  });

  test("keeps compilations together and same-named albums apart", () => {
    const albums = buildAlbums([
      song("a", { path: "/mix/a.mp3", album: "Hits", artist: "One" }),
      song("b", { path: "/mix/b.mp3", album: "Hits", artist: "Two" }),
      song("c", { path: "/other/c.mp3", album: "Hits", artist: "Three" }),
      song("loose"),
    ]);
    expect(albums.map((a) => a.artist)).toEqual(["Three", "Various Artists"]);
  });
});

test("artists: features go under the album artist, compilations under each artist", () => {
  const artists = buildArtists([
    song("a", { artist: "Daft Punk feat. X", albumArtist: "Daft Punk", album: "RAM" }),
    song("b", { artist: "daft punk", album: "RAM" }),
    song("c", { artist: "Solo", albumArtist: "Various Artists", album: "Hits" }),
  ]);
  expect(artists.map((a) => [a.name, a.tracks.length])).toEqual([["Daft Punk", 2], ["Solo", 1]]);
});

test("search ignores accents, case and word order across fields", () => {
  const halo = song("Halo", { artist: "Beyoncé", album: "Sasha Fierce" });
  expect(songMatcher("fierce BEYONCE")(halo)).toBe(true);
  expect(songMatcher("halo jay")(halo)).toBe(false);
  expect(songMatcher("  ")(halo)).toBe(true);
});

test("sorting counts numbers properly and puts new songs first", () => {
  const list = [song("Track 10", { addedAt: 1 }), song("track 2", { addedAt: 3 }), song("Alpha", { addedAt: 2 })];
  expect(titles(sortSongs(list, "title"))).toBe("Alpha,track 2,Track 10");
  expect(titles(sortSongs(list, "added"))).toBe("track 2,Alpha,Track 10");
});

describe("genres", () => {
  test("puts a song in each of its genres, whatever their case", () => {
    const genres = buildGenres([
      song("a", { genre: "Rock; Indie", album: "X" }),
      song("b", { genre: "rock" }),
      song("c", { genre: "Rock\0rock" }),
      song("d"),
    ]);
    expect(genres.map((g) => `${g.name}:${g.tracks.length}:${g.albumCount}`)).toEqual(["Indie:1:1", "Rock:3:1"]);
  });
});

describe("sorting albums and finding letters", () => {
  test("sorts by artist, year and when songs were added", () => {
    const albums = buildAlbums([
      song("1", { album: "B", artist: "Zed", year: 2001, addedAt: 5 }),
      song("2", { album: "A", artist: "Yan", year: 1999, addedAt: 1 }),
      song("3", { album: "A", artist: "Yan", year: 1999, addedAt: 9 }),
      song("4", { album: "C", artist: "Yan", year: 1990 }),
    ]);
    const order = (sort: AlbumSort) => sortAlbums(albums, sort).map((a) => a.title).join("");
    expect([order("title"), order("artist"), order("year"), order("added")]).toEqual(["ABC", "CAB", "BAC", "ABC"]);
  });

  test("ignores accents and opening quotes, and groups numbers", () => {
    const names = ["(1999)", "7 Rings", "Ábel", "“Apple”", "Beta", "Жук", "中文", "日本"];
    expect(findLetters(names).map((l) => l.letter + l.index)).toEqual(["#0", "A2", "B4", "Ж5", "漢6"]);
  });
});
