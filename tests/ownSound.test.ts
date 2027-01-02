import { expect, test } from "bun:test";
import { learnMidi, midiAction } from "../src/lib/effects/midi";
import { cutoffAt, cutoffPart, envelopePath, filterGain, filterPath, isSameSound, keepSound, LIMITS, MOST_KEPT, type OwnSound, readKept, readSound, SOUNDS, USUAL_SOUND } from "../src/lib/studio/ownSound";

test("every sound to start from can be saved and read again", () => {
  for (const { sound } of SOUNDS) expect(readSound(JSON.parse(JSON.stringify(sound)))).toEqual(sound);
  expect(new Set(SOUNDS.map((s) => s.name)).size).toBe(SOUNDS.length);
});

test("a damaged sound gets the usual values where it makes no sense", () => {
  for (const bad of [null, undefined, 7, "x", [], {}, { wave: "noise", cutoff: 1e9, attack: -1, sustain: "1", octave: 4, echoBeats: 0, reverb: NaN }]) expect(readSound(bad)).toEqual(USUAL_SOUND);
  expect(readSound({ wave: "sine", cutoff: 300, extra: 1 })).toEqual({ ...USUAL_SOUND, wave: "sine", cutoff: 300 });
});

test("sounds are kept under their names", () => {
  const sine: OwnSound = { ...USUAL_SOUND, wave: "sine" };
  const one = keepSound([], "  My \n sound ", sine)!;
  expect(one).toEqual([{ name: "My sound", sound: sine }]);
  // The same name replaces it, and nothing else is no name
  expect(keepSound(one, "My sound", USUAL_SOUND)).toEqual([{ name: "My sound", sound: USUAL_SOUND }]);
  expect(keepSound(one, " ", sine)).toBeNull();
  const full = Array.from({ length: MOST_KEPT }, (_, i) => ({ name: `${i}`, sound: sine }));
  expect(keepSound(full, "new", sine)).toBeNull();
  expect(keepSound(full, "3", sine)).toHaveLength(MOST_KEPT);
  expect(readKept([...full, { name: "too many" }, null, { name: "3" }])).toEqual(full);
  expect(readKept("x")).toEqual([]);
});

test("each octave of the cutoff is as wide as the others", () => {
  expect([cutoffAt(-1), cutoffAt(0), cutoffAt(1), cutoffAt(3)]).toEqual([60, 60, 18000, 18000]);
  expect(cutoffPart(400) - cutoffPart(200)).toBeCloseTo(cutoffPart(8000) - cutoffPart(4000));
  expect(cutoffAt(cutoffPart(2200))).toBe(2200);
});

test("filters keep their side, and resonance lifts the cutoff", () => {
  const at = (filter: OwnSound["filter"], hertz: number, resonance = 0) => filterGain({ filter, cutoff: 1000, resonance }, hertz);
  expect(at("lowpass", 50)).toBeCloseTo(0, 1);
  expect(at("lowpass", 16000)).toBeLessThan(-40);
  expect(at("highpass", 16000)).toBeCloseTo(0, 1);
  expect(at("highpass", 50)).toBeLessThan(-40);
  expect(at("bandpass", 1000, 5)).toBeCloseTo(0, 5);
  expect(at("bandpass", 100, 5)).toBeLessThan(-20);
  expect(at("lowpass", 1000, 12)).toBeCloseTo(12);
});

test("curves stay in their pictures at every end", () => {
  const ends = (i: 0 | 1) => Object.fromEntries(Object.entries(LIMITS).map(([name, limits]) => [name, limits[i]]));
  for (const sound of [{ ...USUAL_SOUND, ...ends(0) }, { ...USUAL_SOUND, ...ends(1) }, ...SOUNDS.map((s) => s.sound)]) {
    for (const path of [filterPath(sound), envelopePath(sound)]) {
      const numbers = path.match(/-?[\d.]+/g)!.map(Number);
      expect(numbers.every((n) => n >= 0 && n <= 101)).toBe(true);
    }
  }
  expect(isSameSound(USUAL_SOUND, { ...USUAL_SOUND })).toBe(true);
  expect(isSameSound(USUAL_SOUND, { ...USUAL_SOUND, drive: 0.1 })).toBe(false);
});

test("a knob on a controller turns the cutoff, and a key can't", () => {
  const knob = { type: "cc", channel: 0, number: 21, value: 127 } as const;
  const map = learnMidi({}, "keys-cutoff", knob)!;
  expect(midiAction(map, knob)).toEqual({ turn: "cutoff", part: 1 });
  expect(learnMidi({}, "keys-cutoff", { ...knob, type: "note" })).toBeNull();
});
