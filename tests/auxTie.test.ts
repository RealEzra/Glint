import { expect, test } from "bun:test";
import { auxTie } from "../src/lib/jam/auxTie";

const board = (...scores: [songs: number, stars: number][]) => scores.map(([songs, stars], id) => ({ id, name: `Person ${id}`, songs, stars }));

test("two people are first together once a round is over", () => {
  expect(auxTie(board([2, 4.5], [2, 4.5], [2, 3]))?.map((p) => p.id)).toEqual([0, 1]);
  expect(auxTie(board([3, 4], [3, 4]))).not.toBeNull();
  // Somebody's turn is still to come
  expect(auxTie(board([2, 4.5], [2, 4.5], [1, 3]))).toBeNull();
  // Three of them, only one song each, or not quite the same
  expect(auxTie(board([2, 4], [2, 4], [2, 4]))).toBeNull();
  expect(auxTie(board([1, 5], [1, 5]))).toBeNull();
  expect(auxTie(board([2, 4.5], [2, 4.4]))).toBeNull();
  expect(auxTie(board([2, 4.5]))).toBeNull();
  expect(auxTie([])).toBeNull();
});
