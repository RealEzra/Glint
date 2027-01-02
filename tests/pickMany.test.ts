import { expect, test } from "bun:test";
import { findCopy } from "../src/lib/jam/match";
import { addLabel, inFileOrder, lengthNote, roomFor, tick } from "../src/lib/jam/pickMany";
import type { LocalTrack } from "../src/lib/local/types";

const track = (path: string, title: string, durationMs = 100_000) => ({ path, title, artist: "Unknown Artist", album: "", durationMs }) as LocalTrack;
const songs = (count: number, by: number) => Array.from({ length: count }, () => ({ by }));

test("counts the room for one person and for the whole Jam", () => {
  expect(roomFor([], 1)).toBe(30);
  expect(roomFor(songs(12, 1), 1)).toBe(18);
  expect(roomFor(songs(12, 1), 1, 20)).toBe(0);
  expect(roomFor([...songs(90, 2), ...songs(5, 1)], 1)).toBe(5);
  expect(roomFor(songs(100, 2), 1)).toBe(0);
});

test("keeps the order that a folder shows", () => {
  const files = ["b/10 End", "b/2 Mid", "a/3 Other", "b/1 Start"].map((p) => track(p, p));
  expect(inFileOrder(files).map((t) => t.path)).toEqual(["a/3 Other", "b/1 Start", "b/2 Mid", "b/10 End"]);
});

test("ticks as many as fit, and swaps when it's only one", () => {
  const two = tick(new Set(["a"]), "b", 2);
  expect([...two]).toEqual(["a", "b"]);
  expect(tick(two, "c", 2)).toBe(two);
  expect([...tick(two, "a", 2)]).toEqual(["b"]);
  expect([...tick(new Set(["a"]), "b", 1)]).toEqual(["b"]);
});

test("files without tags match by name, but not another version", () => {
  const mine = [track("/x/Beat v3.wav", "Beat v3"), track("/x/Beat v4.wav", "Beat v4")];
  const shared = { title: "Beat v4", artist: "", album: "", durationMs: 100_000 };
  expect(findCopy(mine, shared)?.path).toBe("/x/Beat v4.wav");
  expect(findCopy(mine, { ...shared, title: "Beat v5" })).toBe(null);
  // The same name twice: the closer length
  expect(findCopy([track("/a", "Beat", 103_000), track("/b", "Beat", 100_100)], { ...shared, title: "Beat" })?.path).toBe("/b");
});

test("says when the own copy is longer or shorter", () => {
  expect(lengthNote(100_400, 100_000)).toBe(null);
  expect(lengthNote(0, 100_000)).toBe(null);
  expect(lengthNote(102_000, 100_000)).toContain("2 seconds longer");
  expect(lengthNote(99_000, 100_000)).toContain("1 second shorter");
});

test("the button says how many songs will be added", () => {
  expect([addLabel(1, 30), addLabel(12, 30), addLabel(30, 30), addLabel(42, 18), addLabel(5, 1)]).toEqual([
    "Add the song", "Add all 12 songs", "Add all 30 songs", "Add the first 18 of 42 songs", "Add the first of 5 songs",
  ]);
});
