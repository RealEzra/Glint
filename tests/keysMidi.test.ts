import { expect, test } from "bun:test";
import { DRUM_PADS, KEYS_PADS, learnMidi, midiAction, type MidiTarget, readBend, readMidiMap, targetName } from "../src/lib/effects/midi";
import { Pickup } from "../src/lib/effects/pickup";
import { knobPart, knobValue } from "../src/lib/studio/dsp";
import { type Amount, LIMITS, rangeOf } from "../src/lib/studio/ownSound";

const AMOUNTS = Object.keys(LIMITS) as Amount[];
const knob = (number: number, value = 64) => ({ type: "cc", channel: 0, number, value }) as const;

test("every knob of someone's own sound can be learned, and is still there after a restart", () => {
  let map = {};
  AMOUNTS.forEach((name, i) => (map = learnMidi(map, `keys-${name}`, knob(i))!));
  map = learnMidi(map, "keys-volume", knob(40))!;
  KEYS_PADS.forEach(({ id }, i) => (map = learnMidi(map, `press-${id}`, { type: "note", channel: 9, number: i, value: 90 })!));
  const again = readMidiMap(JSON.parse(JSON.stringify(map)));
  expect(again).toEqual(map);
  AMOUNTS.forEach((name, i) => expect(midiAction(again, knob(i, 127))).toEqual({ turn: name, part: 1 }));
  expect(midiAction(again, { type: "note", channel: 9, number: 0, value: 0 })).toEqual({ press: "next", on: false, strength: 0 });
  for (const target of Object.keys(again)) expect(targetName(target as MidiTarget)).not.toContain("-");
});

test("the cutoff that someone learned before still works", () => {
  const old = readMidiMap({ "keys-cutoff": { type: "cc", channel: 0, number: 21 } });
  expect(midiAction(old, knob(21, 0))).toEqual({ turn: "cutoff", part: 0 });
});

test("a knob's place and its value belong together", () => {
  for (const name of AMOUNTS) {
    const range = rangeOf(name);
    expect(knobValue(0, range)).toBe(range.min);
    expect(knobValue(1, range)).toBe(range.max);
    for (const part of [0.25, 0.5, 0.8]) {
      const value = knobValue(part, range);
      expect(Math.abs(knobValue(knobPart(value, range), range) - value)).toBeLessThan(range.step * 1.01);
    }
  }
});

test("the pitch wheel rests at 0 and reaches both ends", () => {
  expect(readBend([0xe0, 0, 64])).toBe(0);
  expect(readBend([0xe3, 127, 127])).toBe(1);
  expect(readBend([0xe0, 0, 0])).toBe(-1);
  expect(readBend([0xb0, 1, 64])).toBe(null);
});

test("a hardware knob takes over when it gets to the value, from either side", () => {
  const up = new Pickup<"a">();
  expect([0.1, 0.3, 0.55].map((part) => up.turn("a", part, 0.5))).toEqual([false, false, true]);
  // From then on it's the one that moves it
  expect(up.turn("a", 0.9, 0.55)).toBe(true);
  // Another sound was chosen
  expect(up.turn("a", 0.88, 0.2)).toBe(false);
  expect(up.turn("a", 0.1, 0.2)).toBe(true);
  const down = new Pickup<"a">();
  expect([0.9, 0.6, 0.51].map((part) => down.turn("a", part, 0.5))).toEqual([false, false, true]);
});

test("pads play the drums as hard as they're hit, and survive saving", () => {
  let map = {};
  DRUM_PADS.forEach(({ id }, i) => (map = learnMidi(map, `press-${id}`, { type: "note", channel: 9, number: 36 + i, value: 90 })!));
  const again = readMidiMap(JSON.parse(JSON.stringify(map)));
  expect(Object.keys(again)).toHaveLength(DRUM_PADS.length);
  expect(midiAction(again, { type: "note", channel: 9, number: 36, value: 127 })).toEqual({ press: "drum-kick", on: true, strength: 1 });
  expect(DRUM_PADS.map(({ id }) => targetName(`press-${id}`))).toContain("Cowbell");
  // The same key on another channel still plays the piano
  expect(midiAction(again, { type: "note", channel: 0, number: 36, value: 90 })).toBeNull();
});
