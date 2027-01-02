/** Loops, drums and arpeggios with a tempo of their own, or without a song. Only the sound is a stand-in. */
import { afterAll, beforeAll, expect, test } from "bun:test";
import type { PlayAlong } from "../src/lib/local/playAlong";

let time = 0;
let song = { playing: false, at: 0, rate: 1, bpm: 120 as number | null };
let heard: { at: number; what: string }[] = [];
const fakeWindow = { setInterval: () => 0, clearInterval: () => {}, setTimeout: () => 0 };
const had = Object.getOwnPropertyDescriptor(globalThis, "window");
beforeAll(() => void Object.defineProperty(globalThis, "window", { value: fakeWindow, configurable: true }));
afterAll(() => (had ? Object.defineProperty(globalThis, "window", had) : delete (globalThis as { window?: unknown }).window));

async function make(): Promise<PlayAlong> {
  const { PlayAlong } = await import("../src/lib/local/playAlong");
  time = 100;
  heard = [];
  song = { playing: false, at: 0, rate: 1, bpm: 120 };
  const deck = { audio: { get currentTime() { return song.at; } } } as never;
  const along = new PlayAlong({
    rack: () => null, deck: () => deck,
    bpm: () => song.bpm, rate: () => song.rate, playing: () => song.playing, effects: () => ({ pitch: 0 }) as never,
  });
  const say = (what: string, wait = 0) => heard.push({ at: Math.round((time + wait - 100) * 1000) / 1000, what });
  Object.assign(along, {
    instrument: {
      delay: 0, context: { get currentTime() { return time; } }, setBeat: () => {}, wake: () => {},
      play: () => say("key"), stop: () => {}, pluck: (note: number, _: string, { wait }: { wait: number }) => say(`n${note}`, wait),
      hit: (drum: string, wait: number) => say(drum, wait), block: (which: number, wait: number) => say(which ? "CLICK" : "click", wait),
    },
  });
  return along;
}
function go(along: PlayAlong, seconds: number) {
  const beat = () => (along as unknown as { beat(): void }).beat();
  for (let i = 0; i < Math.round(seconds / 0.025); i++) {
    beat();
    time += 0.025;
    if (song.playing) song.at += 0.025 * song.rate;
  }
}
const times = (what: string, from = 0) => heard.filter((h) => h.what === what && h.at >= from).map((h) => h.at);
const even = (at: number[], gap: number) => at.slice(1).forEach((t, i) => expect(t - at[i]).toBeCloseTo(gap, 2));

test("plays without any song, and loops go on when one starts and ends", async () => {
  const { PlayAlong } = await import("../src/lib/local/playAlong");
  const first = await make();
  const along = new PlayAlong();
  Object.assign(along, { instrument: (first as unknown as { instrument: unknown }).instrument });
  expect(along.key({ root: 0, minor: false })).toMatchObject({ key: { root: 0 }, cents: 0 });
  along.loops.bars = 1;
  along.pressLoop(0);
  for (let i = 0; i < 4; i++) {
    along.startBeat("kick");
    along.endBeat("kick");
    go(along, 0.5);
  }
  go(along, 1);
  along.join((first as unknown as { host: never }).host);
  song.playing = true;
  go(along, 2);
  song.playing = false;
  go(along, 2);
  expect(along.loops.loops[0].state).toBe("playing");
  even(times("kick"), 0.5);
});

test("the drum machine is even, and goes on as a loop without a gap or a double hit", async () => {
  const along = await make();
  along.ownBpm = 120;
  along.machine = { ...along.machine, patterns: along.machine.patterns.map((p) => ({ ...p, hat: p.hat.map(() => 0 as const), open: p.hat.map(() => 0 as const), clap: p.hat.map(() => 0 as const) })) };
  go(along, 0.33);
  along.startMachine();
  expect(along.machineRuns).toBe(true);
  go(along, 3.1);
  expect(times("kick")[0]).toBeCloseTo(0.325, 2);
  expect(along.machineToLoop()).toBe(0);
  expect(along.machineRuns).toBe(false);
  go(along, 4);
  expect(times("kick").length).toBeGreaterThanOrEqual(14);
  even(times("kick"), 0.5);
});

test("the drum machine waits for the bar when something else plays", async () => {
  const along = await make();
  along.ownBpm = 60;
  along.startBeat("hat");
  go(along, 1.5);
  along.startMachine();
  expect(along.machinePlace).toBeNull();
  go(along, 4);
  expect(times("kick")[0]).toBeCloseTo(4, 2);
  expect(along.machinePlace).toMatchObject({ pattern: 0, step: 5 });
});

test("a pad hits a drum once, and a loop keeps how hard", async () => {
  const along = await make();
  along.loops.bars = 1;
  along.pressLoop(0);
  along.tap("cowbell", 0.4);
  go(along, 3.1);
  expect(along.loops.loops[0]).toMatchObject({ state: "playing", events: [{ sound: { drum: "cowbell", strength: 0.4 } }] });
  expect(times("cowbell")).toHaveLength(2);
});

test("kept loops start right away, and undo brings the others back", async () => {
  const along = await make();
  along.ownBpm = 60;
  go(along, 0.4);
  const loop = (drum: "kick" | "snare") => [{ beats: 4, muted: false, events: [0, 1, 2, 3].map((at) => ({ sound: { drum }, at, length: 0 })) }, null, null, null];
  along.loadLoops(loop("kick"));
  go(along, 4);
  expect(times("kick")[0]).toBeCloseTo(0.4, 1);
  even(times("kick"), 1);
  const back = along.loadLoops(loop("snare"));
  expect(along.loops.loops[0].events[0].sound).toEqual({ drum: "snare" });
  go(along, 5);
  expect(times("snare").length).toBeGreaterThanOrEqual(4);
  const count = times("kick").length;
  back();
  go(along, 4);
  expect(times("kick").length).toBeGreaterThanOrEqual(count + 4);
  expect(along.loops.loops.map((l) => l.state)).toEqual(["playing", "empty", "empty", "empty"]);
});

test("drums go on without a song, from the first hit", async () => {
  const along = await make();
  along.ownBpm = 60;
  go(along, 0.33);
  along.startBeat("kick");
  go(along, 4);
  expect(times("kick").length).toBeGreaterThanOrEqual(4);
  even(times("kick"), 1);
});

test("a song doesn't change a tempo of one's own", async () => {
  const along = await make();
  along.ownBpm = 100;
  song.playing = true;
  song.rate = 1.3;
  along.startBeat("kick");
  go(along, 4);
  even(times("kick"), 0.6);
  expect(along.beatsPerMinute).toBeCloseTo(100);
});

test("a loop twice as slow keeps its place, and nothing plays twice", async () => {
  const along = await make();
  along.ownBpm = 120;
  along.loops.bars = 1;
  along.pressLoop(0);
  for (let i = 0; i < 4; i++) {
    along.startBeat("kick");
    along.endBeat("kick");
    go(along, 0.5);
  }
  go(along, 2);
  even(times("kick"), 0.5);
  along.ownBpm = 60;
  const from = time - 100 + 0.3;
  go(along, 5);
  even(times("kick", from), 1);
});

test("the arpeggio sits on the beat of the loops", async () => {
  const along = await make();
  along.ownBpm = 120;
  along.startBeat("kick");
  go(along, 1.1);
  along.setArpeggio({ notes: [60], order: "up", beats: 0.5, voice: "piano", cents: 0, strength: 1 } as never);
  go(along, 2);
  for (const at of times("n60", 1.3)) expect(Math.abs(at / 0.25 - Math.round(at / 0.25))).toBeLessThan(0.05);
});

test("the click counts a bar before a loop records, and isn't in it", async () => {
  const along = await make();
  along.ownBpm = 120;
  along.loops.countIn = along.click = true;
  along.loops.bars = 1;
  go(along, 0.7);
  heard = [];
  const from = time - 100;
  along.pressLoop(0);
  go(along, 2.1);
  expect(along.loops.loops[0].state).toBe("recording");
  expect(heard[0]).toMatchObject({ what: "CLICK" });
  expect(heard[0].at - from).toBeLessThan(0.05);
  even(heard.map((h) => h.at), 0.5);
  go(along, 2.5);
  expect(along.loops.loops[0]).toMatchObject({ state: "playing", beats: 4, events: [] });
});
