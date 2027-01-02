import { expect, test } from "bun:test";
import type { LyricsVersion } from "../src/lib/lyrics/lrclib";
import { changeSong, findSong, mergeSongLyrics, rankVersions, readChosen, searchWords, shiftLyrics, toLrc } from "../src/lib/lyrics/songLyrics";

const song = { title: "Get Lucky", artist: "Daft Punk", durationMs: 369_000 };
const own = (text: string) => ({ source: "own" as const, text });

test("finds a song again in other players, but keeps other versions apart", () => {
  const all = changeSong({}, song, { offsetMs: 500 });
  expect(findSong(all, { title: "GET LUCKY (feat. Pharrell Williams)", artist: "Daft Punk, Pharrell Williams", durationMs: 370_400 })?.offsetMs).toBe(500);
  expect(findSong(all, { ...song, durationMs: 0 })?.offsetMs).toBe(500);
  expect(findSong(all, { ...song, durationMs: 248_000 })).toBeNull();
  expect(findSong(all, { ...song, title: "Get Lucky (Live)" })).toBeNull();
  expect(findSong(all, { ...song, artist: "Someone" })).toBeNull();
  expect(findSong({}, { title: "constructor", artist: "", durationMs: 1 })).toBeNull();
  expect(findSong(all, null)).toBeNull();
});

test("changes one version of a song, and forgets it when nothing is left", () => {
  const edit = { ...song, durationMs: 248_000 };
  let all = changeSong(changeSong({}, song, { lyrics: own("A") }), edit, { offsetMs: -200 });
  all = changeSong(all, song, { offsetMs: 100 });
  expect(findSong(all, song)).toMatchObject({ offsetMs: 100, lyrics: own("A") });
  expect(findSong(all, edit)).toMatchObject({ offsetMs: -200, lyrics: null });
  all = changeSong(all, edit, { offsetMs: 0 });
  expect(findSong(all, edit)).toBeNull();
  expect(changeSong(all, song, { offsetMs: 0, lyrics: null })).toEqual({});
  expect(findSong(changeSong({}, song, { offsetMs: 1e9 }), song)?.offsetMs).toBe(60_000);
});

test("a backup only fills in songs that weren't changed here", () => {
  const ours = changeSong({}, song, { lyrics: own("Mine") });
  const theirs = changeSong(changeSong({}, song, { lyrics: own("Theirs") }), { ...song, durationMs: 248_000 }, { offsetMs: 100 });
  const merged = mergeSongLyrics(ours, theirs);
  expect(findSong(merged, song)?.lyrics).toEqual(own("Mine"));
  expect(findSong(merged, { ...song, durationMs: 248_000 })?.offsetMs).toBe(100);
  expect(mergeSongLyrics(merged, theirs)).toEqual(merged);
});

test("lyrics saved under an older spelling are still found", () => {
  const entry = { durationMs: 1000, offsetMs: 200, lyrics: null };
  const song = { title: "Don\u02bct", artist: "A", durationMs: 1000 };
  const loaded = mergeSongLyrics({}, { "don\u02bct|a": [entry] });
  expect(findSong(loaded, song)).toEqual(entry);
  expect(mergeSongLyrics(loaded, { "don\u02bct|a": [entry] })).toEqual(loaded);
});

test("reads what was picked", () => {
  expect(readChosen({ source: "none" })).toBeNull();
  expect(readChosen({ source: "lrclib", id: 5, text: "", instrumental: true })).toMatchObject({ id: 5, instrumental: true });
  expect(readChosen({ source: "lrclib", id: 5, text: "[00:01.00]Hi", instrumental: false })).toMatchObject({ id: 5, source: undefined, syncedLines: [{ timeMs: 1000, text: "Hi" }] });
  expect(readChosen(own("Only words"))).toMatchObject({ source: "own", syncedLines: [], plainLyrics: "Only words" });
});

test("moves lines, and turns them into text and back", () => {
  const lyrics = readChosen(own("[00:01.00]One\n[00:59.99]Two\n[01:02.35]\n[75:00.00]Late"))!;
  expect(shiftLyrics(lyrics, 1500)!.syncedLines.map((l) => l.timeMs)).toEqual([0, 58_490, 60_850, 4_498_500]);
  expect(shiftLyrics(lyrics, -1500)!.syncedLines[0].timeMs).toBe(2500);
  expect(shiftLyrics(lyrics, 0)).toBe(lyrics);
  expect(toLrc(lyrics)).toBe("[00:01.00]One\n[00:59.99]Two\n[01:02.35]\n[75:00.00]Late");
  expect(toLrc({ ...lyrics, syncedLines: [{ timeMs: 59_996, text: "Round" }] })).toBe("[01:00.00]Round");
  expect(toLrc(readChosen(own("Words\nonly"))!)).toBe("Words\nonly");
});

test("the best versions come first, and copies are shown once", () => {
  const v = (id: number, durationMs: number, synced: boolean, text = `text ${id}`): LyricsVersion => ({
    id, durationMs, synced, text, title: "", artist: "", album: "", instrumental: false, firstLines: "",
  });
  const found = [v(1, 248_000, true), v(2, 370_000, false), v(3, 367_000, true), v(4, 369_000, true), v(5, 369_000, true, "text 4"), v(6, 369_000, true, " ")];
  expect(rankVersions(found, 369_000).map((x) => x.id)).toEqual([4, 3, 2, 1]);
  expect(rankVersions(found, 0)[0].synced).toBe(true);
  expect(searchWords({ title: "Song - Remastered 2011", artist: "A feat. B", durationMs: 1 })).toEqual({ title: "Song", artist: "A" });
  expect(searchWords({ title: "Song", artist: "Unknown Artist", durationMs: 1 }).artist).toBe("");
});

test("songs that differ only in vowel signs have lyrics of their own", () => {
  const [dil, dal] = ["दिल", "दल"].map((title) => ({ title, artist: "A", durationMs: 200_000 }));
  const own = (text: string) => ({ lyrics: { source: "own" as const, text } });
  const songs = changeSong({}, dil, own("one"));
  expect(findSong(songs, dal)).toBeNull();
  expect(findSong(changeSong(songs, dal, own("two")), dil)?.lyrics).toMatchObject({ text: "one" });
  // What 0.9.0 saved is still found, and moves over when it's changed
  const old = { "दल|a": [{ durationMs: 200_000, offsetMs: 300, lyrics: null }] };
  expect(findSong(old, dil)?.offsetMs).toBe(300);
  const moved = changeSong(old, dil, { offsetMs: 500 });
  expect(Object.values(moved)).toHaveLength(1);
  expect(findSong(moved, dal)).toBeNull();
  expect(changeSong(old, dil, { offsetMs: 0 })).toEqual({});
});
