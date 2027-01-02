import { afterAll, beforeAll, expect, test } from "bun:test";
import { appOf, playingApp, seenApps, splitPlays } from "../src/lib/history/countedApps";
import type { ListeningRecord } from "../src/lib/history/types";
import { fakeHistory } from "./fakeHistory";
import { forgetModules } from "./freshModules";

const play = (playedAt: number, source?: string): ListeningRecord => ({ trackId: `t${playedAt}`, name: `Song ${playedAt}`, artist: "A", durationMs: 200_000, listenedMs: 60_000, playedAt, ...(source && { source }) });

const { stores, globals } = fakeHistory();
const saved = new Map<string, string>();
const real = new Map<string, PropertyDescriptor | undefined>();
let store: typeof import("../src/store/extrasStore").useExtrasStore;
let appCounts: typeof import("../src/store/extrasStore").appCounts;
beforeAll(async () => {
  forgetModules();
  const window = Object.assign(new EventTarget(), {
    setTimeout, clearTimeout, setInterval, clearInterval,
    matchMedia: () => ({ matches: false, addEventListener: () => {} }),
    location: { search: "", hash: "", pathname: "/", hostname: "localhost", href: "http://localhost/" },
  });
  const localStorage = { getItem: (k: string) => saved.get(k) ?? null, setItem: (k: string, v: string) => void saved.set(k, v), removeItem: (k: string) => void saved.delete(k) };
  for (const [key, value] of Object.entries({ ...globals, window, localStorage })) {
    real.set(key, Object.getOwnPropertyDescriptor(globalThis, key));
    Object.defineProperty(globalThis, key, { value, configurable: true, writable: true });
  }
  ({ useExtrasStore: store, appCounts } = await import("../src/store/extrasStore"));
});
afterAll(() => {
  forgetModules();
  for (const [key, old] of real) {
    if (old) Object.defineProperty(globalThis, key, old);
    else delete (globalThis as Record<string, unknown>)[key];
  }
});

const times = (plays: ListeningRecord[]) => plays.map((p) => p.playedAt);
const settle = () => new Promise((done) => setTimeout(done, 20));

test("one Soloist speaker is the same app as another, and nothing playing is no app", () => {
  expect(appOf("Soloist (Kitchen)")).toBe("Spotify Soloist");
  expect(appOf(" ")).toBeUndefined();
  expect(playingApp("Waiting for media...")).toBeUndefined();
  expect(playingApp("Chrome")).toBe("Chrome");
});

test("lists every app, also ones that are off or only just playing", () => {
  const plays = [play(1, "Chrome"), play(2, "Spotify"), play(3, "Spotify"), play(4), play(5, "Soloist (Desk)")];
  expect(seenApps(plays, ["Chrome", "VLC"], "TIDAL")).toEqual([
    { name: "Spotify", plays: 2, counts: true },
    { name: "Chrome", plays: 1, counts: false },
    { name: "Spotify Soloist", plays: 1, counts: true },
    { name: "TIDAL", plays: 0, counts: true },
    { name: "VLC", plays: 0, counts: false },
  ]);
  // Plays from before Glint kept the app always count
  expect(times(splitPlays(plays, ["Chrome"]).counted)).toEqual([2, 3, 4, 5]);
});

test("an app that's off leaves Stats but its plays stay saved, and come back", async () => {
  for (const p of [play(1, "Chrome"), play(2, "Spotify"), play(3, "Chrome")]) stores.plays.set(p.playedAt, p);
  await store.getState().loadHistory();
  expect(appCounts("Chrome")).toBe(true);
  store.getState().setAppCounts("Chrome", false);
  expect(appCounts("Chrome")).toBe(false);
  expect(times(store.getState().listeningHistory)).toEqual([2]);
  expect(stores.plays.size).toBe(3);
  expect(JSON.parse(saved.get("glint_ignored_apps_v1")!)).toEqual(["Chrome"]);
  // Also after a restart and a restore
  await store.getState().loadHistory();
  expect(times(store.getState().listeningHistory)).toEqual([2]);
  await store.getState().restore({ notes: {}, pinned: [], plays: [play(4, "Chrome"), play(5, "Spotify")] });
  expect([times(store.getState().listeningHistory), times(store.getState().leftOutPlays)]).toEqual([[2, 5], [1, 3, 4]]);
  store.getState().setAppCounts("Chrome", true);
  expect(times(store.getState().listeningHistory)).toEqual([1, 2, 3, 4, 5]);
  expect(saved.has("glint_ignored_apps_v1")).toBe(false);
});

test("a removed play stays gone while its song plays on, and Undo brings it back", async () => {
  stores.plays.clear();
  store.setState({ listeningHistory: [], leftOutPlays: [] });
  for (const p of [play(1), play(2)]) store.getState().recordPlay(p);
  await settle();
  const undo = store.getState().removePlay(play(2));
  // The meter saves a running play again every few seconds
  store.getState().recordPlay({ ...play(2), listenedMs: 90_000 });
  await settle();
  expect([times(store.getState().listeningHistory), [...stores.plays.keys()]]).toEqual([[1], [1]]);
  undo();
  await settle();
  expect([times(store.getState().listeningHistory), [...stores.plays.keys()]]).toEqual([[1, 2], [1, 2]]);
  store.getState().recordPlay({ ...play(2), listenedMs: 90_000 });
  expect(store.getState().listeningHistory[1].listenedMs).toBe(90_000);
  await settle();
});

test("a play from a clock that was ahead doesn't make the running one count many times", () => {
  const p = (playedAt: number, listenedMs = 30_000) => ({ trackId: `t${playedAt}`, name: "n", artist: "a", durationMs: 200_000, listenedMs, playedAt });
  store.setState({ listeningHistory: [p(1), p(900)], leftOutPlays: [], ignoredApps: [] });
  for (const ms of [30_000, 45_000, 60_000]) store.getState().recordPlay(p(50, ms));
  expect(store.getState().listeningHistory.map((x) => [x.playedAt, x.listenedMs])).toEqual([[1, 30_000], [50, 60_000], [900, 30_000]]);
});
