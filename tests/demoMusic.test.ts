/** The music that the web demo makes up. */
import { expect, test } from "bun:test";
import { DEMO_LIBRARY, DEMO_SERVER_LIBRARY } from "../src/lib/demo/demoLibrary";
import { composeSong, MUSIC_RATE, partsOf, type SongPlan } from "../src/lib/demo/demoMusic";
import { demoFacts, demoTempo } from "../src/lib/foryou/demoTempo";
import { findBeat, onsetsOf } from "../src/lib/local/beatMatch";

const PLAN: SongPlan = { name: "A song", genre: "Synthwave", bpm: 118, key: "F#m", seconds: 40 };
const samplesOf = (plan: SongPlan) => new Int16Array(composeSong(plan), 44);
function measure(samples: Int16Array) {
  let [power, peak] = [0, 0];
  for (const v of samples) {
    power += (v / 32768) ** 2;
    if (Math.abs(v) > peak) peak = Math.abs(v);
  }
  return { level: Math.sqrt(power / samples.length), peak };
}

test("every genre in the demo has music that's as loud as the others", () => {
  const songs = [...DEMO_LIBRARY, ...DEMO_SERVER_LIBRARY];
  const genres = new Set(songs.map((t) => t.genre!));
  expect(genres.size).toBeGreaterThan(9);
  for (const genre of genres) {
    const song = songs.find((t) => t.genre === genre)!;
    const samples = samplesOf({ name: song.title, genre, ...demoFacts(song), seconds: 60 });
    expect(samples.length).toBe(60 * MUSIC_RATE * 2);
    // Without the quieter start and end
    const { level, peak } = measure(samples.subarray(samples.length / 3, (samples.length / 3) * 2));
    expect(level).toBeGreaterThan(0.08);
    expect(level).toBeLessThan(0.25);
    expect(peak).toBeLessThan(31_001);
  }
  // It makes a lot of music, which takes longer on a busy computer
}, 30_000);

test("a song is the same each time, and others are different", () => {
  const plan = { ...PLAN, seconds: 12 };
  expect(samplesOf(plan)).toEqual(samplesOf(plan));
  expect(samplesOf({ ...plan, name: "Another" })).not.toEqual(samplesOf(plan));
});

test("the beat is where the tempo says, so songs can be matched", () => {
  const samples = samplesOf(PLAN);
  const from = 20;
  const mono = Float32Array.from({ length: 10 * MUSIC_RATE }, (_, i) => samples[(from * MUSIC_RATE + i) * 2] / 32768);
  const onsets = onsetsOf(mono, MUSIC_RATE, 0.01).map((strength, i) => ({ at: from + (i + 0.5) * 0.01, strength }));
  const beat = 60 / PLAN.bpm;
  const at = findBeat(onsets, PLAN.bpm)!;
  const off = (((at + beat / 2) % beat) + beat) % beat - beat / 2;
  expect(Math.abs(off)).toBeLessThan(0.03);
});

test("songs start with an intro, end with an outro, and fade out", () => {
  expect(partsOf(5)).toEqual(["intro", "groove", "full", "full", "outro"]);
  const samples = samplesOf(PLAN);
  expect(measure(samples.subarray(-2000)).level).toBeLessThan(0.01);
});

test("some songs hide their tempo, like in a real library, but still have one", () => {
  const hidden = DEMO_LIBRARY.filter((t) => demoTempo(t).bpm === undefined);
  expect(hidden.length).toBeGreaterThan(0);
  for (const song of hidden) expect(Number.isInteger(demoFacts(song).bpm)).toBe(true);
  expect(DEMO_LIBRARY.find((t) => t.title === "Midnight Telemetry")!.bpm).toBe(118);
});
