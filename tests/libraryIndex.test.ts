import { describe, expect, test } from "bun:test";
import { type AlbumSort, buildAlbums, buildArtists, buildGenres, fileType, findLetters, normalizeText, songMatcher, sortAlbums, sortSongs } from "../src/lib/local/libraryIndex";
import type { LocalTrack } from "../src/lib/local/types";
import { serverPath } from "../src/lib/server/serverSong";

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

  test("joins disc folders without an album artist, and plays one disc after the other", () => {
    const at = (path: string, more: Partial<LocalTrack> = {}) => song(path, { path, album: "The Wall", ...more });
    const albums = buildAlbums([
      at("C:\\The Wall\\CD2\\1.mp3", { trackNumber: 1 }), at("C:\\The Wall\\CD1\\2.mp3", { trackNumber: 2 }), at("C:\\The Wall\\CD1\\1.mp3", { trackNumber: 1 }),
      at("/m/The Wall/Disc 1/a.mp3"), at("/m/The Wall/disc 02/b.mp3"), at("/m/The Wall/bonus.mp3"),
      // Not discs, so these stay apart
      at("/x/1999/a.mp3"), at("/x/2000/a.mp3"), at("/x/ABCD1/a.mp3"), at("/x/CD 80s/a.mp3"), at("CD1/a.mp3"),
    ]);
    expect(albums.map((a) => titles(a.tracks)).sort()).toEqual([
      "/m/The Wall/bonus.mp3,/m/The Wall/Disc 1/a.mp3,/m/The Wall/disc 02/b.mp3",
      "/x/1999/a.mp3", "/x/2000/a.mp3", "/x/ABCD1/a.mp3", "/x/CD 80s/a.mp3",
      "C:\\The Wall\\CD1\\1.mp3,C:\\The Wall\\CD1\\2.mp3,C:\\The Wall\\CD2\\1.mp3", "CD1/a.mp3",
    ]);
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

test("search finds curly quotes, and keeps letters of other scripts apart", () => {
  const queen = song("Don’t Stop Me Now", { album: "“Heroes”" });
  expect(songMatcher("don't stop")(queen)).toBe(true);
  expect(songMatcher("DON’T \"heroes")(queen)).toBe(true);
  expect(songMatcher("mi casa")(song("Mí Casa"))).toBe(true);
  const different = (...names: string[]) => new Set(names.map(normalizeText)).size === names.length;
  expect(different("दिल", "दाल", "दल")).toBe(true);
  expect(different("バス", "ハス", "パス")).toBe(true);
  // The same letters, typed in one piece or two
  expect(normalizeText("バス")).toBe(normalizeText("ハ\u3099ス"));
  // Left out by most people who type these
  for (const [written, typed] of [["مُحَمَّد", "محمد"], ["שָׁלוֹם", "שלום"], ["Ёлка", "елка"], ["Ἀθήνα", "αθηνα"], ["❤\ufe0f", "❤"]]) {
    expect(normalizeText(written)).toBe(normalizeText(typed));
  }
  // Korean is found while a syllable is still being typed
  expect(songMatcher("방탄소녀")(song("봄날", { artist: "방탄소년단" }))).toBe(true);
  expect(songMatcher("봄 방탄")(song("봄날", { artist: "방탄소년단" }))).toBe(true);
});

test("sorting counts numbers properly and puts new songs first", () => {
  const list = [song("Track 10", { addedAt: 1 }), song("track 2", { addedAt: 3 }), song("Alpha", { addedAt: 2 })];
  expect(titles(sortSongs(list, "title"))).toBe("Alpha,track 2,Track 10");
  expect(titles(sortSongs(list, "added"))).toBe("track 2,Alpha,Track 10");
});

test("sorting by file type and size puts what nobody knows last", () => {
  const list = [
    song("Server", { path: serverPath("0123456789abcdef", "1.flac"), size: undefined }), song("B", { path: "C:\\Music\\b.mp3", size: 5 }), song("A", { path: "/music/a.MP3", size: 9 }),
    song("Folder", { path: "/my.songs/noending" }), song("F", { path: "/music/f.v2.flac", size: 50 }),
  ];
  expect(list.map(fileType)).toEqual(["", "MP3", "MP3", "", "FLAC"]);
  expect(["/music/.mp3", "/a/b.toolong", "content://media/42"].map((path) => fileType({ path }))).toEqual(["", "", ""]);
  expect(titles(sortSongs(list, "type"))).toBe("F,A,B,Folder,Server");
  expect(titles(sortSongs(list, "size"))).toBe("F,A,B,Folder,Server");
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
    const names = ["日本", "“Apple”", "Жук", "(1999)", "Beta", "¿Eh?", "7 Rings", "(Everything I Do)", "Echo", "Ábel", "中文", "'39", "(", "[Intro]", "Fire"];
    const sorted = sortSongs(names.map((name) => song(name)), "title").map((t) => t.title);
    expect(sorted.slice(0, 11)).toEqual(["(", "7 Rings", "'39", "(1999)", "Ábel", "“Apple”", "Beta", "Echo", "¿Eh?", "(Everything I Do)", "Fire"]);
    expect(findLetters(sorted).map((l) => l.letter + l.index)).toEqual(["#0", "A4", "B6", "E7", "F10", "I11", "Ж12", "漢13"]);
  });
});
