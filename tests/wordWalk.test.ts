import { afterAll, beforeAll, expect, test } from "bun:test";
import type { LocalTrack } from "../src/lib/local/types";
import type { SongWords } from "../src/lib/lyrics/findWords";
import { findWalks, leaveAt, linePieces, pickWalk } from "../src/lib/lyrics/wordWalk";
import { fakeApp } from "./fakeApp";

const song = (title: string, lines: string[], timed = true): SongWords => ({ key: title, title, artist: "A", durationMs: 1000, lines, times: timed ? lines.map((_, i) => i * 1000) : null });
const rest = async () => {};
const walks = (keys: string[], songs: SongWords[], counts: (s: SongWords) => boolean = () => true) => findWalks(new Set(keys), songs, counts, rest, () => false);

test("a line falls into words that can be clicked, and the rest stays as it was", () => {
  const pieces = linePieces("Don't stop, the Café-Lights at 3!");
  expect(pieces.map((p) => p.text).join("")).toBe("Don't stop, the Café-Lights at 3!");
  expect(pieces.flatMap((p) => p.key ?? [])).toEqual(["dont", "stop", "the", "cafe", "lights"]);
  const japanese = linePieces("夜に駆ける").flatMap((p) => p.key ?? []);
  expect(japanese).toContain("夜");
  expect(japanese).not.toContain("に");
});

test("finds the first place of a word in every other song, as a whole word", async () => {
  const songs = [song("One", ["nothing here", "the Night is young", "night again"]), song("Two", ["a knight rides"]), song("Three", ["last night"], false), song("Four", ["tonight, night"]), song("夜", ["今夜は眠れない"])];
  const found = await walks(["night", "夜"], songs, (s) => s.title !== "Four");
  expect(found.get("night")).toEqual([{ song: songs[0], timeMs: 1000, line: "the Night is young" }]);
  expect(found.get("夜")?.map((h) => h.song.title)).toEqual(["夜"]);
});

test("words that are in nearly every song lead nowhere", async () => {
  const songs = Array.from({ length: 40 }, (_, i) => song(`S${i}`, [i % 2 ? "the river runs" : "the sea", i < 10 ? "love is blind" : "so it goes"]));
  const found = await walks(["the", "river", "love", "blind"], songs);
  expect([...found.keys()].sort()).toEqual(["blind", "love"]);
  // A few songs are always fine
  expect((await walks(["the"], songs.slice(0, 3))).get("the")).toHaveLength(3);
  expect((await findWalks(new Set(["love"]), songs.concat(songs), () => true, rest, () => true)).size).toBe(0);
});

test("goes to songs that weren't visited first, and leaves with the next line", () => {
  const hits = ["a", "b"].map((t) => ({ song: song(t, ["x"]), timeMs: 0, line: "x" }));
  for (const random of [() => 0, () => 0.99]) expect(pickWalk(hits, new Set(["a"]), random)?.song.title).toBe("b");
  expect(pickWalk(hits, new Set(["a", "b"]), () => 0)?.song.title).toBe("a");
  expect(pickWalk([], new Set(), () => 0)).toBeNull();
  expect(leaveAt([0, 4000, 9000], 3000)).toBe(4000);
  expect(leaveAt([0, 4000, 9000], 3900)).toBe(8900);
  expect(leaveAt([0, 4000], 5000)).toBe(5000);
});

let putBack = () => {};
let walk: typeof import("../src/store/wordWalkStore").useWordWalkStore;
beforeAll(async () => {
  putBack = fakeApp(async () => null);
  walk = (await import("../src/store/wordWalkStore")).useWordWalkStore;
});
afterAll(() => putBack());

test("the walk grows, and starts anew after other music", () => {
  const t = (name: string): LocalTrack => ({ path: `/${name}`, title: name, artist: "A", album: "", durationMs: 1 });
  walk.getState().step(t("a"), t("b"), "night");
  walk.getState().step(t("b"), t("c"), "rain");
  const names = () => walk.getState().steps.map((s) => [s.word, s.track.title]);
  expect(names()).toEqual([[null, "a"], ["night", "b"], ["rain", "c"]]);
  walk.getState().step(t("x"), t("y"), "sun");
  expect(names()).toEqual([[null, "x"], ["sun", "y"]]);
  walk.getState().step(null, t("z"), "sea");
  expect(names()).toEqual([["sea", "z"]]);
});
