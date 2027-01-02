import { expect, test } from "bun:test";
import { evenOut, followGrid, nextHit } from "../src/lib/local/playAlong";
import { chromaOf, fits, keyFrom, moveKey, nameKey, nearestFit, readKey } from "../src/lib/studio/musicKey";

const RATE = 44100;
/** A spectrum in decibels with a peak for each note, and its overtones. */
function spectrumOf(notes: number[], tune = 0): Float32Array {
  const spectrum = new Float32Array(8192).fill(-120);
  const binHz = RATE / 2 / spectrum.length;
  for (const note of notes) {
    for (const [times, db] of [[1, -20], [2, -32], [3, -40]]) {
      const at = (440 * 2 ** ((note + tune - 69) / 12) * times) / binHz;
      for (let i = Math.floor(at) - 2; i <= at + 3; i++) spectrum[i] = Math.max(spectrum[i], db - 6 * (i - at) ** 2);
    }
  }
  return spectrum;
}
const add = (all: number[][]) => all.reduce((sum, one) => sum.map((v, i) => v + one[i]));

test("keys are read however they're written", () => {
  expect(readKey("F# minor")).toEqual({ root: 6, minor: true });
  expect(readKey("Am")).toEqual({ root: 9, minor: true });
  expect(readKey("8B")).toEqual({ root: 0, minor: false });
  expect(readKey("8A")).toEqual({ root: 9, minor: true });
  expect(readKey("Bb")).toEqual({ root: 10, minor: false });
  for (const nothing of [null, undefined, "", "loud"]) expect(readKey(nothing)).toBeNull();
  // Every key finds itself again by its own name
  for (let root = 0; root < 12; root++) for (const minor of [true, false]) expect(readKey(nameKey({ root, minor }))).toEqual({ root, minor });
});

test("notes that don't fit move to one that does", () => {
  const c = { root: 0, minor: false };
  expect([60, 62, 64, 65, 67, 69, 71].every((n) => fits(c, n))).toBe(true);
  expect(fits(c, 61)).toBe(false);
  expect(nearestFit(c, 61)).toBe(60);
  expect(nearestFit(c, 64)).toBe(64);
  for (let root = 0; root < 12; root++) for (let n = 40; n < 80; n++) expect(fits({ root, minor: true }, nearestFit({ root, minor: true }, n))).toBe(true);
});

test("the key is found in what a song sounds like", () => {
  // C, F, G, C and Am, Dm, E, Am, moved to every key
  for (let up = 0; up < 12; up++) {
    const heard = (chords: number[][], tune = 0) => keyFrom(add(chords.map((c) => chromaOf(spectrumOf(c.map((n) => n + up), tune), RATE, tune))));
    expect(heard([[48, 60, 64, 67], [53, 60, 65, 69], [55, 59, 62, 67], [48, 60, 64, 67]])).toEqual({ root: up, minor: false });
    expect(heard([[45, 60, 64, 69], [50, 62, 65, 69], [52, 59, 64, 68], [45, 60, 64, 69]])).toEqual({ root: (up + 9) % 12, minor: true });
    // A record that turns faster
    expect(heard([[48, 60, 64, 67], [53, 60, 65, 69], [55, 59, 62, 67], [48, 60, 64, 67]], 0.7)).toEqual({ root: up, minor: false });
  }
  expect(keyFrom(new Array(12).fill(1))).toBeNull();
  expect(keyFrom(new Array(12).fill(0))).toBeNull();
});

test("a changed pitch moves the key, and the rest is tuned", () => {
  expect(moveKey({ root: 11, minor: false }, 2)).toEqual({ key: { root: 1, minor: false }, cents: 0 });
  expect(moveKey({ root: 0, minor: true }, -1.25)).toEqual({ key: { root: 11, minor: true }, cents: -25 });
});

test("drums land on the beat and never twice", () => {
  expect(nextHit(10.1, 0, 0.5, null)).toBeCloseTo(10.5);
  expect(nextHit(10.5, 0, 0.5, null)).toBeCloseTo(10.5);
  // Tapped a little before or after a beat, so that beat is done
  expect(nextHit(10.45, 0, 0.5, 10.45)).toBeCloseTo(11);
  expect(nextHit(10.55, 0, 0.5, 10.55)).toBeCloseTo(11);
  expect(nextHit(10.4, 0, 0.5, 10.5)).toBeCloseTo(11);
  let [last, hits] = [null as number | null, 0];
  for (let now = 3; now < 13; now += 0.025) {
    const at = nextHit(now, 0.2, 0.5, last);
    if (at - now > 0.12) continue;
    if (last !== null) expect(at - last).toBeCloseTo(0.5);
    [last, hits] = [at, hits + 1];
  }
  expect(hits).toBe(20);
});

test("the beat is followed without jumps", () => {
  const before = { bpm: 120, beatAt: 0.1 };
  expect(followGrid(before, null)).toBe(before);
  expect(followGrid(null, before)).toBe(before);
  // 20 ms late, ten beats on
  expect(followGrid(before, { bpm: 120, beatAt: 5.12 })!.beatAt).toBeCloseTo(5.105);
  expect(followGrid(before, { bpm: 120, beatAt: 5.35 })!.beatAt).toBeCloseTo(5.35);
  expect(followGrid(before, { bpm: 90, beatAt: 5.12 })).toEqual({ bpm: 90, beatAt: 5.12 });
});

test("fast notes come evenly, and still follow the song", () => {
  // The song's position is up to 15 ms off, as it is in the browser
  let before: number | null = null;
  const gaps: number[] = [];
  for (let i = 0; i < 60; i++) {
    const at = evenOut(i * 0.25 + (i % 2 ? 0.015 : -0.015), before, 0.25);
    if (before !== null && i > 4) gaps.push(at - before);
    before = at;
  }
  for (const gap of gaps) expect(Math.abs(gap - 0.25)).toBeLessThan(0.008);
  // A jump in the song is a jump
  expect(evenOut(9, 5, 0.25)).toBe(9);
  expect(evenOut(3, null, 0.25)).toBe(3);
});
