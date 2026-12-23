import { describe, expect, test } from "bun:test";
import { addRefs, moveItem, toRef, TrackFinder } from "../src/lib/local/playlists";
import type { LocalTrack } from "../src/lib/local/types";

const song = (path: string, title: string, durationMs = 200_000): LocalTrack => ({
  path, title, artist: "Artist", album: "Album", durationMs, year: 2020,
});

test("adding skips songs that are already there and keeps order", () => {
  const refs = addRefs([toRef(song("/a", "A"))], [song("/b", "B"), song("/a", "A"), song("/b", "B")]);
  expect(refs.map((r) => r.path)).toEqual(["/a", "/b"]);
  expect(addRefs(refs, [song("/a", "A")])).toBe(refs);
});

test("saved entries hold whole milliseconds and nothing extra", () => {
  expect(toRef(song("/a", "A", 1000.6))).toEqual({ path: "/a", title: "A", artist: "Artist", album: "Album", durationMs: 1001 });
});

test("moving works both ways and ignores bad positions", () => {
  expect(moveItem([1, 2, 3], 0, 2)).toEqual([2, 3, 1]);
  expect(moveItem([1, 2, 3], 2, 0)).toEqual([3, 1, 2]);
  expect(moveItem([1, 2, 3], 0, 9)).toEqual([1, 2, 3]);
});

describe("finding saved songs", () => {
  test("follows a moved file, but not a different version", () => {
    const moved = song("/new/a", "a", 201_000);
    const finder = new TrackFinder([song("/live", "A", 320_000), moved]);
    expect(finder.find(toRef(song("/old/a", "A")))).toBe(moved);
    expect(finder.find(toRef(song("/old/a", "A", 100_000)))).toBeNull();
  });

  test("prefers the exact path and keeps lost entries", () => {
    const exact = song("/a", "Renamed");
    const [first, second] = new TrackFinder([exact]).resolve([toRef(song("/a", "A")), toRef(song("/b", "B"))]);
    expect(first.track).toBe(exact);
    expect(second.track).toBeNull();
  });
});
