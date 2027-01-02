import { expect, test } from "bun:test";
import { BUILD_BEATS, tensionAt } from "../src/lib/local/buildUp";
import { barToLandOn, landingNear, landings, nextLanding, studyRoad } from "../src/lib/local/road";

const RATE = 8000;
const BEAT = 0.5;

/** Quiet and loud parts of some bars each, with a kick on every beat of the loud ones. The first beat is at `start`. */
function song(parts: { bars: number; loud: boolean }[], start = 0.2) {
  const bars = parts.reduce((sum, p) => sum + p.bars, 0);
  const samples = new Float32Array(Math.round((start + bars * 4 * BEAT + 1) * RATE));
  let bar = 0;
  for (const part of parts) {
    for (let beat = bar * 4; beat < (bar + part.bars) * 4; beat++) {
      const at = Math.round((start + beat * BEAT) * RATE);
      for (let i = 0; i < BEAT * RATE && at + i < samples.length; i++) {
        const t = i / RATE;
        const click = Math.sin(2 * Math.PI * 900 * t) * Math.exp(-t * 60) * 0.25;
        const kick = part.loud ? Math.sin(2 * Math.PI * 60 * t) * Math.exp(-t * 9) * 0.8 : 0;
        samples[at + i] = click + kick + Math.sin(2 * Math.PI * 330 * t) * (part.loud ? 0.15 : 0.04);
      }
    }
    bar += part.bars;
  }
  return { sampleRate: RATE, length: samples.length, numberOfChannels: 1, getChannelData: () => samples };
}
const now = () => Promise.resolve();
const atBar = (bar: number, start = 0.2) => start + bar * 4 * BEAT;

test("finds the places where a song gets big, on the first beat of a bar", async () => {
  for (const start of [0.2, 0.85]) {
    const road = await studyRoad(song([{ bars: 8, loud: false }, { bars: 16, loud: true }, { bars: 7, loud: false }, { bars: 12, loud: true }], start) as never, { bpm: 120 }, now);
    expect(road.drops.map((beat) => road.beats[beat])).toHaveLength(2);
    expect(road.beats[road.drops[0]]).toBeCloseTo(atBar(8, start), 1);
    expect(road.beats[road.drops[1]]).toBeCloseTo(atBar(31, start), 1);
  }
});

test("a song that stays the same has bars, but no drops", async () => {
  const road = await studyRoad(song([{ bars: 30, loud: true }]) as never, { bpm: 120 }, now);
  expect(road.beats.length).toBeGreaterThan(100);
  expect(road.drops).toEqual([]);
});

const road = { shape: new Float32Array(), low: new Float32Array(), step: 0.02, beats: Array.from({ length: 101 }, (_, i) => i * BEAT), first: 2, drops: [30, 62] };

test("a tap leads to the next drop, or to a bar when that's far away or too close", () => {
  expect(nextLanding(road, 10 * BEAT)).toBe(30);
  // Only two beats are left, so it's the one after
  expect(nextLanding(road, 28 * BEAT)).toBe(38);
  expect(nextLanding(road, 30.5 * BEAT)).toBe(62);
  expect(nextLanding(road, 70.2 * BEAT)).toBe(82);
  expect(nextLanding(road, 95 * BEAT)).toBeNull();
});

test("letting go lands on the start of a bar, also a little late", () => {
  expect(barToLandOn(road, 7.2 * BEAT, 0.15)).toBe(10);
  expect(barToLandOn(road, 10 * BEAT + 0.1, 0.15)).toBe(10);
  expect(barToLandOn(road, 10 * BEAT + 0.2, 0.15)).toBe(14);
});

test("someone can point at a place, and the bar beside it is meant", () => {
  expect(landingNear(road, 0, 14.4 * BEAT, "bar")).toBe(14);
  expect(landingNear(road, 0, 15.2 * BEAT, "bar")).toBe(14);
  expect(landingNear(road, 0, 16.1 * BEAT, "beat")).toBe(16);
  expect(landingNear(road, 13 * BEAT, 14 * BEAT, "bar")).toBeNull();
  expect(landings(road, 0).slice(0, 3)).toEqual([6, 10, 14]);
});

test("a shorter build-up ends the same way", () => {
  for (const length of [3, 4, 6]) {
    const [top, full] = [tensionAt(length, length), tensionAt(BUILD_BEATS)];
    expect(top.highPass).toBeCloseTo(full.highPass);
    expect(top.repeat).toBe(full.repeat);
    expect(tensionAt(0, length).repeat).toBe(0);
  }
  expect([1, 2, 3].map((beats) => tensionAt(beats, 4).repeat)).toEqual([0, 0.25, 0.125]);
});
