import { expect, test } from "bun:test";
import { mix, Source } from "../src/lib/studio/recording";

/** Clicks at these moments of a sound's own clock, in pieces. */
function clicks(source: Source, seconds: number[], from: number, to: number) {
  const { rate } = source;
  for (let frame = Math.round(from * rate); frame < to * rate; frame += 1024) {
    const samples = new Int16Array(2048);
    for (const s of seconds) {
      const k = Math.round(s * rate) - frame;
      if (k >= 0 && k < 1024) samples.fill(10_000, k * 2, Math.min(2048, k * 2 + 20));
    }
    source.add({ frame, samples });
  }
}
const found = (out: Int16Array, rate: number) => {
  const at: number[] = [];
  for (let i = 0; i < out.length; i += 2) if (out[i] > 3000 && (i < 2 || out[i - 2] <= 3000)) at.push(i / 2 / rate);
  return at;
};

test("two clocks are lined up by what was heard", () => {
  // Keys is 100 seconds ahead of the page, and the song 7 behind, with longer speakers
  const keys = new Source(48_000, 0.01);
  const song = new Source(48_000, 0.2);
  // They move in jumps, so most looks are a little too early
  for (let t = 50; t < 52; t += 0.013) {
    keys.look(Math.floor((t + 100) * 100) / 100, t);
    song.look(Math.floor((t - 7) * 25) / 25, t);
  }
  clicks(keys, [150.99, 151.49], 150, 152);
  clicks(song, [43.8, 44.3], 43, 45);
  const at = found(mix([keys, song], 50.5, 52, 48_000, 1), 48_000);
  // Each pair was heard at once, half a second and a whole one after the start
  for (const t of at) expect(Math.min(Math.abs(t - 0.5), Math.abs(t - 1))).toBeLessThan(0.004);
  expect(at.length).toBeGreaterThanOrEqual(2);
});

test("a song that was paused goes on where it was heard", () => {
  const song = new Source(48_000, 0);
  song.look(10, 100);
  clicks(song, [10.5], 10, 11);
  // Its clock stood still for 5 seconds
  song.look(11, 106);
  clicks(song, [11.5], 11, 12);
  const at = found(mix([song], 100, 108, 48_000, 1), 48_000);
  expect(at.map((t) => Math.round(t * 100) / 100)).toEqual([0.5, 6.5]);
});

test("another sample rate keeps its speed", () => {
  const song = new Source(44_100, 0);
  song.look(0, 0);
  clicks(song, [1, 9], 0, 10);
  const at = found(mix([song], 0, 10, 48_000, 1), 48_000);
  expect(at).toHaveLength(2);
  expect(at[0]).toBeCloseTo(1, 3);
  expect(at[1]).toBeCloseTo(9, 3);
});

test("it's as loud as it can be, and silence stays silent", () => {
  const keys = new Source(48_000, 0);
  keys.look(0, 0);
  clicks(keys, [0.1], 0, 1);
  expect(Math.max(...mix([keys], 0, 1, 48_000, 0.5))).toBe(Math.round(0.5 * 32767));
  const quiet = new Source(48_000, 0);
  quiet.look(0, 0);
  clicks(quiet, [], 0, 1);
  expect(mix([quiet], 0, 1, 48_000, 0.9).every((v) => v === 0)).toBe(true);
  expect(mix([], 5, 4, 48_000, 0.9)).toHaveLength(0);
});
