import { expect, test } from "bun:test";
import { BeatClock, loopBeats, type LoopEvent, LoopStation } from "../src/lib/studio/loopStation";

const kick = { drum: "kick" } as const;
const note = (n: number) => ({ note: n, voice: "piano", cents: 0, strength: 0.8 }) as const;
/** Runs the station in small steps and says when it played. */
const listen = (station: LoopStation, from: number, to: number) => {
  const heard: [number, LoopEvent][] = [];
  for (let now = from; now < to; now += 0.05) station.run(now, now + 0.24, (event, wait) => heard.push([Math.round((now + wait) * 100) / 100, event]));
  return heard.filter(([at]) => at < to);
};

test("a loop starts with the first note and ends on a bar line", () => {
  const s = new LoopStation();
  s.press(0, 7.3);
  expect(s.loops[0].state).toBe("ready");
  s.played(kick, 9.04);
  s.played(kick, 11.02);
  expect(s.loops[0]).toMatchObject({ state: "recording", start: 9 });
  // A little late
  s.press(0, 13.6);
  expect(s.loops[0]).toMatchObject({ state: "playing", beats: 4 });
  expect(listen(s, 13.6, 21.5).map(([at]) => at)).toEqual([15, 17, 19, 21]);
});

test("whole bars, at least one and at most eight", () => {
  expect([0.5, 4, 5, 5.5, 8.1, 100].map(loopBeats)).toEqual([4, 4, 4, 8, 8, 32]);
});

test("notes keep their length, and are played as they were without tidying up", () => {
  const s = new LoopStation();
  s.tidy = false;
  s.press(1, 0);
  s.played(note(60), 0.1);
  s.ended(60, 1.6);
  s.played(note(64), 2.3);
  s.press(1, 4);
  const heard = listen(s, 4, 8);
  expect(heard.map(([at, e]) => [at, e.length])).toEqual([[4.1, 1.5], [6.3, expect.closeTo(1.7)]]);
});

test("each event is played once per round, also right at the seam", () => {
  const s = new LoopStation();
  s.press(0, 0);
  for (const at of [0, 1, 2, 3, 3.99]) s.played(kick, at);
  s.press(0, 4);
  // 3.99 belongs to the next round when it's tidy
  const times = listen(s, 4, 20).map(([at]) => at);
  for (const beat of [8, 9, 10, 11, 12, 13, 16]) expect(times.filter((t) => t === beat).length).toBe(beat % 4 === 0 ? 2 : 1);
});

test("what loops play isn't recorded, one records at a time, and clearing can be taken back", () => {
  const s = new LoopStation();
  s.press(0, 0);
  s.played(kick, 0);
  s.press(1, 4);
  expect(s.loops.map((l) => l.state)).toEqual(["playing", "ready", "empty", "empty"]);
  const back = s.clear(0);
  expect(s.loops[0].state).toBe("empty");
  back();
  expect(s.loops[0]).toMatchObject({ state: "playing", beats: 4 });
  s.press(1, 5);
  expect(s.loops[1].state).toBe("empty");
  s.rest();
  expect(s.loops[0]).toMatchObject({ state: "muted", beats: 4 });
  expect(listen(s, 6, 20)).toEqual([]);
});

test("a forgotten recording ends by itself", () => {
  const s = new LoopStation();
  s.press(2, 0);
  s.played(kick, 0);
  listen(s, 0, 32.2);
  expect(s.loops[2]).toMatchObject({ state: "playing", beats: 32 });
});

test("a loop with a set length ends on it, and its first note comes back right away", () => {
  const s = new LoopStation();
  s.bars = 2;
  s.press(0, 0.9);
  for (const at of [1, 2, 8]) s.played(kick, at);
  const heard = listen(s, 1, 20).map(([at]) => at);
  expect(s.loops[0]).toMatchObject({ state: "playing", beats: 8, start: 1 });
  expect(heard).toEqual([9, 10, 16, 17, 18]);
});

test("counts a bar, and then records by itself", () => {
  const s = new LoopStation();
  s.countIn = true;
  s.bars = 1;
  s.press(0, 4);
  expect(s.loops[0]).toMatchObject({ state: "counting", start: 8 });
  // Warming up isn't part of it, but a first note that's a little early is
  s.played(kick, 6);
  listen(s, 4, 7.7);
  s.played(kick, 7.8);
  listen(s, 7.7, 10);
  s.played(kick, 10.02);
  expect(listen(s, 10, 17).map(([at]) => at)).toEqual([12, 14, 16]);
  // With nothing played it's silent, but it still ends
  s.press(1, 17);
  expect(s.loops[1].start).toBe(20);
  s.press(1, 18);
  expect(s.loops[1].state).toBe("empty");
});

test("an unmuted loop goes on at once", () => {
  const s = new LoopStation();
  s.bars = 1;
  s.press(0, 0);
  for (const at of [0, 1, 2, 3]) s.played(kick, at);
  listen(s, 0, 6);
  s.press(0, 6);
  listen(s, 6, 8.5);
  s.press(0, 8.5);
  expect(listen(s, 8.5, 11.5).map(([at]) => at)).toEqual([9, 10, 11]);
});

test("the clock follows the song's beat, and never goes back", () => {
  const clock = new BeatClock();
  const song = {};
  let last = 0;
  // 120 beats a minute, and the first beat is at 0.1 seconds
  for (let t = 0; t < 10; t += 0.025) {
    const now = clock.tick(song, t, 0.5, 0.1);
    last = now;
  }
  expect(Math.abs(last - Math.round(last) - ((9.975 - 0.1) / 0.5 - Math.round((9.975 - 0.1) / 0.5)))).toBeLessThan(0.02);
  // Somewhere else in the song, and then paused: the instrument's own time goes on
  const before = clock.beats;
  clock.tick(song, 100.1, 0.5, 0.1);
  expect(clock.beats - before).toBeLessThan(1);
  const context = {};
  clock.tick(context, 50, 0.5, null);
  const paused = clock.beats;
  for (let t = 50.025; t < 51.0001; t += 0.025) clock.tick(context, t, 0.5, null);
  expect(clock.beats - paused).toBeCloseTo(2, 1);
});
