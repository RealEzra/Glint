import { afterAll, beforeAll, expect, test } from "bun:test";
import { askedKey } from "../src/lib/foryou/quiz";
import { knowsFirst, pickMonths } from "../src/lib/foryou/firstHeard";
import { dueNow, mergeMissed, type Missed, noteAnswer, readMissed } from "../src/lib/foryou/quizMissed";
import type { LocalTrack } from "../src/lib/local/types";
import { fakeApp } from "./fakeApp";

let prepareRounds: typeof import("../src/lib/foryou/quizRounds").prepareRounds;
let putBack = () => {};
beforeAll(async () => {
  putBack = fakeApp(async () => null);
  ({ prepareRounds } = await import("../src/lib/foryou/quizRounds"));
});
afterAll(() => putBack());

const DAY = 86_400_000;
const track = (n: number): LocalTrack => ({ path: `/${n}.mp3`, title: `Song ${n}`, artist: `Artist ${n}`, album: `Album ${n}`, durationMs: 200_000 });
function seeded(seed: number) {
  let s = seed + 1;
  return () => (s = (s * 16807) % 2147483647) / 2147483647;
}

test("a wrong answer is asked again after some days, until it's right", () => {
  let missed = noteAnswer([], "sound", "a", false, 0);
  missed = noteAnswer(missed, "cover", "a", false, 0);
  expect(dueNow(missed, "sound", DAY).size).toBe(0);
  expect([...dueNow(missed, "sound", 3 * DAY)]).toEqual(["a"]);
  missed = noteAnswer(missed, "sound", "a", false, 3 * DAY);
  expect(missed).toHaveLength(2);
  expect(dueNow(missed, "sound", 4 * DAY).size).toBe(0);
  missed = noteAnswer(missed, "sound", "a", true, 7 * DAY);
  expect(missed).toEqual([{ mode: "cover", song: "a", at: 0 }]);
  expect(noteAnswer(missed, "sound", "b", true, 0)).toBe(missed);
});

test("reads only what fits, and adds what a backup has", () => {
  const a: Missed = { mode: "sound", song: "a", at: 5 };
  const b: Missed = { mode: "since", song: "b", at: 9 };
  expect(readMissed([a, null, { ...a, mode: "chess" }, { ...a, song: 4 }, { ...a, at: "x" }])).toEqual([a]);
  expect(readMissed("no")).toEqual([]);
  expect(mergeMissed([a], [{ ...a, at: 1 }, b])).toEqual([b, a]);
});

test("songs that are due are in the next game, and not all at its start", async () => {
  const tracks = Array.from({ length: 300 }, (_, i) => track(i));
  const due = tracks.slice(100, 110).map((t) => askedKey(t, "sound"));
  const sources = { tracks, plays: () => 1, songLyrics: {}, seenLyrics: new Map(), knownWords: () => null, playing: null, again: new Set(due) };
  const places = new Set<number>();
  for (let seed = 0; seed < 8; seed++) {
    const rounds = (await prepareRounds("sound", sources, seeded(seed), () => {}, () => false)).slice(0, 10);
    expect(rounds.filter((r) => r.again)).toHaveLength(3);
    rounds.forEach((r, i) => r.again && places.add(i));
  }
  expect(Math.max(...places)).toBeGreaterThan(5);
});

test("asks for the month a song was first played, among others that are clearly apart", async () => {
  const since = new Date(2022, 0, 1).getTime();
  const now = new Date(2024, 11, 1).getTime();
  const first = new Date(2023, 4, 12).getTime();
  for (let seed = 0; seed < 20; seed++) {
    const { right, choices } = pickMonths(track(1), first, since, now, seeded(seed))!;
    expect(choices).toHaveLength(4);
    const months = choices.map((c) => Number(c.key));
    expect(months).toEqual([...months].sort((a, b) => a - b));
    for (let i = 1; i < 4; i++) expect(months[i] - months[i - 1]).toBeGreaterThanOrEqual(3);
    expect(choices.find((c) => c.key === right)?.label).toContain("2023");
    expect(choices.filter((c) => c.fact)).toHaveLength(1);
  }
  // What was there from the start was heard before, and a short history has too few months
  expect(knowsFirst(since + 10 * DAY, since, now)).toBe(false);
  expect(knowsFirst(first, since, now)).toBe(true);
  expect(knowsFirst(since + 60 * DAY, since, since + 90 * DAY)).toBe(false);
  const tracks = Array.from({ length: 12 }, (_, i) => track(i));
  const sources = { tracks, plays: () => 3, songLyrics: {}, seenLyrics: new Map(), knownWords: () => null, playing: null };
  const when = (t: LocalTrack) => (tracks.indexOf(t) < 5 ? first : since);
  expect(await prepareRounds("since", { ...sources, first: { at: when, since, now } }, seeded(1), () => {}, () => false)).toHaveLength(5);
});
