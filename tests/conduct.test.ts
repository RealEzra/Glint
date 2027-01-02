import { expect, test } from "bun:test";
import { Conductor, FASTEST, Hand, markFor, SLOWEST, speedFor } from "../src/lib/studio/conduct";

/** A hand that goes up and down `size` pixels. */
const wave = (bpm: number, size: number, ms: number) => {
  const hand = new Hand();
  const beats: { at: number; size: number }[] = [];
  for (let t = 0; t <= ms; t += 16) {
    const beat = hand.move(300 - (size / 2) * Math.cos((t / 60_000) * bpm * 2 * Math.PI), t);
    if (beat) beats.push(beat);
  }
  return beats;
};

test("a beat is where the hand turns upwards", () => {
  const beats = wave(120, 100, 5000);
  expect(beats.length).toBe(10);
  beats.forEach((b, i) => {
    expect(Math.abs(b.at - (250 + i * 500))).toBeLessThan(20);
    expect(Math.abs(b.size - 100)).toBeLessThan(8);
  });
  // A shaky hand
  expect(wave(400, 10, 3000)).toEqual([]);
});

test("the speed for a tempo, also when only every second beat is beaten", () => {
  expect(speedFor(100, 120)).toBeCloseTo(0.833, 2);
  expect(speedFor(60, 120)).toBe(1);
  expect(speedFor(250, 120)).toBeCloseTo(1.04, 2);
  for (let bpm = 30; bpm < 300; bpm += 7) expect(speedFor(bpm, 117)).toBeWithin(SLOWEST, FASTEST + 0.001);
});

const conduct = (c: Conductor, bpm: number, size: number | null, songBpm: number | null, ms: number, from = 0) => {
  const gap = 60_000 / bpm;
  let next = from;
  for (let t = from; t < from + ms; t += 20) {
    if (t >= next) c.beat((next += gap) - gap, size, songBpm, null);
    c.tick(t, 0.02);
  }
  return from + ms;
};

test("the song follows, and goes back to normal when the hand rests", () => {
  const c = new Conductor();
  const end = conduct(c, 100, 60, 120, 5000);
  expect(c.speed).toBeCloseTo(100 / 120, 1);
  expect(c.level).toBeLessThan(0.6);
  expect(c.isActive(end)).toBe(true);
  for (let t = end; t < end + 9000; t += 20) c.tick(t, 0.02);
  expect([c.speed, c.level, c.bpm]).toEqual([1, 1, null]);
});

test("one or two beats change nothing, and taps leave the volume alone", () => {
  const c = new Conductor();
  c.beat(0, null, 120, null);
  c.beat(900, null, 120, null);
  c.tick(900, 1);
  expect(c.speed).toBe(1);
  conduct(c, 140, null, 120, 4000, 1400);
  expect(c.level).toBe(1);
  expect(c.speed).toBeGreaterThan(1.12);
});

test("a song that's late catches up, and one that's early waits", () => {
  const run = (off: number) => {
    const c = new Conductor();
    for (let i = 0; i < 6; i++) c.beat(i * 500, null, 120, off);
    for (let i = 0; i < 20; i++) c.tick(2500, 0.1);
    return c.speed;
  };
  expect(run(-0.2)).toBeCloseTo(1.05);
  expect(run(0.2)).toBeCloseTo(0.95);
  expect(run(0.5)).toBeCloseTo(0.92);
});

test("without a known tempo, the first one that's beaten is normal", () => {
  const c = new Conductor();
  const end = conduct(c, 90, null, null, 4000);
  expect(c.speed).toBeCloseTo(1, 1);
  conduct(c, 110, null, null, 5000, end);
  expect(c.speed).toBeCloseTo(110 / 90, 1);
});

test("marks go from soft to loud", () => {
  expect([0, 0.35, 0.6, 1].map(markFor)).toEqual(["pp", "pp", "mp", "ff"]);
});
