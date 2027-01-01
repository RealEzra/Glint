import { describe, expect, test } from "bun:test";
import { addRefs, moveItem, restoreRefs, toRef, TrackFinder, type TrackRef } from "../src/lib/local/playlists";
import type { LocalTrack } from "../src/lib/local/types";

const song = (path: string, title: string, durationMs = 200_000): LocalTrack => ({
  path, title, artist: "Artist", album: "Album", durationMs, year: 2020,
});

test("adding skips songs that are already there and keeps order", () => {
  const refs = addRefs([toRef(song("/a", "A"))], [song("/b", "B"), song("/a", "A"), song("/b", "B")]);
  expect(refs.map((r) => r.path)).toEqual(["/a", "/b"]);
  expect(addRefs(refs, [song("/a", "A")])).toBe(refs);
});

test("adding skips songs that were moved, but never another song or copy", () => {
  const moved = song("/new/a", "A", 201_000);
  const [mp3, flac] = [song("/b.mp3", "B"), song("/b.flac", "B")];
  const library = [moved, mp3, flac, song("/live", "A", 320_000)];
  const refs = [toRef(song("/old/a", "A")), toRef(mp3), toRef(song("server:1a:x", "C"))];
  expect(addRefs(refs, [moved], library)).toBe(refs);
  const added = addRefs(refs, [flac, moved, library[3], song("server:1a:y", "C")], library);
  expect(added.slice(3).map((r) => r.path)).toEqual(["/b.flac", "/live", "server:1a:y"]);
  expect(added.slice(0, 3)).toEqual(refs);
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

test("undo puts removed songs back in their exact places", () => {
  const list = [..."abcde"].map((path) => ({ path, title: path, artist: "", album: "", durationMs: 1 }));
  const names = (refs: TrackRef[]) => refs.map((r) => r.path).join("");
  const without = (...gone: number[]) => list.filter((_, i) => !gone.includes(i));
  for (const gone of [[0], [4], [1, 2], [0, 1, 4], [0, 1, 2, 3, 4]]) {
    expect(names(restoreRefs(without(...gone), list, gone))).toBe("abcde");
  }
  const x = { ...list[0], path: "x" };
  // Others were added, moved, removed or added again since
  expect(names(restoreRefs([...without(1, 2), x], list, [2, 1]))).toBe("abcdex");
  expect(names(restoreRefs([list[4], list[0]], list, [1]))).toBe("eab");
  expect(names(restoreRefs([list[3], list[4]], list, [2]))).toBe("cde");
  expect(names(restoreRefs([...without(1), { ...list[1] }], list, [1]))).toBe("acdeb");
  expect(names(restoreRefs([x], list, [1]))).toBe("xb");
});
