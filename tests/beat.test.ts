import { expect, test } from "bun:test";
import { type Beat, beatPhase, BeatTracker, estimateBeat, type Onset, onsetStrength, withBeat } from "../src/lib/audio/beat";
import { hearLevels, useEstimatedBpm } from "../src/lib/audio/beatSync";
import { usePlayerStore } from "../src/store/playerStore";

/** The same "random" numbers each time. */
function randomizer(seed = 1) {
  return () => (seed = (seed * 16_807) % 2_147_483_647) / 2_147_483_647;
}

interface Hit {
  at: number;
  bass: number;
  treble: number;
}

/** Levels like the visualizer gets: 16 bands, a little noise, and uneven time between frames. */
function frames(hits: Hit[], { from = 0, to = 12_000, noise = 0.06 } = {}) {
  const random = randomizer();
  const all: { at: number; bands: number[] }[] = [];
  for (let at = from; at < to; at += 30 + random() * 16) {
    const bands = Array.from({ length: 16 }, (_, i) => {
      let level = 0.25;
      for (const hit of hits) {
        const since = at - hit.at;
        if (since >= 0 && since < 800) level = Math.max(level, i < 4 ? hit.bass * Math.exp(-since / 140) : hit.treble * Math.exp(-since / 60));
      }
      return Math.min(1, level + random() * noise);
    });
    all.push({ at, bands });
  }
  return all;
}

/** Kick, snare and hi-hats between them. */
function drums(bpm: number, { from = 0, to = 12_000 } = {}): Hit[] {
  const hits: Hit[] = [];
  for (let i = 0; from + (i * 30_000) / bpm < to; i++) {
    const at = from + (i * 30_000) / bpm;
    hits.push(i % 4 === 0 ? { at, bass: 0.9, treble: 0.5 } : i % 4 === 2 ? { at, bass: 0, treble: 0.9 } : { at, bass: 0, treble: 0.45 });
  }
  return hits;
}

function onsets(all: ReturnType<typeof frames>): Onset[] {
  return all.slice(1).map((f, i) => ({ at: (all[i].at + f.at) / 2, strength: onsetStrength(all[i].bands, f.bands) }));
}

/** How far a beat is from where it should be, as part of a beat. */
const offBy = (beat: Beat, at: number) => {
  const phase = beatPhase(beat, at);
  return Math.min(phase, 1 - phase);
};

test("finds the tempo and where the beats are", () => {
  for (const bpm of [72, 90, 100, 118, 128, 140]) {
    const beat = estimateBeat(onsets(frames(drums(bpm, { from: 137 }))))!;
    expect(Math.abs(beat.bpm - bpm)).toBeLessThan(1);
    expect(offBy(beat, 137 + (60_000 / bpm) * 16)).toBeLessThan(0.1);
  }
});

test("very fast songs can count as half the tempo, still on the beat", () => {
  const beat = estimateBeat(onsets(frames(drums(174, { from: 137 }))))!;
  expect(Math.min(Math.abs(beat.bpm - 174), Math.abs(beat.bpm - 87))).toBeLessThan(1);
  expect(offBy({ ...beat, bpm: 174 }, 137 + (60_000 / 174) * 16)).toBeLessThan(0.1);
});

test("doesn't hear a beat in noise, a steady tone or too little sound", () => {
  const random = randomizer(7);
  const scattered = Array.from({ length: 22 }, () => ({ at: random() * 12_000, bass: random(), treble: random() }));
  expect(estimateBeat(onsets(frames([], { noise: 0.5 })))).toBeNull();
  expect(estimateBeat(onsets(frames([], { noise: 0 })))).toBeNull();
  expect(estimateBeat(onsets(frames(scattered)))).toBeNull();
  expect(estimateBeat(onsets(frames(drums(120), { to: 3000 })))).toBeNull();
  expect(estimateBeat([])).toBeNull();
});

test("only louder counts as an onset, and bass counts most", () => {
  expect(onsetStrength([0.5, 0.5, 0.5, 0.5], [0.2, 0.2, 0.2, 0.2])).toBe(0);
  expect(onsetStrength([0, 0, 0, 0], [1, 0, 0, 0])).toBeGreaterThan(onsetStrength([0, 0, 0, 0], [0, 0, 0, 1]));
});

test("levels are highest on the beat, and silence stays silent", () => {
  const levels = { bands: new Array(16).fill(0.5), bass: 0.5, energy: 0.5 };
  expect(withBeat(levels, 0).bass).toBeGreaterThan(0.5);
  expect(withBeat(levels, 0.9).bass).toBeLessThan(0.5);
  expect(Math.max(...withBeat({ bands: new Array(16).fill(1), bass: 1, energy: 1 }, 0).bands)).toBe(1);
  expect(withBeat({ bands: new Array(16).fill(0), bass: 0, energy: 0 }, 0)).toEqual({ bands: new Array(16).fill(0), bass: 0, energy: 0 });
});

test("the tracker keeps the BPM through a pause but not the beat", () => {
  const tracker = new BeatTracker();
  for (const { at, bands } of frames(drums(128))) tracker.add(bands, at);
  expect(tracker.bpm).toBe(128);
  expect(tracker.beat).not.toBeNull();
  for (let at = 12_000; at < 14_000; at += 33) tracker.add(new Array(16).fill(0), at);
  expect(tracker.bpm).toBe(128);
  expect(tracker.beat).toBeNull();
  tracker.reset();
  expect(tracker.bpm).toBeNull();
});

test("music starting suddenly doesn't hold up the beat", () => {
  const tracker = new BeatTracker();
  const quiet = Array.from({ length: 30 }, (_, i) => ({ at: i * 33, bands: new Array(16).fill(0) }));
  for (const { at, bands } of [...quiet, ...frames(drums(128, { from: 1000 }), { from: 1000, to: 8000 })]) tracker.add(bands, at);
  expect(Math.abs(tracker.beat!.bpm - 128)).toBeLessThan(1);
});

test("the tracker follows a change of tempo", () => {
  const tracker = new BeatTracker();
  const hits = [...drums(100), ...drums(140, { from: 12_000, to: 30_000 })];
  for (const { at, bands } of frames(hits, { to: 30_000 })) tracker.add(bands, at);
  expect(Math.abs(tracker.beat!.bpm - 140)).toBeLessThan(1);
});

test("the tracker goes on after a long gap, like when the computer slept", () => {
  const tracker = new BeatTracker();
  const loud = new Array(16).fill(0.5);
  for (const at of [1000, 1033, 26_000, 26_033]) tracker.add(loud, at);
  for (const { at, bands } of frames(drums(128, { from: 30_000, to: 42_000 }), { from: 30_000, to: 42_000 })) tracker.add(bands, at);
  expect(tracker.bpm).toBe(128);
});

test("another speed means another tempo", () => {
  for (const { at, bands } of frames(drums(128))) hearLevels(bands, at);
  expect(useEstimatedBpm.getState().bpm).toBe(128);
  usePlayerStore.setState({ speed: 1.25 });
  // It's known from before, until the new beat is heard
  expect(useEstimatedBpm.getState().bpm).toBe(160);
  usePlayerStore.setState({ speed: 1 });
});
