import { afterAll, afterEach, expect, test } from "bun:test";
import { lyricsFile } from "../src/lib/lyrics/lyricsFile";
import { parseSyncedLrc } from "../src/lib/lyrics/lrclib";
import { solvePuzzle } from "../src/lib/lyrics/proof";
import { canShare, shareLyrics, toShared } from "../src/lib/lyrics/shareLyrics";
import { readChosen, shiftLyrics } from "../src/lib/lyrics/songLyrics";

const song = { title: "AC/DC: Live?", artist: "Some Band", album: "Al\nbum", durationMs: 184_600 };
const own = (text: string) => readChosen({ source: "own", text })!;
const TIMED = "[00:01.00]One\n[00:05.00]<00:05.00>Two <00:05.50>words<00:06.00>\n[00:09.00]\n[00:12.00]Last";

test("a lyrics file has the timing as it's shown, also of single words", () => {
  const shifted = shiftLyrics(own(TIMED), -1500)!;
  const { name, text } = lyricsFile(song, shifted);
  expect(name).toBe("Some Band - AC DC Live.lrc");
  expect(text.split("\n").slice(0, 7)).toEqual(["[ti:AC/DC: Live?]", "[ar:Some Band]", "[al:Al bum]", "[length:03:05]", "", "[00:02.50]One", "[00:06.50]<00:06.50>Two <00:07.00>words<00:07.50>"]);
  expect(parseSyncedLrc(text)).toEqual(shifted.syncedLines);
});

test("it's called like the music file, so players find it", () => {
  expect(lyricsFile({ ...song, path: "D:\\Music\\01. Mr. Blue.flac" }, own(TIMED)).name).toBe("01. Mr. Blue.lrc");
  expect(lyricsFile({ ...song, path: "/home/me/曲.m4a" }, own(TIMED)).name).toBe("曲.lrc");
  expect(lyricsFile({ title: "...", artist: "", durationMs: 0 }, own(TIMED)).name).toBe("lyrics.lrc");
});

test("lyrics without timing become plain text", () => {
  expect(lyricsFile(song, own("One\nTwo"))).toEqual({ name: "Some Band - AC DC Live.txt", text: "One\nTwo\n" });
});

test("only the person's own timed lyrics can be shared", () => {
  expect(canShare(own(TIMED))).toBe(true);
  expect(canShare(own("One\nTwo"))).toBe(false);
  expect(canShare(readChosen({ source: "lrclib", id: 1, text: TIMED, instrumental: false }))).toBe(false);
  expect(canShare({ ...own(TIMED), source: "file" })).toBe(false);
  expect(canShare(null)).toBe(false);
});

const names = { title: " Song ", artist: "Band", album: "Album" };

test("shares the names, the length and the words, and nothing else", () => {
  expect(toShared(names, 184_600, shiftLyrics(own(TIMED), 500)!)).toEqual({
    trackName: "Song", artistName: "Band", albumName: "Album", duration: 185,
    plainLyrics: "One\nTwo words\n\nLast",
    syncedLyrics: "[00:00.50] One\n[00:04.50] Two words\n[00:08.50]\n[00:11.50] Last",
  });
});

test("solves the puzzle, and the hash is right", () => {
  const target = `000FFFFF${"F".repeat(56)}`;
  for (const prefix of ["VXMwW2qPfW2gkCNSl1i708NJkDghtAyU", "short"]) {
    const number = solvePuzzle({ prefix, target })!;
    expect(new Bun.CryptoHasher("sha256").update(prefix + number).digest("hex").startsWith("000")).toBe(true);
    // None before it fits
    for (let n = 1e9; n < Number(number); n += 97) expect(new Bun.CryptoHasher("sha256").update(prefix + n).digest("hex").startsWith("000")).toBe(false);
  }
  expect(solvePuzzle({ prefix: "a", target: "0".repeat(64) }, 1_999_999_990, 50)).toBeNull();
  expect(() => solvePuzzle({ prefix: "a", target: "12" })).toThrow();
  expect(() => solvePuzzle({ prefix: "a".repeat(60), target })).toThrow();
});

// LRCLIB itself is never asked here
const asked: [string, unknown][] = [];
const answers: Record<string, { status: number; body: string }> = {};
const invoke = async (command: string, args: unknown) => {
  asked.push([command, args]);
  return answers[command];
};
const before = Object.getOwnPropertyDescriptor(globalThis, "window");
Object.defineProperty(globalThis, "window", { configurable: true, value: { __TAURI_INTERNALS__: { invoke }, location: { search: "" } } });
afterEach(() => void asked.splice(0));
afterAll(() => {
  if (before) Object.defineProperty(globalThis, "window", before);
  else delete (globalThis as { window?: unknown }).window;
});

test("publishes with the solved puzzle, and stops when it's cancelled", async () => {
  answers.get_lyrics_puzzle = { status: 200, body: `{"prefix":"abc","target":"00"}` };
  answers.publish_lyrics = { status: 201, body: "" };
  const shared = toShared(names, 1000, own(TIMED));
  await shareLyrics(shared, new AbortController().signal, async () => "42");
  expect(asked).toEqual([["get_lyrics_puzzle", {}], ["publish_lyrics", { token: "abc:42", lyrics: JSON.stringify(shared) }]]);

  asked.splice(0);
  const stop = new AbortController();
  await expect(shareLyrics(shared, stop.signal, async () => (stop.abort(), "42"))).rejects.toThrow();
  expect(asked.map(([command]) => command)).toEqual(["get_lyrics_puzzle"]);

  answers.publish_lyrics = { status: 400, body: "" };
  await expect(shareLyrics(shared, new AbortController().signal, async () => "42")).rejects.toThrow("didn't take");
  answers.get_lyrics_puzzle = { status: 503, body: "" };
  await expect(shareLyrics(shared, new AbortController().signal, async () => "42")).rejects.toThrow("busy");
});
