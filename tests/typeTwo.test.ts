import { expect, test } from "bun:test";
import { NEW_GAME, passTime, typeLines } from "../src/lib/lyrics/typeAlong";
import { NO_TALLIES, partsOf, typeForTwo, winnerOf } from "../src/lib/lyrics/typeTwo";

const lines = typeLines([{ timeMs: 1000, text: "left one" }, { timeMs: 3000, text: "right one" }, { timeMs: 6000, text: "left two" }, { timeMs: 9000, text: "right two" }], 14_000);

test("lines take turns, and each key counts for whoever has the line", () => {
  // The end of one line and the start of the next in one go
  const { game, tallies } = typeForTwo(lines, NEW_GAME, NO_TALLIES, "left onerighx", 3000);
  expect(game).toMatchObject({ line: 1, at: 4, hits: 11, wrong: 1 });
  expect(tallies).toEqual([{ hits: 7, wrong: 0, done: 1 }, { hits: 4, wrong: 1, done: 0 }]);
  expect(partsOf(lines, tallies)).toEqual([50, 25]);
  expect(winnerOf(partsOf(lines, tallies), tallies)).toBe(0);
});

test("a line that ran out counts for nobody", () => {
  const late = passTime(lines, NEW_GAME, 5000);
  expect(late.line).toBe(1);
  const { tallies } = typeForTwo(lines, late, NO_TALLIES, "right one", 5000);
  expect(partsOf(lines, tallies)).toEqual([0, 50]);
});

test("waiting for the singer changes nothing, and with the same part the more exact one wins", () => {
  expect(typeForTwo(lines, NEW_GAME, NO_TALLIES, "left oneright oneleft", 1000).game.line).toBe(2);
  const same = typeForTwo(lines, { ...NEW_GAME, line: 3 }, NO_TALLIES, "r", 1000);
  expect(same.tallies).toBe(NO_TALLIES);
  expect(winnerOf([80, 80], [{ hits: 1, wrong: 3, done: 0 }, { hits: 1, wrong: 1, done: 0 }])).toBe(1);
  expect(winnerOf([80, 80], NO_TALLIES)).toBeNull();
});
