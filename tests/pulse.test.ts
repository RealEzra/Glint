import { describe, expect, test } from "bun:test";
import { type Pulse, PulseTracker } from "../src/lib/audio/pulseTracker";

const FRAME = 33;
/** Plays constant levels for a while and gives every step. */
function play(tracker: PulseTracker, from: number, ms: number, bass: number, energy: number, phase: number | null = null): Pulse[] {
  const steps: Pulse[] = [];
  for (let at = from; at < from + ms; at += FRAME) steps.push(tracker.add({ bass, energy }, at, phase));
  return steps;
}

describe("music pulse", () => {
  test("stays between 0 and 1", () => {
    const tracker = new PulseTracker();
    for (const pulse of [...play(tracker, 1, 5000, 1, 1), ...play(tracker, 5001, 5000, 0, 0), ...play(tracker, 10_001, 3000, 1, 1, 0)]) {
      for (const value of Object.values(pulse)) {
        expect(value).toBeGreaterThanOrEqual(0);
        expect(value).toBeLessThanOrEqual(1);
      }
    }
  });

  test("a hit of bass is a beat, a steady hum isn't", () => {
    const tracker = new PulseTracker();
    expect(play(tracker, 1, 4000, 0.4, 0.3).at(-1)!.beat).toBeLessThan(0.05);
    expect(tracker.add({ bass: 0.9, energy: 0.5 }, 4034, null).beat).toBeGreaterThan(0.5);
  });

  test("follows a known beat, but not through silence", () => {
    const tracker = new PulseTracker();
    expect(tracker.add({ bass: 0.6, energy: 0.4 }, 1, 0).beat).toBe(1);
    expect(tracker.add({ bass: 0.6, energy: 0.4 }, 34, 0.9).beat).toBeLessThan(0.01);
    expect(tracker.add({ bass: 0, energy: 0 }, 67, 0).beat).toBe(0);
  });

  test("a chorus feels bigger than the verse before it, at any volume", () => {
    for (const volume of [0.3, 1]) {
      const tracker = new PulseTracker();
      const verse = play(tracker, 1, 30_000, 0.2, 0.25 * volume).at(-1)!.mood;
      const chorus = play(tracker, 30_001, 6000, 0.6, 0.7 * volume).at(-1)!.mood;
      const quiet = play(tracker, 36_001, 8000, 0.1, 0.12 * volume).at(-1)!.mood;
      expect(chorus).toBeGreaterThan(verse + 0.25);
      expect(quiet).toBeLessThan(verse);
    }
  });
});
