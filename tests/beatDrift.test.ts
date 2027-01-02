/** Beats stay right through parts without drums, also when the tempo in the file is rounded. */
import { expect, test } from "bun:test";
import { exactTempo } from "../src/lib/local/beatMatch";
import { findBars } from "../src/lib/local/bars";
import { studyRoad } from "../src/lib/local/road";

const RATE = 8000;
const now = () => Promise.resolve();

/** Drums on every beat of the loud parts. `tempo` is the one at each beat. Also answers where the beats are. */
function song(tempo: (beat: number) => number, parts: { bars: number; loud: boolean }[]) {
  const loud = parts.flatMap(({ bars, loud }) => Array.from({ length: bars * 4 }, () => loud));
  const beats = [0.2];
  loud.forEach((_, i) => beats.push(beats[i] + 60 / tempo(i)));
  const x = new Float32Array(Math.round((beats[beats.length - 1] + 1) * RATE));
  loud.forEach((on, b) => {
    const from = Math.round(beats[b] * RATE);
    for (let i = from; i < beats[b + 1] * RATE; i++) {
      const t = (i - from) / RATE;
      const drum = on ? Math.sin(2 * Math.PI * 60 * t) * Math.exp(-t * 9) * 0.8 + Math.sin(2 * Math.PI * 900 * t) * Math.exp(-t * 60) * 0.25 : 0;
      x[i] = drum + Math.sin((2 * Math.PI * 330 * i) / RATE) * (on ? 0.15 : 0.06);
    }
  });
  return { sound: { sampleRate: RATE, length: x.length, numberOfChannels: 1, getChannelData: () => x } as never, beats };
}

const off = (beats: number[], at: number) => Math.min(...beats.map((b) => Math.abs(b - at))) * 1000;

test("a rounded tempo isn't off at the drop after a quiet part", async () => {
  for (const [real, file, quiet] of [[127.6, 128, 24], [87.3, 87, 16], [174.5, undefined, 8]] as const) {
    const { sound, beats } = song(() => real, [{ bars: 24, loud: true }, { bars: quiet, loud: false }, { bars: 24, loud: true }]);
    const road = await studyRoad(sound, { bpm: file }, now);
    const drop = (24 + quiet) * 4;
    for (const beat of [drop, drop + 4, drop + 64]) expect(off(road.beats, beats[beat])).toBeLessThan(25);
    expect(road.drops.some((d) => Math.abs(road.beats[d] - beats[drop]) < 0.025)).toBe(true);
  }
});

test("a band that slowly gets faster is followed", async () => {
  const { sound, beats } = song((beat) => 120 * (1 + (0.01 * beat) / 256), [{ bars: 64, loud: true }]);
  const road = await studyRoad(sound, { bpm: 120 }, now);
  for (let beat = 8; beat < 248; beat += 16) expect(off(road.beats, beats[beat])).toBeLessThan(30);
});

test("the tempo is counted over more and more beats, and not past where they stop agreeing", () => {
  const at = (bpm: number, count: number) => Array.from({ length: count }, (_, i) => Math.round((i * 4 * bpm) / 60) * (60 / bpm));
  expect(exactTempo(at(127.6, 60), 128)).toBeCloseTo(127.6, 3);
  // With holes, and a few on the off-beat
  expect(exactTempo(at(127.6, 60).map((v, i) => (i > 20 && i < 32 ? null : i % 9 === 0 ? v + 0.235 : v)), 128)).toBeCloseTo(127.6, 2);
  expect(exactTempo([null, 4, null], 120)).toBeCloseTo(120, 9);
  expect(exactTempo([], 120)).toBeCloseTo(120, 9);
});

test("the bars find back when the count went wrong, but don't move to an off-beat", async () => {
  const beat = 0.5;
  const shifted = (by: number) => ({ bpm: 120, beatNear: (at: number) => (at > 60 && at < 90 ? null : (at >= 90 ? by : 0) + Math.round(at / beat) * beat) });
  const late = (await findBars(shifted(0.15), 160, 0, now))!;
  // 80 is in the quiet part, where it went wrong little by little
  for (const line of late.filter((at) => at > 92)) expect(Math.abs(((line - 0.15) / beat) - Math.round((line - 0.15) / beat)) * beat).toBeLessThan(0.02);
  expect(late.every((at, i) => i === 0 || (at - late[i - 1] > 1.9 && at - late[i - 1] < 2.1))).toBe(true);
  const offBeat = (await findBars(shifted(0.24), 160, 0, now))!;
  for (const line of offBeat) expect(Math.abs(line / beat - Math.round(line / beat)) * beat).toBeLessThan(0.02);
});
