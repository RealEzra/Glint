import { expect, test } from "bun:test";
import type { LyricLine } from "../src/lib/lyrics/lrclib";
import { firstLetter, followTurn, leadIn, partAt, singParts } from "../src/lib/lyrics/singBack";

const line = (timeMs: number, text: string): LyricLine => ({ timeMs, text });
/** Two verses: five lines, then a long break, then two. */
const LINES = [...[0, 1, 2, 3, 4].map((i) => line(10_000 + i * 4000, `line ${i}`)), line(30_000, ""), line(50_000, "line 5"), line(54_000, "line 6")];
const verses = () => singParts(LINES, null, 90_000, 0, "verse");

test("a song falls into its verses, or into pairs of lines without a lonely one", () => {
  expect(verses().map((p) => p.lines.map((l) => l.text.slice(5)).join(""))).toEqual(["01234", "56"]);
  expect(singParts(LINES, null, 90_000, 0, "lines").map((p) => p.lines.map((l) => l.text.slice(5)).join(""))).toEqual(["01", "234", "56"]);
  const long = Array.from({ length: 10 }, (_, i) => line(1000 + i * 3000, `line ${i}`));
  expect(singParts(long, null, 90_000, 0, "verse").map((p) => p.lines.length)).toEqual([4, 6]);
  expect(singParts([], null, 90_000, 0, "verse")).toEqual([]);
});

test("every part comes twice, and the song only goes back in between", () => {
  const parts = verses();
  let state = { part: 0, turn: "listen" as "listen" | "sing" };
  let at = 9_000;
  const log: string[] = [];
  for (let i = 0; i < 4000; i++) {
    const next = followTurn(parts, state, at);
    if (next) {
      state = next.state;
      log.push(`${state.part}${state.turn[0]}${next.seek === undefined ? "" : ` ${next.seek}`}`);
      at = next.seek ?? at;
    }
    at += 50;
  }
  expect(log).toEqual([`0s ${leadIn(parts[0])}`, `1l ${leadIn(parts[1])}`, `1s ${leadIn(parts[1])}`, "2l"]);
});

test("parts right after each other go on without a jump", () => {
  const parts = singParts(LINES, null, 90_000, 0, "lines");
  expect(followTurn(parts, { part: 0, turn: "sing" }, parts[0].to)).toEqual({ state: { part: 1, turn: "listen" } });
});

test("who goes somewhere else in the song listens there first", () => {
  const parts = verses();
  expect(followTurn(parts, { part: 0, turn: "sing" }, 52_000)).toEqual({ state: { part: 1, turn: "listen" } });
  expect(followTurn(parts, { part: 1, turn: "sing" }, 12_000)).toEqual({ state: { part: 0, turn: "listen" } });
  expect(followTurn(parts, { part: 2, turn: "listen" }, 51_000)).toEqual({ state: { part: 1, turn: "listen" } });
  // Long before the first line nothing is wrong
  expect(followTurn(parts, { part: 0, turn: "listen" }, 0)).toBeNull();
  expect(followTurn(parts, { part: 2, turn: "listen" }, 80_000)).toBeNull();
  expect(partAt(parts, 89_000)).toBe(2);
});

test("the first letter helps, also behind a bracket and with an accent", () => {
  expect(firstLetter("(hello")).toEqual(["(h", "ello"]);
  expect(firstLetter("élan")).toEqual(["é", "lan"]);
  expect(firstLetter("e\u0301lan")).toEqual(["e\u0301", "lan"]);
  expect(firstLetter("–")).toEqual(["–", ""]);
});
