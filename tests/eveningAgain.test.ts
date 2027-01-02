import { afterAll, beforeAll, expect, test } from "bun:test";
import { eveningNotes, songNames } from "../src/lib/history/eveningAgain";
import type { LocalTrack } from "../src/lib/local/types";
import { fakeApp } from "./fakeApp";

const at = (h: number, m: number) => new Date(2026, 2, 3, h, m).getTime();
const play = (name: string, playedAt: number, listenedMs?: number) => ({ id: name, name, artist: "Nova", album: "A", durationMs: 200_000, playedAt, listenedMs }) as never;

test("an evening knows the time of each song, what came again and what was skipped", () => {
  const plays = [play("One", at(23, 42), 190_000), play("Two", at(23, 46), 12_000), play("one", at(23, 47)), play("Three", at(23, 51), 120_000)];
  const notes = eveningNotes({ from: at(23, 42), to: at(23, 55), plays });
  expect(notes[0].title).toContain("11:42");
  expect(notes.map((n) => n.text)).toEqual(["You played it twice that night.", "You skipped it after 0:12.", "You played it once more.", ""]);
  expect(songNames(plays)).toHaveLength(3);
});

let putBack = () => {};
let program: typeof import("../src/store/programStore");
let player: typeof import("../src/store/playerStore").usePlayerStore;
beforeAll(async () => {
  putBack = fakeApp(async () => null);
  player = (await import("../src/store/playerStore")).usePlayerStore;
  program = await import("../src/store/programStore");
});
afterAll(() => putBack());

const song = (n: number): LocalTrack => ({ path: `/m/${n}.mp3`, title: `Song ${n}`, artist: "Nova", album: "A", durationMs: 200_000 });
const show = (n: number) => player.setState({ track: { id: `${n}`, title: `Song ${n}`, artist: "Nova", durationMs: 200_000 } as never });
const shown = () => program.useProgramStore.getState();
const begin = async (...songs: number[]) => {
  player.setState({ playLocalTracks: async () => {} });
  await shown().play("March 3", songs.map((n) => ({ track: song(n), title: `T${n}`, text: "" })));
};

test("the words follow the song, also one that comes twice", async () => {
  show(9);
  await begin(1, 2, 1, 3);
  // The song from before doesn't count as one of them
  expect(shown().place).toBe(-1);
  const places = [1, 2, 1, 3, 1].map((n) => (show(n), shown().place));
  expect(places).toEqual([0, 1, 2, 3, 2]);
});

test("one song from elsewhere is a wish, and three are other music", async () => {
  await begin(1, 2);
  show(1);
  show(7);
  expect(shown()).toMatchObject({ place: -1, name: "March 3" });
  show(2);
  expect(shown().place).toBe(1);
  for (const n of [6, 7, 8]) show(n);
  expect(shown().songs).toEqual([]);
  // Also when the first song never came
  show(9);
  await begin(1, 2);
  for (const n of [6, 7, 8]) show(n);
  expect(shown().songs).toEqual([]);
});
