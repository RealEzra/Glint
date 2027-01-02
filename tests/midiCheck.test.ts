import { expect, test } from "bun:test";
import { midiKind, MidiMeter } from "../src/lib/effects/midiCheck";

test("names what a controller sends", () => {
  expect([0x90, 0x85, 0xb3, 0xe0, 0xa0, 0xd0, 0xf8, 0xfe].map(midiKind)).toEqual(["keys", "keys", "knobs", "pitch wheel", "pressure", "pressure", "clock", "sensing"]);
});

test("measures the wait of pressed keys only", () => {
  const meter = new MidiMeter();
  expect(meter.waits).toBe(null);
  [3, 1, 20].forEach((waited, i) => {
    meter.hear([0x90, 60 + i, 100], waited, i * 200);
    meter.hear([0x80, 60 + i, 0], 90, i * 200 + 100);
  });
  expect(meter.waits).toEqual({ usual: 3, longest: 20 });
  expect(meter.last[0]).toEqual({ note: 62, waited: 20 });
  expect(meter.twice).toBe(0);
});

test("counts messages each second, and keys that come through two ports", () => {
  const meter = new MidiMeter();
  for (let t = 0; t < 10_000; t += 20) meter.hear([0xf8], 0, t);
  expect(meter.rates(10_000).clock).toBeCloseTo(50, 0);
  expect(meter.rates(20_000)).toEqual({});
  meter.hear([0x90, 60, 100], 1, 20_000);
  meter.hear([0x90, 60, 100], 1, 20_004);
  meter.hear([0x90, 60, 100], 1, 20_200);
  expect(meter.twice).toBe(1);
});
