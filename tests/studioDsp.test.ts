import { expect, test } from "bun:test";
import { curveDb, ownMakeupDb, ratioFor } from "../src/lib/studio/compressor";
import {
  addTap, BiquadFilter, correlation, findTrigger, freshSamples, hertzToPart, Knock, LoudnessMeter, partToHertz, peaking, readSpectrum, SILENCE_DB, SpectrumMeter, spools, tapTempo, toDb, TruePeak, VuNeedle, vuPart,
} from "../src/lib/studio/dsp";

const RATE = 48_000;
const sine = (hertz: number, db: number, seconds: number, phase = 0, rate = RATE) =>
  Float32Array.from({ length: Math.round(rate * seconds) }, (_, i) => 10 ** (db / 20) * Math.sin((2 * Math.PI * hertz * i) / rate + phase));

test("the spectrum shows a tone at its frequency and level", () => {
  const meter = new SpectrumMeter(8192);
  // Exactly between no two steps, so nothing leaks
  const hertz = (171 * RATE) / 8192;
  const full = sine(hertz, 0, 8192 / RATE);
  const power = meter.measure(full, full);
  expect(power.indexOf(Math.max(...power))).toBe(171);
  expect(10 * Math.log10(power[171])).toBeCloseTo(0, 2);
  expect(10 * Math.log10(power[400])).toBeLessThan(-100);

  // One side only has half the power
  expect(10 * Math.log10(meter.measure(full, new Float32Array(8192))[171])).toBeCloseTo(-3.01, 2);
  expect(10 * Math.log10(meter.measure(sine(hertz, -20, 1), sine(hertz, -20, 1))[171])).toBeCloseTo(-20, 2);

  const steps = new Float32Array(300);
  readSpectrum(meter.measure(full, full), RATE, steps);
  const at = steps.indexOf(Math.max(...steps));
  expect(partToHertz((at + 0.5) / 300) / hertz).toBeCloseTo(1, 1);
  expect(Math.max(...steps)).toBeCloseTo(0, 1);
  readSpectrum(meter.measure(new Float32Array(8192), new Float32Array(8192)), RATE, steps);
  expect(Math.max(...steps)).toBe(SILENCE_DB);
});

test("every octave is equally wide", () => {
  expect([20, 20_000].map(hertzToPart)).toEqual([0, 1]);
  expect(hertzToPart(2000) - hertzToPart(1000)).toBeCloseTo(hertzToPart(200) - hertzToPart(100), 6);
  expect(partToHertz(hertzToPart(440))).toBeCloseTo(440, 6);
});

test("the needle gets there in 300 ms and swings a little past it", () => {
  const needle = new VuNeedle(RATE);
  const tone = sine(1000, -14, 1.2);
  const target = 10 ** (-14 / 20);
  const seen: number[] = [];
  for (let at = 0; at < tone.length; at += 480) {
    needle.add(tone.subarray(at, at + 480));
    seen.push(needle.level / target);
  }
  const arrived = seen.findIndex((level) => level >= 0.99) * 10 + 10;
  expect(arrived).toBeGreaterThanOrEqual(270);
  expect(arrived).toBeLessThanOrEqual(330);
  expect(Math.max(...seen)).toBeGreaterThan(1.005);
  expect(Math.max(...seen)).toBeLessThan(1.03);
  expect(toDb(needle.level)).toBeCloseTo(-14, 1);
  needle.add(new Float32Array(RATE));
  expect(needle.level).toBeLessThan(0.001);
  expect(vuPart(3)).toBe(1);
  expect(vuPart(0)).toBeCloseTo(0.708, 3);
});

test("loudness matches the broadcast standard", () => {
  // 0 dBFS at 997 Hz is -3.01 LUFS on one side, and 0 on both
  const measure = (db: number, sides: 1 | 2, rate = RATE) => {
    const meter = new LoudnessMeter();
    const tone = sine(997, db, 5, 0, rate);
    meter.add(tone, sides === 2 ? tone : new Float32Array(tone.length), rate);
    return meter;
  };
  expect(measure(0, 1).integrated).toBeCloseTo(-3.01, 1);
  for (const rate of [44_100, 48_000, 96_000]) {
    const meter = measure(-23, 2, rate);
    for (const value of [meter.momentary, meter.shortTerm, meter.integrated, meter.loudest]) expect(value).toBeCloseTo(-23, 1);
  }
  expect(measure(-23, 2).seconds).toBeCloseTo(5, 5);

  // EBU Tech 3341, case 3: the quiet parts don't count
  const meter = new LoudnessMeter();
  for (const [db, seconds] of [[-36, 10], [-23, 60], [-36, 10]]) {
    const tone = sine(1000, db, seconds);
    meter.add(tone, tone, RATE);
  }
  expect(Math.abs(meter.integrated + 23)).toBeLessThan(0.1);
  meter.add(new Float32Array(RATE * 5), new Float32Array(RATE * 5), RATE);
  expect(meter.momentary).toBe(-Infinity);
  expect(Math.abs(meter.integrated + 23)).toBeLessThan(0.1);
  meter.reset();
  expect([meter.integrated, meter.shortTerm, meter.peakDb, meter.seconds]).toEqual([-Infinity, -Infinity, SILENCE_DB, 0]);
});

test("deep bass and highs count differently", () => {
  const at = (hertz: number) => {
    const meter = new LoudnessMeter();
    const tone = sine(hertz, -20, 3);
    meter.add(tone, tone, RATE);
    return meter.integrated;
  };
  expect(at(30)).toBeLessThan(-24);
  expect(at(8000)).toBeGreaterThan(-17.5);
});

test("finds the peak between two samples", () => {
  // Every sample of this tone misses its top by 3 dB
  const tone = sine(RATE / 4, 0, 0.1, Math.PI / 4);
  expect(toDb(Math.max(...tone))).toBeCloseTo(-3.01, 1);
  const whole = new TruePeak().add(tone.subarray(100));
  expect(Math.abs(toDb(whole))).toBeLessThan(0.7);
  const parts = new TruePeak();
  parts.add(tone.subarray(0, 1000));
  expect(Math.abs(toDb(parts.add(tone.subarray(1000, 1333))))).toBeLessThan(0.7);
});

test("tells how alike both sides are", () => {
  const tone = sine(440, -6, 0.1);
  expect(correlation(tone, tone)).toBeCloseTo(1, 5);
  expect(correlation(tone, tone.map((s) => -s))).toBeCloseTo(-1, 5);
  expect(correlation(tone, sine(440, -6, 0.1, Math.PI / 2))).toBeCloseTo(0, 1);
  expect(correlation(tone, new Float32Array(tone.length))).toBe(0);
  expect(correlation(new Float32Array(9), new Float32Array(9))).toBeNull();
});

test("starts drawing a wave at the same place each time", () => {
  const phaseAt = (offset: number) => {
    const wave = Float32Array.from({ length: 4096 }, (_, i) => Math.sin((2 * Math.PI * 110 * (i + offset)) / RATE) * 0.5 + Math.sin((2 * Math.PI * 2200 * (i + offset)) / RATE) * 0.1);
    return (((findTrigger(wave, 2048, RATE) + offset) * 110) / RATE) % 1;
  };
  const first = phaseAt(0);
  for (const offset of [37, 150, 301, 777]) {
    const gap = Math.abs(phaseAt(offset) - first);
    expect(Math.min(gap, 1 - gap)).toBeLessThan(0.02);
  }
  expect(findTrigger(new Float32Array(4096), 2048, RATE)).toBe(0);
});

test("an equalizer band raises its own tone", () => {
  const filter = new BiquadFilter(peaking(1000, 6, 1.41, RATE));
  const out = sine(1000, -20, 0.5).map((s) => filter.next(s));
  expect(toDb(Math.max(...out.subarray(RATE / 4)))).toBeCloseTo(-14, 1);
});

test("taps make a tempo", () => {
  const taps = [0, 508, 1017, 1525, 2034].reduce<number[]>((all, at) => addTap(all, at), []);
  expect(tapTempo(taps)).toBeCloseTo(118, 0);
  expect(tapTempo([0, 500])).toBeNull();
  // One late tap
  expect(tapTempo([0, 500, 1000, 1700, 2200, 2700])).toBeCloseTo(120, 0);
  expect(addTap(taps, 9000)).toEqual([9000]);
});

test("one spool shrinks while the other grows", () => {
  expect(spools(0)).toEqual({ left: 1, right: 0.42 });
  expect(spools(1)).toEqual({ left: 0.42, right: 1 });
  const { left, right } = spools(0.5);
  expect(left).toBeCloseTo(right, 9);
  expect(left).toBeGreaterThan(0.71);
  expect(spools(7)).toEqual(spools(1));
});

test("finds what's new even when the clock is off", () => {
  const song = Float32Array.from({ length: 20_000 }, (_, i) => Math.sin(i * i * 1e-5));
  const window = song.subarray(4000, 4000 + 8192);
  const end = 4000 + 8192;
  const tail = song.subarray(end - 896 - 64, end - 896);
  for (const guess of [896, 768, 1024, 128]) expect(freshSamples(window, tail, guess)).toBe(896);
  expect(freshSamples(window, song.subarray(0, 64), 640)).toBe(640);
  expect(freshSamples(window, song.subarray(0, 64), 99_999)).toBe(8192);
  expect(freshSamples(new Float32Array(8192), new Float32Array(64), 512)).toBe(512);
});

test("the compressor's curve matches what browsers do", () => {
  // Measured with a DynamicsCompressorNode in Edge
  for (const [set, makeup, loudest] of [
    [{ threshold: -24, ratio: 4, knee: 12 }, 8.21, -5.09],
    [{ threshold: -22, ratio: 2, knee: 18 }, 3.43, -2.13],
    [{ threshold: -40, ratio: 6, knee: 20 }, 14.61, -9.06],
  ] as const) {
    expect(Math.abs(ownMakeupDb(set) - makeup)).toBeLessThan(0.6);
    expect(Math.abs(curveDb(0, set) + ownMakeupDb(set) - loudest)).toBeLessThan(1);
    expect(curveDb(set.threshold, set)).toBe(set.threshold);
  }
});

test("the true peak doesn't depend on how long the blocks are", () => {
  const tone = Float32Array.from({ length: 4000 }, (_, i) => 0.7 * Math.sin(i * 0.77 + 0.4));
  const whole = new TruePeak().add(tone);
  // Long and short blocks take turns, so what's left of a long one must not count
  const mixed = new TruePeak();
  let most = 0, at = 0;
  for (const length of [1500, 40, 900, 7, 1200, 353]) most = Math.max(most, mixed.add(tone.subarray(at, (at += length))));
  expect(at).toBe(4000);
  expect(most).toBeCloseTo(whole, 6);
  mixed.add(new Float32Array(20));
  expect(mixed.add(new Float32Array(20))).toBe(0);
});

test("the end of the compressor's curve follows the pointer at every threshold and knee", () => {
  for (const threshold of [-60, -24, -20, -12, -6, -4, -1]) {
    for (const knee of [0, 6, 12, 30, 40]) {
      for (const ratio of [1, 1.5, 4, 12, 20]) {
        const set = { threshold, knee, ratio };
        expect(ratioFor(curveDb(0, set), { ...set, ratio: 3 })).toBeCloseTo(ratio, 6);
      }
      // As far down as it goes
      expect(ratioFor(-60, { threshold, knee, ratio: 3 })).toBeGreaterThan(20);
    }
  }
  expect(ratioFor(-30, { threshold: 0, knee: 12, ratio: 3 })).toBe(3);
});

test("a needle shakes after a tap on the glass, and comes to rest", () => {
  const knock = new Knock();
  expect(knock.moving).toBe(false);
  expect(knock.next(0.1)).toBe(0);
  knock.hit();
  const seen = Array.from({ length: 180 }, () => knock.next(1 / 60));
  expect(Math.max(...seen)).toBeGreaterThan(0.06);
  expect(Math.max(...seen)).toBeLessThan(0.16);
  expect(Math.min(...seen)).toBeLessThan(-0.03);
  expect(knock.moving).toBe(false);
  // Slow computers draw fewer frames, but see the same
  knock.hit();
  for (let i = 0; i < 20; i++) expect(Math.abs(knock.next(0.1))).toBeLessThan(0.16);
});
