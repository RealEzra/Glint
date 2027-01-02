import { expect, test } from "bun:test";
import { catComes, catsPick } from "../src/lib/foryou/crateCat";
import type { CrateAlbum } from "../src/lib/foryou/crates";
import type { DjSong } from "../src/lib/foryou/smartDj";

const album = (name: string, songs = 3) => ({ key: name, title: name, artist: "A", year: null, tracks: Array.from({ length: songs }, (_, i) => ({ path: `${name}/${i}` })) }) as unknown as CrateAlbum;
const song = (key: number, bpm: number, energy: number) => ({ key, bpm, energy }) as DjSong;
const crate = Array.from({ length: 20 }, (_, i) => album(`album${i}`));

test("Luna comes for people who petted her, and now and then for everyone", () => {
  expect(catComes(true, 0.99)).toBe(true);
  expect(catComes(false, 0.05)).toBe(true);
  expect(catComes(false, 0.5)).toBe(false);
});

test("she picks the song that goes with what plays, a few records further on", () => {
  const known = new Map([["album1/0", song(3, 120, 0.7)], ["album4/0", song(9, 90, 0.2)], ["album6/2", song(3, 121, 0.68)], ["album15/0", song(3, 120, 0.7)]]);
  const pick = (at: number) => catsPick(crate, at, song(3, 120, 0.7), (path) => known.get(path), 0);
  // The one right next to it is too close, and the one far back too deep in the crate
  expect(pick(0)).toEqual({ album: 6, song: 2 });
  expect(pick(8)).toEqual({ album: 15, song: 0 });
});

test("without music it's any record, and there are always two to lie between", () => {
  const any = (albums: CrateAlbum[], at: number, roll: number) => catsPick(albums, at, null, () => undefined, roll)?.album ?? null;
  expect([any(crate, 0, 0), any(crate, 0, 0.999)]).toEqual([2, 9]);
  expect(any(crate.slice(0, 2), 0, 0.5)).toBe(1);
  expect(any(crate.slice(0, 1), 0, 0.5)).toBe(null);
  expect(any(crate, 19, 0.5)).toBe(null);
});
