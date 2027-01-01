import { expect, test } from "bun:test";
import { FadeOut, SLEEP_FADE_MS, sleepLeft, SONG_END_FADE_MS } from "../src/lib/local/sleepFade";

const off = { sleepEndsAt: null, sleepEndOfTrack: false };
const song = { positionMs: 190_000, durationMs: 200_000, speed: 1 };
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

test("knows how long the music still plays", () => {
  expect(sleepLeft(off, song, 0)).toBeNull();
  expect(sleepLeft({ ...off, sleepEndsAt: 5000 }, null, 2000)).toEqual({ leftMs: 3000, fadeMs: SLEEP_FADE_MS });
  const atEnd = { ...off, sleepEndOfTrack: true };
  expect(sleepLeft(atEnd, song, 0)).toEqual({ leftMs: 8500, fadeMs: SONG_END_FADE_MS });
  expect(sleepLeft(atEnd, { ...song, speed: 2 }, 0)?.leftMs).toBe(3500);
  expect(sleepLeft(atEnd, null, 0)).toBeNull();
  // Streams have no end
  expect(sleepLeft(atEnd, { ...song, durationMs: 0 }, 0)).toBeNull();
});

test("fades to silence, stays there, and brings the volume back", async () => {
  const levels: number[] = [];
  let stopped = 0;
  const fade: FadeOut = new FadeOut(() => levels.push(fade.level));
  fade.start(150, () => stopped++);
  fade.start(1, () => stopped++); // already fading
  await wait(300);
  expect(fade.level).toBe(0);
  expect(levels).toEqual([...levels].sort((a, b) => b - a));
  expect(levels.length).toBeGreaterThan(1);
  fade.stop();
  expect(fade.level).toBe(1);
  expect(stopped).toBe(1);
  fade.stop();
  expect(stopped).toBe(1);
});

test("a canceled fade restores the volume without a word, and can start again", async () => {
  let stopped = 0;
  const fade = new FadeOut(() => {});
  fade.start(200, () => stopped++);
  await wait(90);
  expect(fade.level).toBeLessThan(1);
  fade.end();
  await wait(90);
  expect(fade.level).toBe(1);
  expect(stopped).toBe(0);
  fade.start(200, () => stopped++);
  await wait(90);
  expect(fade.level).toBeLessThan(1);
  fade.end();
});
