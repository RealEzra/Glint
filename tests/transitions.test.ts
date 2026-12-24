import { expect, test } from "bun:test";
import { crossfadeSeconds, crossfadeVolumes, followsOnAlbum, readCrossfade } from "../src/lib/local/transitions";
import type { LocalTrack } from "../src/lib/local/types";

const song = (n: number, patch: Partial<LocalTrack> = {}): LocalTrack =>
  ({ path: `C:/${n}.mp3`, title: `Song ${n}`, artist: "A", album: "Album", trackNumber: n, durationMs: 200_000, ...patch });
const long = (track: LocalTrack, seconds = 200) => ({ track, seconds });

test("knows which songs follow each other on an album", () => {
  expect(followsOnAlbum(song(1), song(2))).toBe(true);
  expect(followsOnAlbum(song(1), song(3))).toBe(false);
  expect(followsOnAlbum(song(2), song(1))).toBe(false);
  expect(followsOnAlbum(song(1), song(2, { album: "Other" }))).toBe(false);
  expect(followsOnAlbum(song(1, { album: "" }), song(2, { album: "" }))).toBe(false);
  expect(followsOnAlbum(song(0), song(1))).toBe(false);
  expect(followsOnAlbum(song(9, { discNumber: 1 }), song(1, { discNumber: 2 }))).toBe(true);
  // A guest on one song, and two albums with the same name
  expect(followsOnAlbum(song(1), song(2, { artist: "A feat. B" }))).toBe(true);
  expect(followsOnAlbum(song(1, { albumArtist: "A" }), song(2, { albumArtist: "B" }))).toBe(false);
});

test("blends only where it makes sense", () => {
  expect(crossfadeSeconds(6, long(song(1)), long(song(5)))).toBe(6);
  expect(crossfadeSeconds(0, long(song(1)), long(song(5)))).toBe(0);
  expect(crossfadeSeconds(6, long(song(1)), long(song(2)))).toBe(0);
  expect(crossfadeSeconds(6, long(song(1)), long(song(1)))).toBe(0);
  expect(crossfadeSeconds(12, long(song(1)), long(song(5), 9))).toBe(3);
  expect(crossfadeSeconds(12, long(song(1), 1), long(song(5)))).toBe(0);
  expect(crossfadeSeconds(6, long(song(1), NaN), long(song(5)))).toBe(0);
});

test("the volumes add up to the same loudness", () => {
  expect(crossfadeVolumes(0)).toEqual({ ending: 1, starting: 0 });
  expect(crossfadeVolumes(2).starting).toBe(1);
  for (const part of [0.1, 0.5, 0.8]) {
    const { ending, starting } = crossfadeVolumes(part);
    expect(ending ** 2 + starting ** 2).toBeCloseTo(1, 6);
  }
});

test("damaged settings turn it off", () => {
  expect([readCrossfade(5), readCrossfade(99), readCrossfade(-1), readCrossfade("5"), readCrossfade(NaN)]).toEqual([5, 12, 0, 0, 0]);
});
