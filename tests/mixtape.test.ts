import { describe, expect, test } from "bun:test";
import { djSong, rankEnergy } from "../src/lib/foryou/smartDj";
import { evenly, songsAlong, starAt, starMap } from "../src/lib/foryou/starMap";
import { TrackFinder } from "../src/lib/local/playlists";
import type { LocalTrack } from "../src/lib/local/types";
import { type DeckSeen, fillTape, mergeTapes, moveSong, newTape, readTapeFile, readTapes, sideMs, sideRoom, stepDeck, tapeFile, tapeSongs, wearOf, withFiles } from "../src/lib/tape/mixtape";

const track = (n: number, more: Partial<LocalTrack> = {}): LocalTrack => ({ path: `/${n}.mp3`, title: `Song ${n}`, artist: `Artist ${n}`, album: `Album ${n}`, durationMs: 240_000, ...more });
const songs = Array.from({ length: 40 }, (_, i) => track(i));
const tape = (minutes: 60 | 90 = 60) => ({ ...newTape(5, "a"), label: "Summer", minutes, sides: fillTape(songs, minutes).sides });

describe("a mixtape", () => {
  test("fills side A, then side B, and no more than fits", () => {
    const { sides, left } = fillTape(songs, 60);
    expect(sides.map((s) => s.length)).toEqual([7, 7]);
    expect(sides[1][0].title).toBe("Song 7");
    expect(left).toBe(26);
    for (const side of sides) expect(sideMs(side)).toBeLessThanOrEqual(sideRoom(60));
    expect(fillTape(songs, 90).sides[0].length).toBe(11);
    // Songs that are on it already don't come twice
    expect(fillTape(songs.slice(0, 7), 60, sides).sides).toEqual(sides);
  });

  test("songs move within a side, and over the edge to the other one if there's room", () => {
    const full = tape();
    expect(moveSong(full, 0, 0, 1).sides[0][1].title).toBe("Song 0");
    expect(moveSong(full, 0, 0, -1)).toBe(full);
    expect(moveSong(full, 0, 6, 1)).toBe(full);
    const room = { ...full, sides: [full.sides[0], full.sides[1].slice(0, 3)] as typeof full.sides };
    const moved = moveSong(room, 0, 6, 1);
    expect(moved.sides.map((s) => s.length)).toEqual([6, 4]);
    expect(moved.sides[1][0].title).toBe("Song 6");
    expect(moveSong(moved, 1, 0, -1).sides[0][6].title).toBe("Song 6");
  });

  test("a file has names only, and finds the other person's copies", () => {
    const file = tapeFile(tape());
    expect(file).not.toContain(".mp3");
    const read = readTapeFile(file, 9, "b");
    expect(read).toMatchObject({ id: "b", label: "Summer", minutes: 60, createdAt: 9 });
    const theirs = new TrackFinder([track(1, { path: "D:/x.flac", durationMs: 241_000 })]);
    expect(tapeSongs(read.sides[0], theirs, new Set()).map((t) => t?.path ?? null)).toEqual([null, "D:/x.flac", null, null, null, null, null]);
  });

  test("songs that came with it play from there, and the rest from the library", () => {
    const own = "C:/Glint/tapes/x/01.mp3";
    const start = tape();
    const [a, b] = start.sides;
    const got = withFiles(start, [own, null, ...a.slice(2).map(() => null), "C:/b.mp3"]);
    expect(got.sides[0][0]).toEqual({ ...a[0], path: own });
    expect(got.sides[0][1]).toEqual(a[1]);
    if (b.length > 0) expect(got.sides[1][0].path).toBe("C:/b.mp3");
    const library = new TrackFinder([track(0), track(1)]);
    expect(tapeSongs(got.sides[0], library, new Set([own])).slice(0, 2).map((t) => t?.path)).toEqual([own, track(1).path]);
    // Once the file is gone, a copy in the library does too
    expect(tapeSongs(got.sides[0], library, new Set())[0]?.path).toBe(track(0).path);
    // Where the music lies stays here
    expect(tapeFile(got)).not.toContain("tapes/x");
  });

  test("other files are refused in plain words", () => {
    expect(() => readTapeFile("{", 1, "a")).toThrow("damaged");
    expect(() => readTapeFile('{"app":"glint"}', 1, "a")).toThrow("isn't a mixtape");
    expect(() => readTapeFile('{"app":"glint","kind":"mixtape","format":2}', 1, "a")).toThrow("newer version");
    expect(() => readTapeFile('{"app":"glint","kind":"mixtape","format":1,"sides":[[{}],5]}', 1, "a")).toThrow("no songs");
  });

  test("saved tapes survive, damaged ones don't, and a backup adds only new ones", () => {
    const one = tape();
    expect(readTapes(JSON.parse(JSON.stringify([one, one, null, { id: 3 }])))).toEqual([one]);
    expect(mergeTapes([one], [{ ...one, label: "Other" }, { ...one, id: "z", createdAt: 9 }]).map((t) => [t.id, t.label])).toEqual([["z", "Summer"], ["a", "Summer"]]);
  });
});

describe("the tape deck", () => {
  const side = songs.slice(0, 3);
  const at = (n: number, positionMs: number, isPlaying = true, left = 2 - n): DeckSeen => ({ path: `/${n}.mp3`, positionMs, isPlaying, left });
  test("knows when a side is over", () => {
    expect(stepDeck(side, at(1, 239_000), at(2, 0))).toBe("wait");
    expect(stepDeck(side, at(2, 100_000), at(2, 100_000, false))).toBe("wait");
    expect(stepDeck(side, at(2, 239_000), at(2, 240_000, false))).toBe("over");
    expect(stepDeck(side, at(2, 239_000), { path: null, positionMs: 0, isPlaying: false, left: 0 })).toBe("over");
    expect(stepDeck(side, at(2, 239_000), at(0, 100))).toBe("over");
  });
  test("skipping its last song ends the side too, but a pause doesn't", () => {
    expect(stepDeck(side, at(2, 50_000), at(2, 0, false))).toBe("over");
    expect(stepDeck(side, at(2, 50_000), at(0, 100))).toBe("over");
    // Back to the song before it, or to the start
    expect(stepDeck(side, at(2, 50_000), at(1, 0))).toBe("wait");
    expect(stepDeck(side, at(2, 50_000), at(2, 0))).toBe("wait");
    expect(stepDeck(side, at(2, 100), at(2, 200, false))).toBe("wait");
  });
  test("a song that's on it twice doesn't end it the first time", () => {
    const twice = [side[2], side[0], side[2]];
    expect(stepDeck(twice, at(2, 239_000, true, 2), at(0, 0, true, 1))).toBe("wait");
    expect(stepDeck(twice, at(2, 239_000, true, 0), at(2, 240_000, false, 0))).toBe("over");
  });
  test("lets go when something else plays", () => {
    expect(stepDeck(side, at(1, 50_000), at(9, 0))).toBe("let-go");
    expect(stepDeck(side, null, { path: null, positionMs: 0, isPlaying: false, left: 0 })).toBe("wait");
  });
});

describe("the music map", () => {
  const facts = { favorite: false, plays: 0, last: 0 };
  const stars = starMap(rankEnergy(songs.map((t, i) => djSong({ ...t, genre: "Pop" }, { ...facts, bpm: 70 + i * 2.5 }))));
  test("slow and calm is at the bottom left, and songs without a tempo aren't there", () => {
    expect(stars).toHaveLength(40);
    expect(stars[0].x).toBeLessThan(0.1);
    expect(stars[0].y).toBeLessThan(0.1);
    expect(stars[39].x).toBeGreaterThan(0.9);
    expect(starMap([djSong(track(1), facts)])).toEqual([]);
  });
  test("a line gives songs in its direction, each once", () => {
    const line = [{ x: 0.05, y: 0.05 }, { x: 0.95, y: 0.95 }];
    const up = songsAlong(stars, line, 1.6);
    const tempos = up.map((s) => s.song.bpm!);
    expect(up.length).toBeGreaterThan(8);
    expect(new Set(up.map((s) => s.song.name)).size).toBe(up.length);
    expect(tempos[tempos.length - 1]).toBeGreaterThan(tempos[0] + 50);
    const down = songsAlong(stars, [...line].reverse(), 1.6).map((s) => s.song.bpm!);
    expect(down[0]).toBeGreaterThan(down[down.length - 1]);
    // Far away from every star
    expect(songsAlong(stars, [{ x: 0.9, y: 0.02 }, { x: 1, y: 0.02 }], 1.6)).toEqual([]);
  });
  test("of two songs that are about as near, the one in a fitting key comes", () => {
    const star = (title: string, key: number | null, x: number) => ({ song: { ...stars[0].song, name: title, artist: title, key, track: track(1, { title }) }, x, y: 0.5 });
    const some = [star("first", 7, 0.1), star("clash", 1, 0.5), star("fits", 7, 0.51), star("last", 7, 0.9)];
    expect(songsAlong(some, [{ x: 0.1, y: 0.5 }, { x: 0.9, y: 0.5 }], 0.5).map((s) => s.song.name)).toEqual(["first", "fits", "clash", "last"]);
  });
  test("points are spread evenly, and the nearest star is found", () => {
    expect(evenly([{ x: 0, y: 0 }, { x: 0.1, y: 0 }, { x: 1, y: 0 }], 3, 1).map((p) => p.x)).toEqual([0, 0.5, 1]);
    expect(starAt(stars, stars[12], 1.6)).toBe(stars[12]);
    expect(starAt(stars, { x: 0.9, y: 0.1 }, 1.6)).toBeNull();
  });
});

describe("a loved tape", () => {
  const song = { path: "/a.mp3", title: "A", artist: "B", album: "", durationMs: 200_000 };
  const tape = (heard: number, sides: [typeof song[], typeof song[]] = [[song], [song]]) => ({ ...newTape(1, "t"), heard, sides });

  test("wears in after 5, 15 and 40 times through, and a time has as many sides as the tape", () => {
    expect([9, 10, 29, 30, 79, 80].map((heard) => wearOf(tape(heard)))).toEqual([0, 1, 1, 2, 2, 3]);
    expect([4, 5].map((heard) => wearOf(tape(heard, [[song], []])))).toEqual([0, 1]);
    expect(wearOf(newTape(1, "t"))).toBe(0);
  });

  test("is remembered here, and new for whoever gets it", () => {
    expect(readTapes(JSON.parse(JSON.stringify([tape(31)])))[0].heard).toBe(31);
    expect(readTapes([{ ...tape(1), heard: "many" }])[0].heard).toBe(undefined);
    expect(tapeFile(tape(31))).not.toContain("heard");
    expect(readTapeFile(tapeFile(tape(31)), 1, "n").heard).toBe(undefined);
  });
});
