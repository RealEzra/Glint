import { afterAll, expect, test } from "bun:test";
import { fakeApp } from "./fakeApp";

const putBack = fakeApp(async () => null);
const { hearLevels, useEstimatedBpm } = await import("../src/lib/audio/beatSync");
const { usePlayerStore } = await import("../src/store/playerStore");
const { steadyBeat } = await import("../src/dev/sims/sound");
afterAll(putBack);

test("a heard tempo follows the speed, and is forgotten with the song", () => {
  const levels = steadyBeat(120);
  for (let at = 0; at < 20_000; at += 1000 / 30) hearLevels(levels(at), at);
  const bpm = () => useEstimatedBpm.getState().bpm;
  const heard = bpm()!;
  expect(Math.abs(heard - 120)).toBeLessThanOrEqual(1);
  // Nudging a record changes its speed again and again
  for (const speed of [1.02, 1.05, 0.5]) usePlayerStore.setState({ speed });
  expect(bpm()).toBe(Math.round(heard / 2));
  usePlayerStore.setState({ speed: 1 });
  expect(bpm()).toBe(heard);
  usePlayerStore.setState({ track: { title: "Another", artist: "One" } as never });
  expect(bpm()).toBeNull();
});
