import { expect, test } from "bun:test";
import { type MeteredPlay, PlayMeter, type PlayState } from "../src/lib/history/playMeter";
import { localDayKey, playedMs } from "../src/lib/history/types";

/** Looks at the player once a second, like the app does. */
function listen() {
  const plays = new Map<number, MeteredPlay>();
  const meter = new PlayMeter((p) => plays.set(p.startedAt, p));
  let now = 1_000_000;
  const state: PlayState = { trackId: "a", isPlaying: true, positionMs: 0, durationMs: 180_000 };
  const look = (patch: Partial<PlayState> = {}) => meter.look(Object.assign(state, patch), now);
  look();
  return {
    look,
    wait: (ms: number) => (now += ms),
    run(seconds: number) {
      for (let i = 0; i < seconds; i++) {
        now += 1000;
        look({ positionMs: Math.min(state.durationMs, state.positionMs + (state.isPlaying ? 1000 : 0)) });
      }
    },
    heard: () => [...plays.values()].map((p) => [p.trackId, Math.round(p.listenedMs / 1000)]),
  };
}

test("counts the time that was heard, not the song's length", () => {
  const p = listen();
  p.run(19);
  expect(p.heard()).toEqual([]);
  p.run(31);
  p.look({ trackId: "b", positionMs: 0 });
  p.run(5);
  expect(p.heard()).toEqual([["a", 50]]);
});

test("pauses, seeks and short gaps stay one play", () => {
  const p = listen();
  p.run(30);
  p.look({ isPlaying: false });
  p.run(600);
  p.look({ isPlaying: true, positionMs: 5_000 });
  p.run(10);
  p.look({ trackId: null, isPlaying: false });
  p.run(3);
  p.look({ trackId: "a", isPlaying: true });
  p.run(10);
  p.look({ isPlaying: false });
  expect(p.heard()).toEqual([["a", 50]]);
});

test("a song on repeat counts each time", () => {
  const p = listen();
  p.run(179);
  p.wait(1000);
  p.look({ positionMs: 300 });
  p.run(40);
  p.look({ isPlaying: false });
  expect(p.heard()).toEqual([["a", 180], ["a", 40]]);
});

test("time asleep isn't listening, and coming back later is a new play", () => {
  const p = listen();
  p.run(30);
  p.wait(8 * 3_600_000);
  p.look({ isPlaying: false });
  p.look({ isPlaying: true });
  p.run(25);
  p.look({ isPlaying: false });
  expect(p.heard()).toEqual([["a", 30], ["a", 25]]);
});

test("days follow the local clock, and old plays count as the whole song", () => {
  expect(localDayKey(new Date(2026, 0, 5, 0, 1))).toBe("2026-01-05");
  expect(localDayKey(new Date(2026, 0, 5, 23, 59))).toBe("2026-01-05");
  const old = { trackId: "a", name: "", artist: "", durationMs: 1000, playedAt: 1 };
  expect(playedMs(old)).toBe(1000);
  expect(playedMs({ ...old, listenedMs: 400 })).toBe(400);
});

test("starts from zero after the history was cleared, while the song goes on", () => {
  const plays: MeteredPlay[] = [];
  const meter = new PlayMeter((p) => plays.push(p));
  const look = (now: number) => meter.look({ trackId: "a", isPlaying: true, positionMs: now, durationMs: 300_000 }, now);
  for (let t = 0; t <= 60_000; t += 1000) look(t);
  plays.length = 0;
  meter.restart();
  for (let t = 61_000; t <= 75_000; t += 1000) look(t);
  expect(plays).toEqual([]);
  for (let t = 76_000; t <= 85_000; t += 1000) look(t);
  expect(plays[0]).toEqual({ trackId: "a", startedAt: 61_000, listenedMs: 20_000 });
});
