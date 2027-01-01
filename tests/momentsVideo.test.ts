import { describe, expect, test } from "bun:test";
import { addSound, partAt, planMoments, soundBars } from "@/lib/foryou/momentsVideo";

const moment = (lengthMs: number, startMs = 0) => ({ startMs, lengthMs });

describe("moments as a video", () => {
  test("moments keep their length while they fit, and the long ones are cut first", () => {
    expect(planMoments([moment(10_000, 5000), moment(15_000)])).toEqual({
      lengthMs: 25_000, parts: [{ atMs: 0, startMs: 5000, lengthMs: 10_000 }, { atMs: 10_000, startMs: 0, lengthMs: 15_000 }],
    });
    expect(planMoments([moment(60_000), moment(5000), moment(60_000)]).parts.map((p) => p.lengthMs)).toEqual([20_000, 5000, 20_000]);
    expect(planMoments([moment(60_000)]).lengthMs).toBe(45_000);
    expect(planMoments(Array.from({ length: 20 }, () => moment(15_000))).parts).toHaveLength(8);
    expect(planMoments([])).toEqual({ lengthMs: 0, parts: [] });
  });

  test("they fade into each other, but the first and last picture are whole", () => {
    const { parts } = planMoments([moment(5000), moment(5000)]);
    expect(partAt(parts, 0)).toEqual({ index: 0, intoMs: 0, alpha: 1 });
    expect(partAt(parts, 4999.9).alpha).toBeLessThan(0.01);
    expect(partAt(parts, 5000)).toEqual({ index: 1, intoMs: 0, alpha: 0 });
    expect(partAt(parts, 7500).alpha).toBe(1);
    expect(partAt(parts, 99_999)).toEqual({ index: 1, intoMs: 5000, alpha: 1 });
  });

  test("the right part of each song is heard, on both sides", () => {
    const rate = 1000;
    const song = [Float32Array.from({ length: 20_000 }, (_, i) => i / 20_000)];
    const into = [new Float32Array(10_000), new Float32Array(10_000)];
    addSound(into, song, { atMs: 5000, startMs: 8000, lengthMs: 5000 }, rate);
    expect(into[0][4999]).toBe(0);
    expect(into[0][5000]).toBe(0);
    expect(into[0][7500]).toBeCloseTo(0.525);
    expect(into[1][7500]).toBe(into[0][7500]);
    expect(Math.abs(into[0][9999])).toBeLessThan(0.01);
  });

  test("a song that ends early leaves silence", () => {
    const into = [new Float32Array(1000), new Float32Array(1000)];
    addSound(into, [new Float32Array(500).fill(1)], { atMs: 0, startMs: 400, lengthMs: 1000 }, 1000);
    expect(into[0][500]).toBe(0);
    expect(soundBars([new Float32Array(500)], { atMs: 0, startMs: 400, lengthMs: 1000 }, 1000, 4)).toEqual([0, 0, 0, 0]);
  });

  test("bars show where it's loud", () => {
    const song = [Float32Array.from({ length: 4000 }, (_, i) => (i < 2000 ? 0.1 : 0.4))];
    expect(soundBars(song, { atMs: 0, startMs: 0, lengthMs: 4000 }, 1000, 2).map((v) => Math.round(v * 100))).toEqual([25, 100]);
  });
});
