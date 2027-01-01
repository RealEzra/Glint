/** Keeping what played in a Jam, with the real stores. The Jam's own state is set by hand. */
import { afterAll, afterEach, beforeAll, beforeEach, expect, setSystemTime, test } from "bun:test";
import type { LocalTrack } from "../src/lib/local/types";
import { forgetModules } from "./freshModules";

let played: typeof import("../src/store/jamPlayedStore");
let jam: typeof import("../src/store/jamStore")["useJamStore"];
let player: typeof import("../src/store/playerStore")["usePlayerStore"];
const kept = new Map<string, string>();
const real = { window: globalThis.window, localStorage: globalThis.localStorage };
let stop: () => void = () => {};

beforeAll(async () => {
  forgetModules();
  Object.assign(globalThis, {
    localStorage: { getItem: (k: string) => kept.get(k) ?? null, setItem: (k: string, v: string) => void kept.set(k, v), removeItem: (k: string) => void kept.delete(k) },
    window: { location: { search: "", href: "http://localhost/" }, addEventListener() {}, removeEventListener() {}, setTimeout, clearTimeout },
  });
  played = await import("../src/store/jamPlayedStore");
  jam = (await import("../src/store/jamStore")).useJamStore;
  player = (await import("../src/store/playerStore")).usePlayerStore;
});
afterAll(() => {
  Object.assign(globalThis, real);
  forgetModules();
});
let time = Date.UTC(2026, 11, 31, 20);
const pass = (seconds: number) => setSystemTime((time += seconds * 1000));
beforeEach(() => {
  pass(0);
  played.useJamPlayed.getState().forget();
  jam.setState({ code: "ABCD2345", phase: "on", now: null });
  stop = played.notePlayedSongs();
});
afterEach(() => {
  stop();
  jam.setState({ phase: "off", code: null, now: null });
  setSystemTime();
});

const song = (title: string, id = title.length, durationMs = 200_000) => ({ id, by: 1, byName: "Ben", title, artist: "Someone", album: "", durationMs });
const play = (title: string, id?: number, durationMs?: number) => jam.setState({ now: { song: song(title, id, durationMs), playing: true, positionMs: 0, at: 0 } });
const titles = () => played.useJamPlayed.getState().songs.map((s) => s.title);

test("notes what played, each song once and in order, without the skipped ones", () => {
  play("One", 1);
  expect(titles()).toEqual(["One"]);
  pass(120);
  play("Skipped", 2);
  pass(5);
  play("Two", 3);
  // Paused time doesn't count
  jam.setState({ now: { song: song("Two", 3), playing: false, positionMs: 0, at: 0 } });
  pass(300);
  play("Three", 4);
  pass(60);
  play("One", 5);
  pass(2);
  // A short one counts sooner, and the last one only when it was heard
  play("Jingle", 6, 10_000);
  pass(6);
  play("Last", 7);
  pass(3);
  jam.setState({ phase: "off", code: null, now: null });
  expect(titles()).toEqual(["One", "Three", "Jingle"]);
  expect(JSON.stringify(played.useJamPlayed.getState().songs)).not.toContain("Ben");
});

test("goes on after a lost connection or a reload, and starts over with another Jam", () => {
  play("One", 1);
  pass(60);
  jam.setState({ phase: "reconnecting" });
  jam.setState({ phase: "on" });
  play("Two", 2);
  stop();
  // The page was reloaded in the middle of a song that had only just begun
  expect(played.readPlayed(JSON.parse(kept.get("glint_jam_played")!)).songs.map((s) => s.title)).toEqual(["One"]);
  stop = played.notePlayedSongs();
  pass(30);
  play("Three", 3);
  pass(30);
  expect(titles()).toEqual(["One", "Two", "Three"]);
  jam.setState({ phase: "off", code: null, now: null });
  // Only trying to join another one keeps the list
  jam.setState({ phase: "joining", code: "WXYZ2345" });
  expect(titles()).toHaveLength(3);
  jam.setState({ phase: "on" });
  play("Other", 1);
  expect(titles()).toEqual(["Other"]);
  played.useJamPlayed.getState().forget();
  expect(kept.has("glint_jam_played")).toBe(false);
});

test("finds the copies someone has, also from their music server", () => {
  const file = { ...song("One"), path: "C:/One.mp3" } as unknown as LocalTrack;
  const server = { ...song("Two"), path: "server:two" } as unknown as LocalTrack;
  play("One", 1);
  pass(60);
  play("Two", 2);
  player.setState({ localPlaying: () => server });
  jam.setState({ follow: { songId: 2, has: "yes", source: "server", following: "jam" } });
  pass(60);
  play("Three (feat. Someone Else)", 3);
  pass(60);
  const { have, rest } = played.sortPlayed(played.useJamPlayed.getState().songs, [file]);
  expect(have.map((t) => t.path)).toEqual(["C:/One.mp3", "server:two"]);
  expect(played.playedAsText(rest)).toBe("Someone - Three (feat. Someone Else)");
  expect(played.playedAsText([{ ...song("Alone"), artist: "" }])).toBe("Alone");
});

test("a damaged list is left alone", () => {
  for (const bad of [null, "x", {}, { code: 1, startedAt: 1, songs: [] }, { code: "A", startedAt: 1, songs: "x" }, { code: "A", startedAt: 1, songs: [null, { title: "" }] }]) {
    expect(played.readPlayed(bad).songs).toEqual([]);
  }
  const read = played.readPlayed({ code: "A", startedAt: 1, songs: [{ ...song("One"), copy: "x", cover: "https://example.com/x.png" }] });
  expect(read.songs).toEqual([{ title: "One", artist: "Someone", album: "", durationMs: 200_000 }]);
});
