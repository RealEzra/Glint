import { expect, test } from "bun:test";
import { evenedVolume } from "../src/lib/local/replayGain";

test("songs get louder or quieter by their ReplayGain", () => {
  const gain = { song: -6, album: -12 };
  expect(evenedVolume(0.8, "off", gain)).toBe(0.8);
  expect(evenedVolume(0.8, "song", gain)).toBeCloseTo(0.401, 3);
  expect(evenedVolume(0.8, "album", gain)).toBeCloseTo(0.201, 3);
  expect(evenedVolume(0.4, "song", { song: 6, album: null })).toBeCloseTo(0.798, 3);
});

test("the volume never goes over full, and muted stays muted", () => {
  expect(evenedVolume(0.8, "song", { song: 12, album: null })).toBe(1);
  expect(evenedVolume(0, "song", { song: 12, album: null })).toBe(0);
});

test("a missing value falls back to the other one, then to a usual amount", () => {
  expect(evenedVolume(1, "album", { song: -6, album: null })).toBe(evenedVolume(1, "song", { song: -6, album: null }));
  expect(evenedVolume(1, "song", { song: null, album: 0 })).toBe(1);
  const unknown = evenedVolume(1, "song", null);
  expect(unknown).toBeLessThan(0.5);
  expect(evenedVolume(1, "album", { song: null, album: null })).toBe(unknown);
});
