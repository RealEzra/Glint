import { expect, test } from "bun:test";
import type { LocalTrack } from "../src/lib/local/types";
import { newTape, readTapeFile, readTapes, sideMs, tapeFile } from "../src/lib/tape/mixtape";
import { SideRecording } from "../src/lib/tape/recording";

const song = (title: string, durationMs = 200_000) => ({ path: `/${title}.mp3`, title, artist: "A", album: "B", durationMs }) as LocalTrack;
/** Plays a part of a song, as the recorder sees it. */
function play(side: SideRecording, track: LocalTrack, from: number, to: number) {
  for (let at = from; at <= to; at += 400) if (side.hear({ track, isPlaying: true, positionMs: at })) return true;
  return false;
}
const said = (side: SideRecording) => side.songs.map((s) => [s.title, s.fromMs, s.toMs]);

test("a whole song is only its name, and a skipped one ends where someone had enough", () => {
  const side = new SideRecording([], 1_860_000);
  play(side, song("a"), 300, 199_500);
  play(side, song("b"), 100, 60_100);
  play(side, song("c"), 30_000, 90_000);
  expect(said(side)).toEqual([["a", undefined, undefined], ["b", undefined, 60_100], ["c", 30_000, 90_000]]);
  expect(Math.round(sideMs(side.songs) / 1000)).toBe(320);
});

test("looking for a song isn't on the tape, pausing stops it, and a jump makes a new piece", () => {
  const side = new SideRecording([], 1_860_000);
  play(side, song("x"), 0, 2000);
  play(side, song("a"), 0, 20_000);
  side.hear({ track: song("a"), isPlaying: false, positionMs: 20_000 });
  play(side, song("a"), 20_000, 40_000);
  play(side, song("a"), 100_000, 120_000);
  expect(said(side)).toEqual([["a", undefined, 40_000], ["a", 100_000, 120_000]]);
});

test("the tape runs out in the middle of a song", () => {
  const side = new SideRecording([], 250_000);
  play(side, song("a"), 0, 199_600);
  expect(play(side, song("b"), 0, 199_600)).toBe(true);
  expect(said(side)).toEqual([["a", undefined, undefined], ["b", undefined, 50_000]]);
  expect(sideMs(side.songs)).toBe(250_000);
});

test("where songs begin and end is kept, also in a file for someone else", () => {
  const side = new SideRecording([], 1_860_000);
  play(side, song("c"), 30_000, 90_000);
  const tape = { ...newTape(5, "t"), label: "Live", sides: [side.songs, []] as ReturnType<typeof newTape>["sides"] };
  expect(readTapes(JSON.parse(JSON.stringify([tape])))).toEqual([tape]);
  expect(readTapeFile(tapeFile(tape), 1, "u").sides[0][0]).toMatchObject({ title: "c", fromMs: 30_000, toMs: 90_000 });
  // Nonsense is a whole song
  const [read] = readTapes([{ ...tape, sides: [[{ ...side.songs[0], fromMs: 90_000, toMs: 3 }], []] }]);
  expect(read.sides[0][0]).toEqual({ path: "/c.mp3", title: "c", artist: "A", album: "B", durationMs: 200_000 });
});
