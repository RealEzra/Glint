import { expect, test } from "bun:test";
import { joinPieces, layOut } from "../src/lib/local/joinPieces";
import { moveInRow, sungLines } from "../src/lib/lyrics/pieces";

const piece = (start: number, seconds: number) => ({ start, end: start + seconds });

test("pieces follow each other without the beat", () => {
  const { parts, length } = layOut([piece(5, 0.4), piece(1, 0.25)], null);
  expect(parts).toEqual([{ at: 0, seconds: expect.closeTo(0.4) }, { at: expect.closeTo(0.4), seconds: 0.25 }]);
  expect(length).toBeCloseTo(0.65);
});

test("on the beat, each piece starts with a half beat and none are heard at once", () => {
  // Half a beat is 0.25 seconds. The second one ends a little late and is cut
  const { parts, length } = layOut([piece(5, 0.2), piece(1, 0.3), piece(9, 0.4)], 0.5);
  expect(parts.map((p) => p.at)).toEqual([0, 0.25, 0.5]);
  expect(parts.map((p) => +p.seconds.toFixed(3))).toEqual([0.2, 0.25, 0.4]);
  expect(length).toBe(1);
  for (let round = 0; round < 200; round++) {
    const pieces = Array.from({ length: 6 }, () => piece(Math.random() * 60, 0.05 + Math.random() * 2));
    const plan = layOut(pieces, 0.48);
    expect(plan.length / 0.48).toBeCloseTo(Math.round(plan.length / 0.48), 6);
    plan.parts.forEach(({ at, seconds }, i) => {
      expect(at / 0.24).toBeCloseTo(Math.round(at / 0.24), 6);
      expect(at + seconds).toBeLessThanOrEqual((plan.parts[i + 1]?.at ?? plan.length) + 1e-9);
      // At most a quarter of a step is lost
      expect(seconds).toBeGreaterThan(pieces[i].end - pieces[i].start - 0.0601);
    });
  }
  expect(layOut([], 0.5)).toEqual({ parts: [], length: 0.5 });
});

test("the joined sound has each piece in its place, with soft edges", () => {
  const rate = 1000;
  const make = (length: number) => {
    const data = [new Float32Array(length), new Float32Array(length)];
    return { sampleRate: rate, numberOfChannels: 2, length, getChannelData: (c: number) => data[c] } as unknown as AudioBuffer;
  };
  const song = make(10 * rate);
  // Each second has its own loudness
  for (const c of [0, 1]) song.getChannelData(c).forEach((_, i, all) => (all[i] = (Math.floor(i / rate) + 1) / 10));
  const pieces = [piece(7, 0.4), piece(2, 0.4), piece(9.8, 0.4)];
  const joined = joinPieces(song, pieces, layOut(pieces, 1), make);
  const heard = joined.getChannelData(1);
  expect(joined.length).toBe(2000);
  expect(heard[0]).toBe(0);
  expect(heard[200]).toBeCloseTo(0.8);
  expect(heard[450]).toBe(0);
  expect(heard[700]).toBeCloseTo(0.3);
  // The song ends before the last piece does
  expect(heard[1100]).toBeCloseTo(1);
  expect(heard[1300]).toBe(0);
});

test("words with times are pieces, and other lines are whole", () => {
  const lines = [
    { timeMs: 1000, text: "Hello again world", words: [{ timeMs: 1000, text: "Hello " }, { timeMs: 1500, text: "again " }, { timeMs: 2100, text: "world", endMs: 2600 }] },
    { timeMs: 4000, text: "No times here" },
    { timeMs: 6000, text: "♪" },
  ];
  const [first, second, ...rest] = sungLines(lines, 20_000, 100);
  expect(rest).toEqual([]);
  expect(first.exact).toBe(true);
  expect(first.pieces.map((p) => p.text)).toEqual(["Hello", "again", "world"]);
  expect(first.pieces.map((p) => p.space)).toEqual([true, true, false]);
  expect(first.pieces.map((p) => p.start)).toEqual([0.9, 1.4, 2]);
  expect(first.pieces[2].end).toBeGreaterThan(2);
  expect(first.pieces[2].end).toBeLessThanOrEqual(2.5);
  expect([second.exact, second.pieces.length, second.pieces[0].text]).toEqual([false, 1, "No times here"]);
  const ids = [...first.pieces, ...second.pieces].map((p) => p.id);
  expect(new Set(ids).size).toBe(ids.length);
});

test("the row can be put in another order", () => {
  expect(moveInRow([1, 2, 3, 4], 0, 2)).toEqual([2, 3, 1, 4]);
  expect(moveInRow([1, 2, 3, 4], 3, 1)).toEqual([1, 4, 2, 3]);
  const row = [1, 2];
  expect(moveInRow(row, 0, -1)).toBe(row);
  expect(moveInRow(row, 1, 2)).toBe(row);
});
