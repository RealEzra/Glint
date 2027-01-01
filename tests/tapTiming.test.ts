import { expect, test } from "bun:test";
import { parseSyncedLrc } from "../src/lib/lyrics/lrclib";
import { toLrc } from "../src/lib/lyrics/songLyrics";
import { lineAt, linesToTap, lyricsPosition, stepBack, tapLine, type TapTimes, toSyncedLines } from "../src/lib/lyrics/tapTiming";

test("the position counts speed and the timing for all songs", () => {
  const at = { progressMs: 10_000, progressUpdatedAt: 1000, isPlaying: true, speed: 1.5 };
  expect(lyricsPosition(at, 0, 1400)).toBe(10_600);
  expect(lyricsPosition(at, -300, 1400)).toBe(10_300);
  expect(lyricsPosition({ ...at, isPlaying: false }, 0, 1400)).toBe(10_000);
  // A player that stopped reporting doesn't run ahead forever
  expect(lyricsPosition(at, 0, 60_000)).toBe(13_000);
});

test("only lines with words are tapped", () => {
  expect(linesToTap("One\n\n  Two \n[ar:Someone]\n♪\nThree")).toEqual(["One", "Two", "Three"]);
  expect(linesToTap("[00:01.00]One\n[00:02.00]\n[00:03.00]Two")).toEqual(["One", "Two"]);
  expect(linesToTap("")).toEqual([]);
});

test("each tap times one line, always later than the one before", () => {
  let times: TapTimes = [];
  times = tapLine(times, 2, 1234);
  expect(times).toEqual([1230]);
  expect(tapLine(times, 2, 1232)).toBe(times);
  expect(tapLine(times, 2, 500)).toBe(times);
  times = tapLine(times, 2, 3000);
  expect(tapLine(times, 2, 9000)).toBe(times);
  // 0 would count as not synced
  expect(tapLine([], 1, -200)).toEqual([10]);
});

test("stepping back plays a bit before the line again", () => {
  expect(stepBack([1000, 8000], 0)).toEqual({ times: [1000], seekMs: 5000 });
  // The song's own position, without the timing for all songs
  expect(stepBack([1000, 8000], 500)).toEqual({ times: [1000], seekMs: 4500 });
  expect(stepBack([1000], 0)).toEqual({ times: [], seekMs: 0 });
  expect(stepBack([], 0)).toEqual({ times: [], seekMs: 0 });
});

test("the preview follows, and saved lyrics read back the same", () => {
  const times = [1000, 2500];
  expect([0, 1000, 2499, 2500, 9999].map((ms) => lineAt(times, ms))).toEqual([-1, 0, 0, 1, 1]);
  const syncedLines = toSyncedLines(["One", "Two"], times);
  const text = toLrc({ id: 0, trackName: "", artistName: "", instrumental: false, syncedLines, plainLyrics: null });
  expect(parseSyncedLrc(text)).toEqual(syncedLines);
});
