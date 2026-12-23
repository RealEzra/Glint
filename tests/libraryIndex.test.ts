import { describe, expect, test } from "bun:test";
import { buildAlbums, buildArtists, songMatcher, sortSongs } from "../src/lib/local/libraryIndex";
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
