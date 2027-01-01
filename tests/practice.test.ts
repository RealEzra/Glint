import { afterAll, beforeAll, expect, test } from "bun:test";

/** Practicing a loop, a MIDI controller that's turned off early, and the needle of a paused record. */
const NAMES = ["window", "document", "localStorage", "AudioContext", "BiquadFilterNode", "GainNode", "AudioBufferSourceNode"] as const;
const before = new Map(NAMES.map((name) => [name, Object.getOwnPropertyDescriptor(globalThis, name)]));
const midiBefore = Object.getOwnPropertyDescriptor(navigator, "requestMIDIAccess");

/** The needle's sound: how loud it's asked to be. */
let loudness: number[] = [];
let suspended = 0;
class FakeNode {
  frequency = { setTargetAtTime: () => {} };
  gain = { setTargetAtTime: (value: number) => void loudness.push(value) };
  connect = (to: unknown) => to;
  start() {}
}
class FakeContext {
  sampleRate = 8000;
  currentTime = 0;
  destination = {};
  createBuffer = (_: number, length: number) => ({ getChannelData: () => new Float32Array(length) });
  resume = async () => {};
  suspend = async () => void suspended++;
}

/** An element that takes anything. */
const page = { classList: { toggle: () => {}, add: () => {}, remove: () => {} }, style: { setProperty: () => {}, removeProperty: () => {}, getPropertyValue: () => "" }, dataset: {}, setAttribute: () => {}, removeAttribute: () => {} };

let stores: {
  app: typeof import("../src/store/appStore").useAppStore;
  extras: typeof import("../src/store/extrasStore").useExtrasStore;
  player: typeof import("../src/store/playerStore").usePlayerStore;
  prefs: typeof import("../src/lib/effects/prefs").useEffectPrefs;
};
let watchLoop: typeof import("../src/components/effects/EffectsHost").watchLoop;
let midi: typeof import("../src/lib/effects/midiController").useMidiStore;
let scratch: typeof import("../src/lib/local/scratch").scratch;

beforeAll(async () => {
  const fakes: Record<(typeof NAMES)[number], unknown> = {
    window: Object.assign(new EventTarget(), { matchMedia: () => ({ matches: false, addEventListener: () => {}, removeEventListener: () => {} }), setTimeout, clearTimeout, setInterval, clearInterval, location: { search: "", hash: "", pathname: "/", hostname: "localhost" } }),
    document: Object.assign(new EventTarget(), { hidden: false, documentElement: page, body: page, querySelector: () => null }),
    localStorage: { getItem: () => null, setItem: () => {}, removeItem: () => {} },
    AudioContext: FakeContext,
    BiquadFilterNode: FakeNode,
    GainNode: FakeNode,
    AudioBufferSourceNode: FakeNode,
  };
  for (const name of NAMES) Object.defineProperty(globalThis, name, { value: fakes[name], configurable: true, writable: true });
  stores = {
    app: (await import("../src/store/appStore")).useAppStore,
    extras: (await import("../src/store/extrasStore")).useExtrasStore,
    player: (await import("../src/store/playerStore")).usePlayerStore,
    prefs: (await import("../src/lib/effects/prefs")).useEffectPrefs,
  };
  ({ watchLoop } = await import("../src/components/effects/EffectsHost"));
  midi = (await import("../src/lib/effects/midiController")).useMidiStore;
  ({ scratch } = await import("../src/lib/local/scratch"));
});
afterAll(() => {
  for (const [name, old] of before) {
    if (old) Object.defineProperty(globalThis, name, old);
    else delete (globalThis as Record<string, unknown>)[name];
  }
  if (midiBefore) Object.defineProperty(navigator, "requestMIDIAccess", midiBefore);
  else delete (navigator as unknown as Record<string, unknown>).requestMIDIAccess;
});

test("practice only speeds up after a loop was really played", () => {
  const { app, extras, player, prefs } = stores;
  const { track } = player.getState();
  const speed = () => app.getState().playbackSpeed;
  const at = (progressMs: number) => player.setState({ progressMs });
  player.setState({ track: { id: "x", title: "X", artist: "A", album: "", durationMs: 200_000 } as never, isPlaying: false });
  const stop = watchLoop();
  const { setLoopA, setLoopB, clearLoop } = extras.getState();
  at(30_000);
  setLoopA("x", 25_000);
  setLoopB("x", 30_000);
  at(25_000);
  app.setState({ playbackSpeed: 0.7 });
  prefs.setState({ climbing: true });
  at(29_900);
  at(25_010);
  expect(speed()).toBe(0.75);

  // "Last 5 seconds" somewhere else: the jump to its start isn't a round
  at(60_000);
  clearLoop();
  setLoopA("x", 55_000);
  setLoopB("x", 60_000);
  at(55_000);
  expect(speed()).toBe(0.75);
  at(59_900);
  at(55_010);
  expect(speed()).toBe(0.8);

  stop();
  clearLoop();
  prefs.setState({ climbing: false });
  app.setState({ playbackSpeed: 1 });
  player.setState({ track });
});

test("a MIDI controller that's turned off before the answer comes stays off", async () => {
  let answer = (_: unknown) => {};
  let refuse = () => {};
  Object.defineProperty(navigator, "requestMIDIAccess", { configurable: true, value: () => new Promise((yes, no) => ((answer = yes), (refuse = () => no(new Error("no"))))) });
  const input = { state: "connected", name: "Pads", onmidimessage: null as unknown };
  const access = { inputs: new Map([["1", input]]), onstatechange: null as unknown };

  const first = midi.getState().connect();
  midi.getState().disconnect();
  answer(access);
  await first;
  expect([midi.getState().status, input.onmidimessage, access.onstatechange]).toEqual(["off", null, null]);

  const second = midi.getState().connect();
  midi.getState().disconnect();
  refuse();
  await second;
  expect(midi.getState().status).toBe("off");

  const third = midi.getState().connect();
  answer(access);
  await third;
  expect([midi.getState().status, midi.getState().names]).toEqual(["on", ["Pads"]]);
  midi.getState().disconnect();
});

test("the needle goes quiet when the song is paused with a hand on the record", () => {
  loudness = [];
  scratch(2, 0);
  expect(loudness).toEqual([]);
  scratch(2, 0.8);
  expect(loudness.at(-1)).toBeGreaterThan(0.05);
  scratch(2, 0);
  expect(loudness.at(-1)).toBe(0);
  scratch(null, 0);
});
