import { type CrateAlbum, firstSample } from "@/lib/foryou/crates";
import { type DjSong, keyClash, tempoClash } from "@/lib/foryou/smartDj";

/** Now and then Luna sleeps between two records of the crate. */
const CHANCE = 1 / 12;
/** So near that someone who flips a little finds her, and never the first thing in the crate. */
const NEAREST = 2;
const FURTHEST = 9;

/** Whoever petted her before can count on her. */
export const catComes = (friends: boolean, roll: number) => friends || roll < CHANCE;

/** The record she picks when someone wakes her, and the song of it to hear. She sleeps right in front of it. */
export interface CatsPick {
  album: number;
  song: number;
}

/** The song from the next few records that goes best with what plays, or any of them when nothing does. Null without two records to lie between. */
export function catsPick(albums: readonly CrateAlbum[], at: number, playing: DjSong | null, songOf: (path: string) => DjSong | undefined, roll: number): CatsPick | null {
  const first = Math.min(at + NEAREST, albums.length - 1);
  if (first <= at) return null;
  const last = Math.min(at + FURTHEST, albums.length - 1);
  const any = first + Math.floor(roll * (last - first + 1));
  let best: CatsPick = { album: any, song: firstSample(albums[any]) };
  if (!playing) return best;
  let bestScore = Infinity;
  for (let album = first; album <= last; album++) {
    albums[album].tracks.forEach(({ path }, song) => {
      const other = songOf(path);
      if (!other) return;
      const score = keyClash(playing.key, other.key) + tempoClash(playing.bpm, other.bpm) + Math.abs(playing.energy - other.energy);
      if (score < bestScore) [best, bestScore] = [{ album, song }, score];
    });
  }
  return best;
}
