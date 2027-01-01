import { expect, test } from "bun:test";
import { DEMO_LIBRARY } from "../src/lib/demo/demoLibrary";
import { composeSong, MUSIC_RATE } from "../src/lib/demo/demoMusic";
import { demoFacts } from "../src/lib/foryou/demoTempo";
import { findBeat, findTempo } from "../src/lib/local/beatMatch";
import { PICTURE_BARS, studySong } from "../src/lib/local/songStudy";

const soundOf = (samples: Int16Array) => {
  const sides = [0, 1].map((c) => Float32Array.from({ length: samples.length / 2 }, (_, i) => samples[i * 2 + c] / 32768));
  return { sampleRate: MUSIC_RATE, length: samples.length / 2, numberOfChannels: 2, getChannelData: (c: number) => sides[c] };
};
const none = async () => {};
/** How far from a beat, in parts of one. */
const off = (at: number, bpm: number) => Math.abs((((((at * bpm) / 60 + 0.5) % 1) + 1) % 1) - 0.5);

test("hears the tempo and the beats of very different songs", async () => {
  const genres = [...new Map(DEMO_LIBRARY.map((t) => [t.genre!, t])).values()];
  expect(genres.length).toBeGreaterThan(7);
  for (const song of genres) {
    const facts = demoFacts(song);
    const sound = soundOf(new Int16Array(composeSong({ name: song.title, genre: song.genre!, ...facts, seconds: 90 }), 44));
    const study = await studySong(sound, {}, none);
    expect(study.bars.length).toBe(PICTURE_BARS);
    expect(Math.max(...study.bars)).toBe(1);
    expect(Math.abs(study.bpm! - facts.bpm)).toBeLessThan(0.51);
    const known = await studySong(sound, { bpm: facts.bpm }, none);
    for (const at of [30, 45, 60]) {
      const beat = known.beatNear(at);
      expect(beat).not.toBeNull();
      // Some songs hit harder between the beats, which fits just as well
      expect(Math.min(off(beat!, facts.bpm), off(beat! + 30 / facts.bpm, facts.bpm))).toBeLessThan(0.05);
    }
  }
}, 60_000);

test("a beat under many soft sounds is found, and noise has none", () => {
  const soft = Array.from({ length: 1000 }, (_, i) => ({ at: (i + 0.5) * 0.01, strength: (i - 20) % 50 === 0 ? 1 : 0.06 + (i % 7) * 0.01 }));
  expect(findBeat(soft, 120)).toBeCloseTo(0.205, 2);
  expect(findTempo([soft])).toBe(120);
  let seed = 7;
  const random = () => (seed = (seed * 16_807) % 2_147_483_647) / 2_147_483_647;
  for (let round = 0; round < 60; round++) {
    const noise = Array.from({ length: 1000 }, (_, i) => ({ at: (i + 0.5) * 0.01, strength: random() ** 2 }));
    expect(findBeat(noise, 80 + round)).toBeNull();
  }
  expect(findTempo([])).toBeNull();
  expect(findBeat([], 120)).toBeNull();
});
