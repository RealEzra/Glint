import { expect, test } from "bun:test";
import { agreedTiming } from "../src/lib/lyrics/agreedTiming";
import type { LyricsVersion } from "../src/lib/lyrics/lrclib";

const SONG_MS = 200_000;
const WORDS = ["Under the light", "We go again", "Under the light", "Nobody knows", "Hold on", "Let go"];
const clock = (ms: number) => `[${String(Math.floor(ms / 60_000)).padStart(2, "0")}:${((ms % 60_000) / 1000).toFixed(2).padStart(5, "0")}]`;

function version(id: number, laterMs: number, more: Partial<LyricsVersion> = {}, words = WORDS): LyricsVersion {
  const text = words.map((line, i) => `${clock(5000 + i * 4000 + laterMs + (i % 2) * 60)}${line}`).join("\n");
  return { id, title: "Song", artist: "Band", album: `${id}`, durationMs: SONG_MS, instrumental: false, synced: true, text, firstLines: "", ...more };
}

test("marks the timing that most uploads share, and says how far off the others are", () => {
  const found = agreedTiming([version(1, 0), version(2, 4700), version(3, 4600), version(4, 4900)], SONG_MS, 1)!;
  expect(found.id).toBe(2);
  expect([...found.laterMs]).toEqual([[1, 4700]]);
  expect(agreedTiming([version(1, 0), version(2, 4700), version(3, 4600), version(4, 4900)], SONG_MS, 4)!.id).toBe(4);
});

test("says nothing without a majority, or when they're all alike", () => {
  expect(agreedTiming([version(1, 0), version(2, 4700)], SONG_MS, 1)).toBeNull();
  expect(agreedTiming([version(1, 0), version(2, 1100), version(3, 2500)], SONG_MS, 1)).toBeNull();
  expect(agreedTiming([version(1, 0), version(2, 50), version(3, 1100), version(4, 1150)], SONG_MS, 1)).toBeNull();
  expect(agreedTiming([version(1, 0), version(2, 100), version(3, 200)], SONG_MS, 1)).toBeNull();
});

test("only counts uploads that are this version of the song", () => {
  const others = [version(2, 4700), version(3, 4700, { durationMs: SONG_MS + 9000 }), version(4, 4700, { synced: false }), version(5, 4700, {}, ["Something", "Else", "Is", "Sung", "Here", "Now"])];
  expect(agreedTiming([version(1, 0), ...others], SONG_MS, 1)).toBeNull();
  expect(agreedTiming([version(1, 0), version(2, 4700), version(3, 4600)], 0, 1)).toBeNull();
});

test("other spellings of a line still count as the same line", () => {
  const loud = version(3, 1100, {}, WORDS.map((w) => `${w.toUpperCase()}!`));
  expect(agreedTiming([version(1, 0), version(2, 1100), loud], SONG_MS, 1)?.laterMs.get(1)).toBe(1100);
});
