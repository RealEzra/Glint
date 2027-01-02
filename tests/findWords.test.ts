import { describe, expect, test } from "bun:test";
import { canFindWords, findWords, prepareWords, type SongWords, toSongWords } from "../src/lib/lyrics/findWords";

const song = (title: string, lines: string[], times: number[] | null = null): SongWords => ({ key: title, title, artist: "Ada", durationMs: 1000, lines, times });
const songs = [
  song("River", ["Don't you hear it, calling", "All along the water"], [1000, 5000]),
  song("Nacht", ["Über den Wolken", "muss die Freiheit wohl"]),
  song("夜", ["夜に駆ける", "沈むように溶けてゆくように"], [0, 900]),
];
const titles = (typed: string) => findWords(songs, typed, 9).map((f) => f.song.title);

describe("finding songs by their words", () => {
  test("commas, capitals, apostrophes and accents don't matter", () => {
    expect(titles("dont you hear it calling")).toEqual(["River"]);
    expect(titles("UBER DEN")).toEqual(["Nacht"]);
  });

  test("tells which line, also when the words go over two", () => {
    expect(findWords(songs, "along the wat", 9)[0]).toMatchObject({ line: "All along the water", timeMs: 5000 });
    expect(findWords(songs, "calling all along", 9)[0]).toMatchObject({ line: "Don't you hear it, calling", timeMs: 1000 });
    expect(findWords(songs, "die Freiheit", 9)[0].timeMs).toBeNull();
  });

  test("words begin where they're typed, and one short word is too little", () => {
    expect(titles("ou hear it")).toEqual([]);
    expect(canFindWords("the")).toBe(false);
    expect(canFindWords("forever")).toBe(false);
    expect(canFindWords("Supercalifragilistic")).toBe(true);
    expect(canFindWords("a b")).toBe(false);
    expect(titles("water")).toEqual([]);
  });

  test("works without spaces between words", () => {
    expect(findWords(songs, "溶けてゆく", 9)[0]).toMatchObject({ line: "沈むように溶けてゆくように", timeMs: 900 });
  });

  test("keeps timed lines, or plain ones, or nothing", () => {
    const base = { id: 0, trackName: "", artistName: "", instrumental: false };
    const name = { title: "River", artist: "Ada, Ben", durationMs: 5 };
    expect(toSongWords(name, { ...base, syncedLines: [{ timeMs: 1.4, text: " Hi there " }, { timeMs: 9, text: "♪" }], plainLyrics: "x" })).toMatchObject({ key: "river|ada", lines: ["Hi there"], times: [1] });
    expect(toSongWords(name, { ...base, syncedLines: [], plainLyrics: "One\n\nTwo" })).toMatchObject({ lines: ["One", "Two"], times: null });
    expect(toSongWords(name, { ...base, instrumental: true, syncedLines: [], plainLyrics: null })).toBeNull();
  });

  test("songs that don't count aren't among the most that are found", () => {
    const many = [...Array.from({ length: 12 }, (_, i) => song(`Streamed ${i}`, ["I love you so"])), song("Mine", ["Say I love you"])];
    expect(findWords(many, "i love you", 5, (s) => s.title === "Mine").map((f) => f.song.title)).toEqual(["Mine"]);
  });

  test("gets songs ready in pieces, and stops when search is closed", async () => {
    const many = Array.from({ length: 1000 }, (_, i) => song(`S${i}`, ["A line of words"]));
    let rests = 0;
    await prepareWords(many, async () => void rests++, () => false);
    expect(rests).toBe(5);
    // Ready ones take no time
    await prepareWords(many, async () => void rests++, () => false);
    expect(rests).toBe(5);
    await prepareWords(many.map((s) => ({ ...s })), async () => void rests++, () => true);
    expect(rests).toBe(6);
  });
});
