import { describe, expect, test } from "bun:test";
import { changes, keepItem, keepList } from "../src/lib/keepSame";

const song = (title: string, coverUrl: string | null = null) => ({ title, coverUrl });

describe("keepItem", () => {
  test("keeps the old object when nothing changed", () => {
    const old = song("A");
    expect(keepItem(old, song("A"))).toBe(old);
  });
  test("takes the new one when a cover arrives or a field is added", () => {
    const old = song("A");
    expect(keepItem(old, song("A", "x"))).toEqual(song("A", "x"));
    expect(keepItem<object>(old, { ...song("A"), uri: "u" })).toEqual({ ...song("A"), uri: "u" });
    expect(keepItem(null, old)).toBe(old);
  });
});

describe("keepList", () => {
  const old = [song("A"), song("B")];
  test("keeps the old list when nothing changed", () => {
    expect(keepList(old, [song("A"), song("B")])).toBe(old);
    const none: object[] = [];
    expect(keepList(none, [])).toBe(none);
  });
  test("keeps the items that are the same", () => {
    const next = keepList(old, [song("A"), song("B", "x")]);
    expect(next).not.toBe(old);
    expect(next[0]).toBe(old[0]);
    expect(next[1].coverUrl).toBe("x");
  });
  test("notices songs that were added or left", () => {
    expect(keepList(old, [song("A")])).toEqual([song("A")]);
    expect(keepList(old, [song("A"), song("B"), song("C")])).toHaveLength(3);
  });
});

test("changes looks only at what is in the patch", () => {
  const now = { track: null as object | null, isPlaying: false, volume: 5 };
  expect(changes(now, { track: null, isPlaying: false })).toBe(false);
  expect(changes(now, { isPlaying: true })).toBe(true);
});
