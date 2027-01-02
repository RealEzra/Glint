import { expect, test } from "bun:test";
import { Naps } from "../deskthing-app/src/naps";

const MINUTE = 60_000;
/** Plays songs of five minutes one after another. */
const night = () => {
  const naps = new Naps();
  let now = 0;
  let songs = 0;
  const play = (times: number, album: (i: number) => string, shuffled = false, lasts = 5 * MINUTE) => {
    for (let i = 0; i < times; i++, now += lasts) naps.song({ id: `s${songs++}`, album: album(i), shuffled, durationMs: 5 * MINUTE }, now);
    return naps.asleep;
  };
  return { naps, play };
};
const same = () => "Album";
const other = (i: number) => `Album ${i}`;

test("Luna sleeps on the cover after an album that nobody touched the Car Thing for", () => {
  const { naps, play } = night();
  expect(play(6, same)).toBeNull();
  expect(play(1, other)).toBe("luna");
  // She stays through other music, until someone comes
  expect(play(3, other)).toBe("luna");
  naps.touched();
  expect(naps.asleep).toBeNull();
  expect(play(6, same)).toBeNull();
});

test("a touch starts the wait again", () => {
  const { naps, play } = night();
  play(4, same);
  naps.touched();
  expect(play(6, same)).toBeNull();
  expect(play(1, same)).toBe("luna");
});

test("Quinn and Chunky come for a shuffled playlist, and Luna for an album on shuffle", () => {
  expect(night().play(7, other, true)).toBe("bunnies");
  expect(night().play(7, same, true)).toBe("luna");
  // Not for a mix that isn't shuffled, or songs without an album
  expect(night().play(12, other)).toBeNull();
  expect(night().play(12, () => "")).toBeNull();
});

test("skipping through songs, one song on repeat and a long pause aren't an album", () => {
  expect(night().play(20, same, false, 20_000)).toBeNull();
  const { naps } = night();
  const song = { id: "one", album: "Album", shuffled: false, durationMs: 5 * MINUTE };
  for (let i = 0; i < 20; i++) naps.song(song, i * 5 * MINUTE);
  for (let i = 0; i < 6; i++) naps.song({ ...song, id: `short ${i}`, durationMs: MINUTE }, i * 600 * MINUTE);
  expect(naps.song({ ...song, id: "last" }, 9000 * MINUTE)).toBeNull();
});
