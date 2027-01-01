import { afterAll, beforeAll, expect, test } from "bun:test";
import { forgetModules } from "./freshModules";

/** The Play button in the desktop app, next to a system that has nothing to play. */
const before = { window: globalThis.window, document: globalThis.document, localStorage: globalThis.localStorage };
let player: typeof import("../src/store/playerStore").usePlayerStore;
let answer: () => Promise<unknown>;

beforeAll(async () => {
  forgetModules();
  Object.assign(globalThis, {
    window: { __TAURI_INTERNALS__: { metadata: { currentWindow: { label: "main" } }, invoke: () => answer() }, location: { search: "", hostname: "" }, addEventListener: () => {}, removeEventListener: () => {}, setInterval: () => 0, clearInterval: () => {}, setTimeout, clearTimeout },
    document: { hidden: false, addEventListener: () => {}, removeEventListener: () => {} },
    localStorage: { getItem: () => null, setItem: () => {}, removeItem: () => {} },
  });
  player = (await import("../src/store/playerStore")).usePlayerStore;
});
afterAll(() => {
  forgetModules();
  Object.assign(globalThis, before);
});

test("Play says what to do when nothing can play, and stays Play", async () => {
  answer = () => Promise.reject("No active media session");
  const shown: boolean[] = [];
  const stop = player.subscribe((s) => shown.push(s.isPlaying));
  await player.getState().togglePlay();
  stop();
  expect(shown).not.toContain(true);
  expect(player.getState().actionError).toStartWith("Nothing is playing yet.");
});

test("Play goes back when the other app doesn't answer", async () => {
  const track = { id: "a", uri: "", title: "A", artist: "B", album: "", coverUrl: null, durationMs: 1000 } as never;
  player.setState({ track, isPlaying: false });
  answer = () => Promise.reject(new Error("The app is busy"));
  const pressed = player.getState().togglePlay();
  expect(player.getState().isPlaying).toBe(true);
  await pressed;
  expect([player.getState().isPlaying, player.getState().actionError]).toEqual([false, "The app is busy"]);
});
