import { beforeEach, expect, test } from "bun:test";
import { APPLAUSE_MS, type KaraokeAction, KaraokeNight, type KaraokeTools, MOST_SINGERS, NEXT_MS, NO_SCREEN_MS } from "../src/lib/karaoke/night";
import type { LocalTrack } from "../src/lib/local/types";

let now = 0;
let log: string[] = [];
let heard = true;
let words: boolean | null = true;
let night: KaraokeNight;

const tools: KaraokeTools = {
  hasWords: async () => words,
  play: (track) => log.push(`play ${track.title}`),
  pause: () => log.push("pause"),
  sound: ({ key, quiet }) => log.push(`sound ${key} ${quiet}`),
  restore: () => log.push("restore"),
  hears: () => heard,
  now: () => now,
};
const choose = (song: string) => ({ track: { path: song, title: song, artist: "Someone" } as LocalTrack, cover: null });
const act = (player: string | null, action: KaraokeAction, screen = false) => night.act(player, screen, action, choose);
const sing = (player: string, song: string, key = 0) => act(player, { type: "sing", song, key });
const look = (player: string | null = null) => night.look(player, true);
const order = () => look().list.map((e) => e.title);

beforeEach(async () => {
  now = 1000;
  log = [];
  heard = true;
  words = true;
  night = new KaraokeNight(tools);
  for (const name of ["Ann", "Bo", "Cy"]) await act(name, { type: "join", name });
});

test("everyone's first song comes before anyone's second", async () => {
  for (const song of ["a1", "a2", "a3"]) await sing("Ann", song);
  await sing("Bo", "b1");
  await sing("Cy", "c1");
  await sing("Bo", "b2");
  expect(order()).toEqual(["a1", "b1", "c1", "a2", "b2", "a3"]);
});

test("whoever comes late gets one turn, not all that they missed", async () => {
  for (const song of ["a1", "a2"]) await sing("Ann", song);
  await act(null, { type: "next" });
  await act(null, { type: "next" });
  look();
  night.songEnded();
  await act(null, { type: "next" });
  // Ann is about to sing the second one
  expect(look().now?.title).toBe("a2");
  await sing("Ann", "a3");
  await sing("Cy", "c1");
  await sing("Cy", "c2");
  await sing("Bo", "b1");
  expect(order()).toEqual(["c1", "b1", "a3", "c2"]);
});

test("one song goes from who's next to the applause and on to the next one", async () => {
  await expect(act("Ann", { type: "next" })).rejects.toThrow("choose a song");
  await sing("Ann", "a1", 2);
  await sing("Bo", "b1");
  expect(look().phase).toBe("lobby");
  await act("Ann", { type: "next" });
  expect(look("Ann")).toMatchObject({ phase: "next", you: 0, now: { title: "a1", singer: 0, key: 2 }, leftMs: NEXT_MS });
  now += NEXT_MS;
  expect(look().phase).toBe("singing");
  expect(log).toEqual(["sound 2 true", "play a1"]);
  look();
  night.songEnded();
  expect(look()).toMatchObject({ phase: "applause", leftMs: APPLAUSE_MS });
  await act("Bo", { type: "clap", times: 3 });
  await act("Bo", { type: "clap", times: 2 });
  // Nobody claps for themselves
  await act("Ann", { type: "clap", times: 9 });
  expect(look().claps).toEqual([0, 5, 0]);
  now += APPLAUSE_MS;
  expect(look()).toMatchObject({ phase: "next", now: { title: "b1" }, claps: [0, 0, 0] });
  await act("Bo", { type: "next" });
  look();
  night.songEnded();
  now += APPLAUSE_MS;
  expect(look()).toMatchObject({ phase: "lobby", now: null });
  // The evening is going already, so the next song doesn't wait for anyone
  await sing("Cy", "c1");
  expect(look()).toMatchObject({ phase: "next", now: { title: "c1" } });
});

test("only the singer and the TV change or end a song", async () => {
  await sing("Ann", "a1");
  await sing("Bo", "b1");
  await act(null, { type: "next" });
  await act("Bo", { type: "next" });
  expect(look().phase).toBe("next");
  await act("Ann", { type: "next" });
  look();
  log = [];
  const id = look().now!.id;
  await act("Bo", { type: "key", entry: id, key: 3 });
  await act("Bo", { type: "voice", quiet: false });
  await act("Bo", { type: "next" });
  await act("Bo", { type: "close" });
  await act("Ann", { type: "drop", entry: look().list[0].id });
  expect(log).toEqual([]);
  expect(order()).toEqual(["b1"]);
  await act("Ann", { type: "key", entry: id, key: -40 });
  await act("Ann", { type: "voice", quiet: false });
  // A TV in a browser has an address, and says that it's a screen
  await act("address 1", { type: "next" }, true);
  expect(log).toEqual(["sound -6 true", "sound -6 false", "pause"]);
  expect(look().phase).toBe("applause");
});

test("songs without words, twice the same and too many at once are refused", async () => {
  await expect(sing("Dee", "d1")).rejects.toThrow("name");
  words = false;
  await expect(sing("Ann", "a1")).rejects.toThrow("no words");
  // Nobody could be asked, so it gets a chance
  words = null;
  await sing("Ann", "a1");
  await expect(sing("Bo", "a1")).rejects.toThrow("already");
  await sing("Ann", "a2");
  await sing("Ann", "a3");
  await expect(sing("Ann", "a4")).rejects.toThrow("3 songs");
  // Two taps at the same time
  const both = await Promise.allSettled([sing("Bo", "b1"), sing("Cy", "b1")]);
  expect(both.map((r) => r.status)).toEqual(["fulfilled", "rejected"]);
});

test("a song that stays silent is passed over", async () => {
  await sing("Ann", "broken");
  await sing("Bo", "b1");
  await act(null, { type: "next" });
  await act(null, { type: "next" });
  heard = false;
  look();
  now += 9000;
  expect(look()).toMatchObject({ phase: "next", now: { title: "b1" }, problem: "Glint can't play “broken”." });
});

test("who leaves takes their songs along, and a full list makes room for who's there", async () => {
  await sing("Ann", "a1");
  await sing("Ann", "a2");
  await sing("Bo", "b1");
  await act(null, { type: "next" });
  await act("Ann", { type: "leave" });
  expect(look()).toMatchObject({ phase: "next", now: { title: "b1", singer: 0 }, list: [] });
  for (let i = 0; look().singers.length < MOST_SINGERS; i++) await act(`p${i}`, { type: "join", name: `P${i}` });
  await expect(act("late", { type: "join", name: "Late" })).rejects.toThrow("full");
  await expect(act("late", { type: "join", name: "bo" })).rejects.toThrow("already");
  for (let i = 0; i < 70; i++) {
    now += 10_000;
    look("p3");
  }
  await act("late", { type: "join", name: "Late" });
  expect(look().singers.map((s) => s.name)).toContain("P3");
  expect(look().singers).toHaveLength(MOST_SINGERS);
});

test("without a TV the night ends, and everything is as before", async () => {
  await sing("Ann", "a1");
  await act(null, { type: "next" });
  await act(null, { type: "next" });
  look();
  log = [];
  now += NO_SCREEN_MS + 1;
  night.look("Ann", false);
  expect(night.over).toBe(true);
  expect(log).toEqual(["pause", "restore"]);
});

test("who leaves during their own song is gone after it, and can come back at any time", async () => {
  const names = () => look().singers.map((s) => s.name);
  const toSong = async () => {
    await act(null, { type: "next" });
    await act(null, { type: "next" });
  };
  await sing("Ann", "a1");
  await toSong();
  await act("Ann", { type: "leave" });
  expect(names()).toContain("Ann");
  night.songEnded();
  now += APPLAUSE_MS;
  expect(names()).toEqual(["Bo", "Cy"]);
  await act("Ann", { type: "join", name: "Ann" });
  expect(names()).toEqual(["Bo", "Cy", "Ann"]);

  await sing("Ann", "a2");
  await act(null, { type: "next" });
  expect(look().phase).toBe("singing");
  await act("Ann", { type: "leave" });
  await act("Ann", { type: "join", name: "ann" });
  expect(names().filter((n) => n.toLowerCase() === "ann")).toHaveLength(1);
  expect(look("Ann").you).toBe(look().now!.singer);
});
