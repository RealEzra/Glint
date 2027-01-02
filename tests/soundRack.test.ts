import { afterAll, beforeAll, expect, test } from "bun:test";
import { NO_EFFECTS } from "../src/lib/local/effects";
import type { karaokeShelf, SoundRack } from "../src/lib/local/soundRack";

/** Bun has no Web Audio, so these only write down what they're told. */
class FakeParam {
  events: { at: number; value: number; kind: "set" | "ease" }[] = [];
  value = 0;
  setValueAtTime(value: number, at: number) {
    this.events.push({ kind: "set", value, at });
  }
  setTargetAtTime(value: number, at: number) {
    this.events.push({ kind: "ease", value, at });
  }
  cancelScheduledValues(from: number) {
    this.events = this.events.filter(({ at }) => at < from);
  }
}
let made: FakeNode[] = [];
class FakeNode {
  to: (FakeNode | FakeParam)[] = [];
  gain = new FakeParam();
  frequency = new FakeParam();
  Q = new FakeParam();
  pan = new FakeParam();
  delayTime = new FakeParam();
  threshold = new FakeParam();
  ratio = new FakeParam();
  knee = new FakeParam();
  attack = new FakeParam();
  release = new FakeParam();
  buffer: { data: Float32Array } | null = null;
  loop = false;
  stopsAt: number | null = null;
  onended: (() => void) | null = null;
  constructor(_context?: unknown, options: Record<string, unknown> = {}) {
    made.push(this);
    for (const [key, value] of Object.entries(options)) {
      const param = (this as unknown as Record<string, unknown>)[key];
      if (param instanceof FakeParam) param.value = value as number;
    }
  }
  addEventListener(_event: string, then: () => void) {
    this.onended = then;
  }
  connect(node: FakeNode | FakeParam) {
    this.to.push(node);
    return node;
  }
  disconnect(node?: FakeNode) {
    this.to = node ? this.to.filter((n) => n !== node) : [];
  }
  start() {}
  stop(at: number) {
    this.stopsAt = at;
  }
}
const KINDS = ["GainNode", "DelayNode", "BiquadFilterNode", "WaveShaperNode", "StereoPannerNode", "OscillatorNode", "ConvolverNode", "DynamicsCompressorNode", "SourceNode", "AudioBufferSourceNode"] as const;
const kinds = Object.fromEntries(KINDS.map((name) => [name, class extends FakeNode {}])) as Record<(typeof KINDS)[number], typeof FakeNode>;
const count = (name: (typeof KINDS)[number]) => made.filter((n) => n instanceof kinds[name]).length;

class FakeContext {
  currentTime = 0;
  sampleRate = 48_000;
  state = "running";
  outputLatency = 0.05;
  destination = new FakeNode();
  createGain = () => new kinds.GainNode();
  createDelay = () => new kinds.DelayNode();
  createBufferSource = () => new kinds.SourceNode();
  createBuffer = (_channels: number, length: number) => {
    const data = new Float32Array(length);
    return { data, getChannelData: () => data };
  };
}

const real = new Map<string, unknown>();
let Rack: typeof SoundRack;
let shelf: typeof karaokeShelf;
beforeAll(async () => {
  for (const name of KINDS) {
    real.set(name, (globalThis as Record<string, unknown>)[name]);
    (globalThis as Record<string, unknown>)[name] = kinds[name];
  }
  ({ SoundRack: Rack, karaokeShelf: shelf } = await import("../src/lib/local/soundRack"));
});
afterAll(() => {
  for (const [name, old] of real) (globalThis as Record<string, unknown>)[name] = old;
});

function makeRack() {
  made = [];
  const context = new FakeContext();
  return { context, rack: new Rack(context as unknown as AudioContext) };
}

test("effects cost nothing until they're used", () => {
  const { rack } = makeRack();
  const heavy = () => [count("ConvolverNode"), count("WaveShaperNode"), count("OscillatorNode"), count("SourceNode")];
  rack.setEffects(NO_EFFECTS);
  rack.hold("stutter");
  rack.hold(null);
  expect(heavy()).toEqual([0, 0, 0, 0]);
  rack.setEffects({ ...NO_EFFECTS, reverb: 0.5, warmth: 0.5, orbit: 1 });
  rack.setEffects({ ...NO_EFFECTS, reverb: 0.6, warmth: 0.2, orbit: 1 });
  expect(heavy()).toEqual([1, 1, 1, 0]);

  // Only exact silence lets the reverb rest
  const room = made.find((n) => n instanceof kinds.ConvolverNode)!;
  const intoRoom = made.find((n) => n.to.includes(room))!;
  rack.setEffects(NO_EFFECTS);
  expect(intoRoom.gain.events.at(-1)).toMatchObject({ kind: "set", value: 0 });
});

test("a loop goes back four beats, or fewer when the song is slow or only just started", () => {
  const { rack, context } = makeRack();
  const delay = made.find((n) => n instanceof kinds.DelayNode && n.delayTime.value === 0.25)!;
  const length = (beatMs: number, at: number) => {
    context.currentTime = at;
    rack.setBeat(beatMs);
    rack.hold("loop");
    const { value, kind } = delay.delayTime.events.at(-1)!;
    // A new tempo doesn't change the piece that goes around
    rack.setBeat(beatMs / 2);
    expect(delay.delayTime.events.at(-1)).toMatchObject({ value, kind });
    rack.hold(null);
    return value;
  };
  expect(length(400, 0.3)).toBe(0.2);
  expect(length(400, 1)).toBe(0.8);
  expect(length(400, 10)).toBe(1.6);
  expect(length(700, 20)).toBe(1.4);
  expect(length(1200, 30)).toBe(1.2);
});

test("the sound is only limited while something adds to it", () => {
  const { rack, context } = makeRack();
  const limited = () => made.filter((n) => n instanceof kinds.DynamicsCompressorNode).length === 2;
  /** How much of the sound goes through the limiter in the end. */
  const part = () => {
    const limiter = made.filter((n) => n instanceof kinds.DynamicsCompressorNode)[1];
    return ((limiter.to[0] as FakeNode).to[0] as FakeNode).gain.events.at(-1)!.value;
  };
  rack.setEffects({ ...NO_EFFECTS, filter: -0.5, pitch: 2 });
  expect(limited()).toBe(false);
  rack.setEffects({ ...NO_EFFECTS, echo: 0.8 });
  expect([limited(), part()]).toEqual([true, 1]);
  context.currentTime = 5;
  rack.setEffects(NO_EFFECTS);
  expect(part()).toBe(0);
  rack.setLouder("decks", true);
  expect(part()).toBe(1);
  rack.hold("echo-out");
  rack.setLouder("decks", false);
  expect(part()).toBe(1);
  rack.hold(null);
  expect(part()).toBe(0);
});

test("a piece that goes around follows the volume until it ends", () => {
  const { rack, context } = makeRack();
  const piece = { duration: 2 } as AudioBuffer;
  const pad = rack.playPad(piece, { volume: 0.8, rate: 1, loops: true, wait: 0.5 });
  const source = made.find((n) => n instanceof kinds.AudioBufferSourceNode)!;
  const level = () => (source.to[0] as FakeNode).gain.events.at(-1)!;
  pad.setVolume(0.6);
  expect(level()).toMatchObject({ kind: "set", value: 0.6, at: 0.5 });
  context.currentTime = 3;
  pad.setVolume(0.1);
  expect(level().value).toBe(0.1);
  pad.stop();
  pad.setVolume(0.9);
  expect(level().value).toBe(0);
});

test("pieces of a slower song get their pitch back", () => {
  const { rack } = makeRack();
  rack.setPadPitch(0);
  expect(count("SourceNode")).toBe(0);
  rack.setPadPitch(-12 * Math.log2(0.7));
  rack.setPadPitch(-12 * Math.log2(0.75));
  // One pitch shifter, which has three loops for each of its two delays
  expect(count("SourceNode")).toBe(6);
});

test("a new pitch waits until nobody hears the delay that jumps", () => {
  const { rack, context } = makeRack();
  rack.setEffects({ ...NO_EFFECTS, pitch: 1 });
  const loops = made.filter((n) => n instanceof kinds.SourceNode);
  const startsAt = 0.2;
  /** What a loop is at a moment. */
  const loopAt = (loop: FakeNode, at: number) => {
    const { data } = loop.buffer!;
    return data[Math.round((at - startsAt) * 48_000) % data.length];
  };
  const jumps = new Set<string>();
  for (let i = 0; i < 100; i++) {
    context.currentTime = 1 + i * 0.013;
    rack.setEffects({ ...NO_EFFECTS, pitch: (i % 12) + 1 });
    for (const delay of made.filter((n) => n instanceof kinds.DelayNode)) {
      const depths = made.filter((n) => n.to.includes(delay.delayTime));
      const window = delay.to.find((n) => loops.some((loop) => loop.to.includes((n as FakeNode).gain))) as FakeNode | undefined;
      if (!window || !depths.length) continue;
      const loop = loops.find((l) => l.to.includes(window.gain))!;
      for (const { at } of depths.flatMap((d) => d.gain.events)) {
        jumps.add(at.toFixed(3));
        for (const near of [-0.02, 0, 0.02]) expect(loopAt(loop, at + near)).toBe(0);
        // Moving the slider all the time doesn't put it off
        expect(at).toBeLessThan(context.currentTime + 0.27);
      }
    }
  }
  expect(jumps.size).toBeGreaterThan(10);
  // Still the same two delays
  expect(count("SourceNode")).toBe(6);
});

test("lyrics hear how late the sound is, also with another pitch", () => {
  const { rack, context } = makeRack();
  expect(rack.delay).toBeCloseTo(0.05, 6);
  rack.setEffects({ ...NO_EFFECTS, pitch: 12 });
  expect(rack.delay).toBeCloseTo(0.05 + 0.075, 6);
  rack.setEffects({ ...NO_EFFECTS, pitch: -12 });
  expect(rack.delay).toBeCloseTo(0.05 + 0.0375, 6);
  context.currentTime = 5;
  rack.setEffects(NO_EFFECTS);
  expect(rack.delay).toBeCloseTo(0.05, 6);

  // Everything is let go of once it has faded out
  const loops = made.filter((n) => n instanceof kinds.SourceNode);
  expect(loops.every((loop) => loop.stopsAt! > 5.2 && loop.stopsAt! < 6)).toBe(true);
  const delays = made.filter((n) => made.some((moves) => moves.to.includes(n.delayTime)));
  const input = made.find((n) => delays.some((d) => n.to.includes(d)))!;
  expect(made.some((n) => n.to.includes(input))).toBe(true);
  for (const loop of loops) loop.onended?.();
  expect(made.some((n) => n.to.includes(input))).toBe(false);
  rack.setEffects({ ...NO_EFFECTS, pitch: 2 });
  expect(count("SourceNode")).toBe(12);
});

test("an effect that was just connected isn't heard right away", () => {
  const { rack } = makeRack();
  rack.setEffects({ ...NO_EFFECTS, warmth: 0.5 });
  // The player tells the beat right after
  rack.setBeat(400);
  const shaper = made.find((n) => n instanceof kinds.WaveShaperNode)!;
  const { events } = (shaper.to[0] as FakeNode).gain;
  expect(events.map(({ value }) => value)).toEqual([0.5, 0.5]);
  expect(events[0].at).toBeCloseTo(0.1, 6);
});

test("karaoke turns the middle down as much as asked, and all the way", () => {
  expect(shelf(0.5).gain).toBeCloseTo(-6.02, 1);
  expect(shelf(0.3).gain).toBeCloseTo(-3.1, 1);
  expect(shelf(1).gain).toBe(-40);
  // A deeper shelf is wider, so it starts higher
  expect(shelf(1).frequency).toBeGreaterThan(shelf(0.5).frequency);
});

test("walking around takes the song's place, and gives it back", () => {
  const { rack } = makeRack();
  const before = count("ConvolverNode");
  const { past, sound } = (rack as unknown as { walk: { past: FakeNode; sound: unknown } }).walk;
  expect(sound).toBeNull();
  const last = (param: FakeParam) => param.events[param.events.length - 1].value;
  const walk = { x: 80, y: 50, speakerX: 23, speakerY: 7 };
  rack.setEffects({ ...NO_EFFECTS, walk });
  expect(count("ConvolverNode")).toBe(before + 2);
  expect(last(past.gain)).toBe(0);
  const { out, filters } = (rack as unknown as { walk: { sound: { out: FakeNode; filters: FakeNode[] } } }).walk.sound;
  expect(last(out.gain)).toBe(1);
  expect(last(filters[0].frequency)).toBeLessThan(421);
  rack.setEffects({ ...NO_EFFECTS, walk: { ...walk, x: 23, y: 8 } });
  expect(count("ConvolverNode")).toBe(before + 2);
  expect(last(filters[1].frequency)).toBe(20_000);
  rack.setEffects(NO_EFFECTS);
  expect(last(past.gain)).toBe(1);
  expect(last(out.gain)).toBe(0);
  // Otherwise it would hold up the tests until the hall is quiet
  clearTimeout((rack as unknown as { walk: { sound: { restTimer: Timer } } }).walk.sound.restTimer);
});
