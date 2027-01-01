import { expect, test } from "bun:test";
import { lyricsSourceName, pickLyrics, readLocalLyrics } from "../src/lib/lyrics/localLyrics";
import { type LyricsResult, parseSyncedLrc } from "../src/lib/lyrics/lrclib";

test("reads repeated lines, word times, offsets and other time formats", () => {
  expect(parseSyncedLrc("[00:10.00][01:05.5]Chorus\n[00:20:25]<00:20.25>Word <00:20.80>by word\n[100:00]Late")).toEqual([
    { timeMs: 10_000, text: "Chorus" },
    { timeMs: 20_250, text: "Word by word", words: [{ timeMs: 20_250, text: "Word " }, { timeMs: 20_800, text: "by word" }] },
    { timeMs: 65_500, text: "Chorus" },
    { timeMs: 6_000_000, text: "Late" },
  ]);
  expect(parseSyncedLrc("[ar:Someone]\n[offset:+500]\n[00:02.00]Early\n[00:00.10]Start")).toEqual([
    { timeMs: 0, text: "Start" },
    { timeMs: 1500, text: "Early" },
  ]);
  expect(parseSyncedLrc("[Chorus]\nNo times here")).toEqual([]);
});

test("timed lyrics win over untimed ones, then the .lrc file wins", () => {
  expect(readLocalLyrics({ file: null, tags: null })).toBeNull();
  expect(readLocalLyrics({ file: "[ar:Someone]\n", tags: null })).toBeNull();
  expect(readLocalLyrics({ file: "[00:01.00]A", tags: "[00:01.00]B" })).toMatchObject({ source: "file", plainLyrics: "A" });
  expect(readLocalLyrics({ file: "Just words", tags: "[00:01.00]B" })?.source).toBe("tags");
  expect(readLocalLyrics({ file: "[ti:Song]\n[Verse 1]\nJust words\n", tags: "Other" })).toMatchObject({
    source: "file", syncedLines: [], plainLyrics: "[Verse 1]\nJust words",
  });
  // No real timing
  expect(readLocalLyrics({ file: "[00:00.00]A\n[00:00.00]B", tags: null })).toMatchObject({ syncedLines: [], plainLyrics: "A\nB" });
});

test("LRCLIB is only preferred when it's the only one with timing", () => {
  const timed = readLocalLyrics({ file: "[00:01.00]A", tags: null })!;
  const plain = readLocalLyrics({ file: "A", tags: null })!;
  const online: LyricsResult = { ...timed, id: 5, source: undefined };
  expect(pickLyrics(timed, online)).toBe(timed);
  expect(pickLyrics(plain, online)).toBe(online);
  expect(pickLyrics(plain, { ...online, syncedLines: [] })).toBe(plain);
  expect(pickLyrics(plain, undefined)).toBe(plain);
  expect(pickLyrics(null, online)).toBe(online);
  expect(pickLyrics(null, undefined)).toBeNull();
  expect([timed, online].map(lyricsSourceName)).toEqual(["your .lrc file", "LRCLIB"]);
});
