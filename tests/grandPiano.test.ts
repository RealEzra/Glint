import { expect, test } from "bun:test";
import { brightness, levelOf, madeNote, makePianoNote, pianoSeconds } from "../src/lib/studio/grandPiano";

const RATE = 44_100;
/** How much of one frequency there is, from `from` seconds on. */
function tone(samples: Float32Array, hertz: number, from = 0.05, seconds = 0.4) {
  let [a, b] = [0, 0];
  const [start, count] = [Math.round(from * RATE), Math.round(seconds * RATE)];
  for (let i = 0; i < count; i++) {
    const window = 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / count);
    a += samples[start + i] * window * Math.cos((2 * Math.PI * hertz * i) / RATE);
    b += samples[start + i] * window * Math.sin((2 * Math.PI * hertz * i) / RATE);
  }
  return (4 * Math.hypot(a, b)) / count;
}

test("every key has a note that was made close to it", () => {
  for (let note = 21; note <= 108; note++) expect(Math.abs(madeNote(note) - note)).toBeLessThanOrEqual(1);
});

test("notes are in tune, about as loud as each other, and end in silence", () => {
  for (const note of [21, 45, 60, 69, 84, 108]) {
    const [left, right] = makePianoNote(note, RATE);
    const base = 440 * 2 ** ((note - 69) / 12);
    if (note >= 45 && note <= 84) expect(tone(left, base)).toBeGreaterThan(tone(left, base * 1.06) * 8);
    // The highest notes are so short that they'd be too sharp otherwise
    expect(levelOf(left, right, RATE)).toBeGreaterThan(note > 100 ? 0.1 : 0.19);
    expect(levelOf(left, right, RATE)).toBeLessThan(0.3);
    const top = left.reduce((most, v, i) => Math.max(most, Math.abs(v), Math.abs(right[i])), 0);
    expect(top).toBeLessThan(1.6);
    expect(Math.abs(left[0]) + Math.abs(left[left.length - 1])).toBeLessThan(1e-4);
    expect(left.every(Number.isFinite)).toBe(true);
  }
});

test("it fades like strings do: high tones first, low notes last", () => {
  const [left] = makePianoNote(48, RATE);
  const base = 440 * 2 ** ((48 - 69) / 12);
  const kept = (n: number) => tone(left, n * base * Math.sqrt(1 + 2.3e-4 * n * n), 1.5) / tone(left, n * base * Math.sqrt(1 + 2.3e-4 * n * n), 0.03);
  expect(kept(1)).toBeGreaterThan(0.1);
  expect(kept(1)).toBeGreaterThan(kept(8) * 1.5);
  expect(pianoSeconds(30)).toBeGreaterThan(pianoSeconds(90) * 2);
});

test("a soft touch is darker", () => {
  expect(brightness(60, 0.2)).toBeLessThan(brightness(60, 1) / 3);
});
