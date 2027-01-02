import { expect, test } from "bun:test";
import { climbSpeed, cutKey, filterText, holdKey, lastSeconds, loopedBack, msUntilLoop, snapFilter, stepFilter } from "../src/lib/effects/controls";
import { filterQ, ringLevel } from "../src/lib/local/effects";
import { pressCut, releaseCut } from "../src/lib/effects/cuts";
import { useEffectsStore } from "../src/store/effectsStore";
import { learnMidi, type MidiMap, midiAction, midiLabel, readMidi, readMidiMap } from "../src/lib/effects/midi";

test("the filter is easy to turn off", () => {
  expect([0.05, -0.05, 0.3, -2, 2].map(snapFilter)).toEqual([0, 0, 0.3, -1, 1]);
  // Keys stop in the middle and can leave it again on both sides
  expect(stepFilter(0.05, -0.2)).toBe(0);
  expect(stepFilter(-0.1, 0.05)).toBe(0);
  expect(stepFilter(0, 0.05)).toBeGreaterThan(0.05);
  expect(stepFilter(0, -0.05)).toBeLessThan(-0.05);
  expect(stepFilter(0.98, 0.05)).toBe(1);
  expect(filterText(0)).toBe("Off");
  expect(filterText(-1)).toBe("Below 80 Hz");
  expect(filterText(1)).toBe("Above 8.0 kHz");
});

test("the filter's edge never gets much louder than the song", () => {
  // The lower part of the knob, with its usual 20%, sounds the way it always did
  for (const resonance of [0, 0.1, 0.2, 0.33]) {
    expect(filterQ(resonance)).toBeCloseTo(resonance * 18, 6);
    expect(ringLevel(-3, filterQ(resonance))).toBeCloseTo(0, 6);
  }
  let before = -1;
  for (let resonance = 0; resonance <= 1; resonance += 0.05) {
    const q = filterQ(resonance);
    // It still does something all the way up
    expect(q).toBeGreaterThan(before);
    expect(q + ringLevel(q, -3)).toBeLessThanOrEqual(6.001);
    // Two filters can ring at the same place
    expect(q + 4 + ringLevel(4, q)).toBeLessThanOrEqual(6.001);
    before = q;
  }
  expect(filterQ(5)).toBe(filterQ(1));
});

test("number keys hold effects, wherever a keyboard has its numbers", () => {
  const key = (code: string, typed: string, shiftKey = false) => holdKey({ code, key: typed, shiftKey });
  expect(key("Digit1", "1")).toBe("underwater");
  expect(key("Digit5", "(")).toBe("tape-stop");
  expect(key("Numpad3", "3")).toBe("echo-out");
  expect(key("Numpad3", "PageDown")).toBeNull();
  expect(key("Digit1", "!", true)).toBeNull();
  expect(key("Digit6", "6")).toBe("build-up");
  expect(key("Digit7", "7")).toBe("rewind");
  expect(key("Digit8", "8")).toBeNull();
  expect(key("KeyA", "a")).toBeNull();
});

test("loops know when to go back", () => {
  expect(lastSeconds(10, 25_000)).toEqual({ from: 15_000, to: 25_000 });
  expect(lastSeconds(10, 4000)).toEqual({ from: 0, to: 4000 });
  expect(lastSeconds(10, 300)).toBeNull();
  const at = { progressMs: 9000, progressUpdatedAt: 100, speed: 0.5 };
  expect(msUntilLoop(at, 10_000, 300)).toBe(1800);
  expect(msUntilLoop(at, 10_000, 9000)).toBe(0);
  expect(msUntilLoop(at, 9000, 300)).toBeNull();
  expect(loopedBack(9990, 5010, 5000, 10_000)).toBe(true);
  expect(loopedBack(5000, 5250, 5000, 5600)).toBe(false);
  expect(loopedBack(7000, 5000, 5000, 10_000)).toBe(false);
});

test("practice gets faster until normal speed", () => {
  expect([0.7, 0.98, 1, 1.5].map(climbSpeed)).toEqual([0.75, 1, 1, 1.5]);
});

test("reads knobs, keys and pads from a controller", () => {
  expect(readMidi([0xb2, 21, 127])).toEqual({ type: "cc", channel: 2, number: 21, value: 127 });
  expect(readMidi([0x90, 60, 100])).toEqual({ type: "note", channel: 0, number: 60, value: 100 });
  expect(readMidi([0x80, 60, 64])?.value).toBe(0);
  expect([[0xf8], [0xe0, 0, 64], [0xb0, 123, 0], []].map(readMidi)).toEqual([null, null, null, null]);
  expect(midiLabel({ type: "note", channel: 0, number: 60 })).toBe("Note\u00a0C4");
  expect(midiLabel({ type: "cc", channel: 9, number: 7 })).toBe("Knob\u00a07 (Ch\u00a010)");
});

test("learns controls and does what they're for", () => {
  const knob = { type: "cc", channel: 0, number: 21, value: 64 } as const;
  const pad = { type: "note", channel: 9, number: 36, value: 90 } as const;
  let map: MidiMap = learnMidi({}, "filter", knob)!;
  expect(learnMidi(map, "filter", pad)).toBeNull();
  expect(learnMidi(map, "stutter", { ...pad, value: 0 })).toBeNull();
  map = learnMidi(map, "stutter", pad)!;
  expect([0, 62, 64, 127].map((value) => midiAction(map, { ...knob, value }))).toEqual([-1, 0, 0, 1].map((value) => ({ knob: "filter", value })));
  expect(midiAction(map, pad)).toEqual({ hold: "stutter", on: true });
  expect(midiAction(map, { ...pad, value: 0 })).toEqual({ hold: "stutter", on: false });
  expect(midiAction(map, { ...pad, channel: 1 })).toBeNull();
  // The same knob moves to its new job
  expect(learnMidi(map, "reverb", knob)).toEqual({ stutter: map.stutter, reverb: map.filter });
  expect(midiAction({ "echo-out": map.filter }, { ...knob, value: 20 })).toEqual({ hold: "echo-out", on: false });
});

test("a damaged MIDI map keeps only what works", () => {
  expect(readMidiMap("x")).toEqual({});
  const good = { type: "cc", channel: 0, number: 5 };
  expect(readMidiMap({ filter: good, echo: { type: "note", channel: 0, number: 5 }, reverb: { ...good, number: 200 }, stutter: null, other: good })).toEqual({ filter: good } as MidiMap);
});

test("a part of the song goes out with a tap, or for as long as its key is down", () => {
  const key = (code: string, shiftKey = false) => cutKey({ code, key: "", shiftKey });
  expect([key("Digit8"), key("Digit9"), key("Digit0"), key("Digit1"), key("Digit8", true), key("Numpad8")]).toEqual(["cutBass", "cutVoice", "cutTreble", null, null, null]);
  const real = performance.now;
  let now = 1000;
  performance.now = () => now;
  const out = () => useEffectsStore.getState().effects.cutBass;
  const hold = (ms: number) => {
    pressCut("cutBass");
    const during = out();
    now += ms;
    releaseCut("cutBass");
    return [during, out()];
  };
  try {
    expect(hold(900)).toEqual([true, false]);
    expect(hold(100)).toEqual([true, true]);
    // It's out, so holding brings it back for a moment
    expect(hold(900)).toEqual([false, true]);
    expect(hold(100)).toEqual([false, false]);
  } finally {
    performance.now = real;
  }
});
