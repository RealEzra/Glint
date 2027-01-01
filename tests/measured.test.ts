import { beforeEach, expect, test } from "bun:test";
import { albumLoudness, gainFor, songLoudness } from "../src/lib/local/loudness";
import { barsOf, forgetMeasured, keepOnly, measuredGain, measuredOf, saveMeasured, withMeasured } from "../src/lib/local/measured";
import type { LocalTrack } from "../src/lib/local/types";

beforeEach(forgetMeasured);

const tone = (level: number, seconds: number, rate = 48_000, hertz = 997) => Float32Array.from({ length: seconds * rate }, (_, i) => level * Math.sin((2 * Math.PI * hertz * i) / rate));
const silence = (seconds: number, rate = 48_000) => new Float32Array(seconds * rate);
const join = (...parts: Float32Array[]) => {
  const all = new Float32Array(parts.reduce((sum, p) => sum + p.length, 0));
  parts.reduce((at, p) => (all.set(p, at), at + p.length), 0);
  return all;
};
const db = (value: number) => 10 ** (value / 20);

test("measures loudness as the standard asks for", () => {
  // A full tone on one of two sides is -3.01 LUFS (BS.1770), at any sample rate
  for (const rate of [44_100, 48_000, 96_000]) expect(songLoudness([tone(1, 5, rate), silence(5, rate)], rate)).toBeCloseTo(-3.01, 1);
  // EBU Tech 3341: a stereo tone at -23 dBFS is -23 LUFS
  const quiet = tone(db(-23), 20, 48_000, 1000);
  expect(songLoudness([quiet, quiet], 48_000)).toBeCloseTo(-23, 1);
  // One side alone plays on both speakers
  expect(songLoudness([quiet], 48_000)).toBeCloseTo(-23, 1);
});

test("quiet parts and silence don't make a loud song quieter", () => {
  // EBU Tech 3341, test 3: 10 s at -36, 60 s at -23 and 10 s at -36 are -23 LUFS
  const parts = join(tone(db(-36), 10), tone(db(-23), 60), tone(db(-36), 10));
  expect(songLoudness([parts, parts], 48_000)).toBeCloseTo(-23, 1);
  const waits = join(silence(20), tone(db(-10), 10));
  expect(songLoudness([waits, waits], 48_000)!).toBeCloseTo(-10, 0);
  expect(songLoudness([silence(5), silence(5)], 48_000)).toBeNull();
  expect(songLoudness([new Float32Array(10)], 48_000)).toBeNull();
  expect(songLoudness([], 48_000)).toBeNull();
});

test("an album is as loud as its songs together", () => {
  expect(albumLoudness([{ lufs: -10, durationMs: 1000 }, { lufs: -10, durationMs: 9000 }])).toBeCloseTo(-10);
  expect(albumLoudness([{ lufs: -10, durationMs: 1000 }, { lufs: -30, durationMs: 1000 }])).toBeCloseTo(-12.97, 1);
  expect(gainFor(-10)).toBe(-8);
});

const song = (n: number, more: Partial<LocalTrack> = {}): LocalTrack => ({ path: `/${n}.flac`, title: `${n}`, artist: "Ada", album: "One", durationMs: 200_000, ...more });

test("songs get their measured tempo, but the file's own one wins", async () => {
  await saveMeasured(song(1), { bpm: 127.75, lufs: -10, bars: [0, 0.5, 1] });
  await saveMeasured(song(2), { bpm: 90, lufs: -20, bars: [] });
  const [one, two, three] = withMeasured([song(1), song(2, { bpm: 180 }), song(3)]);
  expect([one.bpm, two.bpm, three.bpm]).toEqual([127.75, 180, undefined]);
  expect(measuredGain(one)?.song).toBe(-8);
  expect(measuredGain(one)?.album).toBeCloseTo(measuredGain(two)!.album!);
  expect(measuredGain(three)).toBeNull();
  expect(await barsOf(one)).toEqual([0, 0.5, 1]);
  expect(await barsOf(three)).toBeNull();
});

test("a file that became another recording is measured again", async () => {
  await saveMeasured(song(1), { bpm: 100, lufs: -10, bars: [1] });
  expect(measuredOf(song(1, { durationMs: 201_000 }))).not.toBeNull();
  expect(measuredOf(song(1, { durationMs: 230_000 }))).toBeNull();
  expect(withMeasured([song(1, { durationMs: 230_000 })])[0].bpm).toBeUndefined();
});

test("forgets songs that left the library", async () => {
  await saveMeasured(song(1), { bpm: 100, lufs: null, bars: [] });
  await saveMeasured(song(2), { bpm: 100, lufs: null, bars: [] });
  await keepOnly([song(2)]);
  expect([measuredOf(song(1)), measuredOf(song(2))?.bpm]).toEqual([null, 100]);
});
