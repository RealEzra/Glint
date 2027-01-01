import { describe, expect, test } from "bun:test";
import { readSnapshot, updateSnapshot, slim } from "../src/lib/local/savedQueue";

const song = (title: string) => ({ path: `/m/${title}.mp3`, title, artist: "A", album: "", durationMs: 1000 });
const saved = { songs: ["a", "b", "c"].map(song), history: [0], unheard: 1, current: 1, upcoming: [2, 0], shuffle: true, repeat: "context" as const };

describe("the queue from last time", () => {
  test("reads what was saved and refuses damage", () => {
    expect(readSnapshot(JSON.parse(JSON.stringify(saved)))).toEqual(saved);
    expect(readSnapshot({ ...saved, upcoming: [2, 9, "x", -1], repeat: "?" })).toEqual({ ...saved, upcoming: [2], repeat: "off" });
    // Files from before this was kept
    expect(readSnapshot({ ...saved, unheard: undefined })).toEqual({ ...saved, unheard: 0 });
    expect(readSnapshot({ ...saved, history: [9, 0], unheard: 2 })).toEqual(saved);
    for (const bad of [null, {}, { ...saved, current: 3 }, { ...saved, songs: [{ path: 1 }] }]) expect(readSnapshot(bad)).toBeNull();
  });

  test("leaves out songs that are gone", () => {
    const without = (...gone: string[]) => updateSnapshot(saved, (t) => (gone.includes(t.title) ? null : t));
    const titles = (s: ReturnType<typeof without>) => s && [s.current, ...s.upcoming].map((i) => s.songs[i].title).join("");
    expect(titles(without())).toBe("bca");
    expect(titles(without("c"))).toBe("ba");
    expect(titles(without("b"))).toBe("ca");
    expect(without("a", "b", "c")).toBeNull();
    expect([without("b"), without("a")].map((s) => [s!.history.length, s!.unheard])).toEqual([[1, 1], [0, 0]]);
  });
});

test("songs that were passed over stay so when others are gone", () => {
  const jumped = { songs: ["a", "b", "c", "d"].map(song), history: [0, 1, 2], unheard: 0, passed: [1, 2], current: 3, upcoming: [], shuffle: false, repeat: "off" as const };
  expect(readSnapshot(jumped)).toEqual(jumped);
  expect(readSnapshot({ ...jumped, history: [9, 0, 1, 2], passed: [2, 3, "x"] })?.passed).toEqual([1, 2]);
  expect(readSnapshot({ ...jumped, passed: "broken" })?.passed).toBeUndefined();
  expect(updateSnapshot(jumped, (t) => (t.title === "b" ? null : t))).toMatchObject({ history: [0, 1], passed: [1] });
});

test("the saved queue keeps the tempo and key, so songs still blend on the beat", () => {
  const song = { path: "a", title: "A", artist: "B", album: "C", durationMs: 1, bpm: 128, key: "Am", genre: "Pop", addedAt: 5 };
  expect(JSON.parse(JSON.stringify(slim(song)))).toEqual({ path: "a", title: "A", artist: "B", album: "C", durationMs: 1, bpm: 128, key: "Am" });
});
