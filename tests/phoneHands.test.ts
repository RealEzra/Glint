/** A phone as the effects pad, on the computer's side. What a phone may do is checked in src-tauri/src/host_remote.rs. */
import { afterAll, beforeAll, beforeEach, expect, setSystemTime, test } from "bun:test";
import type { Hands } from "../src/lib/companion/protocol";
import { forgetModules } from "./freshModules";

let pad: typeof import("../src/lib/effects/phoneHands");
let effects: typeof import("../src/store/effectsStore")["useEffectsStore"];
let studio: typeof import("../src/lib/studio/studioStore")["useStudioStore"];
let player: typeof import("../src/store/playerStore")["usePlayerStore"];
const real = { window: globalThis.window, setTimeout: globalThis.setTimeout, clearTimeout: globalThis.clearTimeout };
let did: unknown[] = [];
let board: Record<string, unknown> & { shown: object | null; ready: boolean; onPhone: boolean; inStudio: boolean };
let now = 1_800_000_000_000;
let timers: { at: number; then: () => void }[] = [];

/** Time goes on, and everything that waited for it happens. */
function pass(ms: number) {
  const until = now + ms;
  for (;;) {
    const next = timers.sort((a, b) => a.at - b.at)[0];
    if (!next || next.at > until) break;
    timers.shift();
    now = Math.max(now, next.at);
    setSystemTime(now);
    next.then();
  }
  now = until;
  setSystemTime(now);
}

beforeAll(async () => {
  forgetModules();
  Object.assign(globalThis, { window: { __TAURI_INTERNALS__: { metadata: { currentWindow: { label: "main" }, currentWebview: { label: "main", windowLabel: "main" } } }, location: { search: "" }, addEventListener() {}, removeEventListener() {} } });
  pad = await import("../src/lib/effects/phoneHands");
  effects = (await import("../src/store/effectsStore")).useEffectsStore;
  studio = (await import("../src/lib/studio/studioStore")).useStudioStore;
  player = (await import("../src/store/playerStore")).usePlayerStore;
  Object.assign(globalThis, {
    setTimeout: (then: () => void, ms = 0) => {
      const timer = { at: now + ms, then };
      timers.push(timer);
      return timer;
    },
    clearTimeout: (timer: (typeof timers)[number]) => (timers = timers.filter((t) => t !== timer)),
  });
});
afterAll(() => {
  Object.assign(globalThis, real);
  setSystemTime();
  forgetModules();
});
beforeEach(() => {
  pass(120_000);
  did = [];
  board = {
    shown: null, ready: false, onPhone: false, inStudio: false, beatMs: 400,
    press: (n: number, o: { repeat: boolean }) => did.push(["press", n, o.repeat]),
    release: (n: number) => did.push(["release", n]),
    forget: () => {
      did.push("forget");
      Object.assign(board, { shown: null, ready: false });
    },
    cut: async () => Object.assign(board, { shown: { shapes: [[0, 0.5, 1]], words: [{ pad: 0, text: "Hello" }] }, ready: true }).shown,
  };
  player.setState({ localActive: true, isPlaying: true, pads: () => board as never, localPlaying: () => null, setEffects() {}, holdEffect() {} });
  effects.getState().reset();
  studio.getState().change({ padsRepeat: false });
});

const hands = (held: Partial<Hands> = {}): Hands => ({ touch: null, build: false, pad: null, ...held });
const filter = () => effects.getState().effects.filter;

test("a finger moves the filter and the echo, and everything is as before when it's gone", () => {
  effects.getState().setEffects({ filter: 0.2, reverb: 0.3 });
  expect(pad.phoneHands("a", hands({ touch: { x: -50, y: 40 } }))).toMatchObject({ works: true, up: "echo", buildMs: 3200, pads: null });
  expect(effects.getState().effects).toMatchObject({ filter: -0.5, echo: 0.4, reverb: 0.3 });
  pad.phoneHands("a", hands({ touch: { x: 3, y: 0 } }));
  expect(filter()).toBe(0);
  pad.phoneHands("a", hands());
  expect(effects.getState().effects).toMatchObject({ filter: 0.2, echo: 0, reverb: 0.3 });
});

test("a phone that goes quiet lets go by itself after a second", () => {
  pad.phoneHands("a", hands({ touch: { x: 80, y: 90 }, build: true }));
  expect([effects.getState().held, filter()]).toEqual(["build-up", 0.8]);
  pass(700);
  pad.phoneHands("a", hands({ touch: { x: 80, y: 90 }, build: true }));
  pass(900);
  expect([effects.getState().held, filter()]).toEqual(["build-up", 0.8]);
  pass(150);
  expect([effects.getState().held, filter()]).toEqual([null, 0]);
  // It was only the Wi-Fi, and the finger is still there
  pad.phoneHands("a", hands({ touch: { x: 80, y: 90 }, build: true }));
  expect([effects.getState().held, filter()]).toEqual(["build-up", 0.8]);
});

test("with two phones the newest finger counts, and Build-up ends with the last one", () => {
  pad.phoneHands("a", hands({ touch: { x: -50, y: 0 }, build: true }));
  pass(10);
  pad.phoneHands("b", hands({ touch: { x: 50, y: 0 }, build: true }));
  pass(10);
  pad.phoneHands("a", hands({ touch: { x: -70, y: 0 } }));
  expect([effects.getState().held, filter()]).toEqual(["build-up", 0.5]);
  pad.phoneHands("b", hands());
  expect([effects.getState().held, filter()]).toEqual([null, -0.7]);
  pad.phoneHands("a", hands());
  expect(filter()).toBe(0);
});

test("the Car Thing's dial only moves the filter, and its press holds a loop until it's let go or quiet", () => {
  const { setEffects } = effects.getState();
  setEffects({ echo: 0.4 });
  let opened = 0;
  player.setState({ openSoundRack: () => (opened++, true) });
  const dial = (x: number | null, loop: boolean) => pad.phoneHands("car", { touch: x === null ? null : { x, y: null }, build: false, loop, pad: null });
  dial(null, false);
  dial(-30, true);
  // Only once, as the song is opened again for it
  expect(opened).toBe(1);
  expect(effects.getState()).toMatchObject({ held: "loop", effects: { filter: -0.3, echo: 0.4 } });
  dial(-40, false);
  expect(effects.getState()).toMatchObject({ held: null, effects: { filter: -0.4, echo: 0.4 } });
  dial(-40, true);
  pass(1100);
  expect(effects.getState()).toMatchObject({ held: null, effects: { filter: 0, echo: 0.4 } });
  setEffects({ echo: 0 });
});

test("each press of a pad plays once, also when only its end arrives", () => {
  const tap = (n: number, tap: number, down: boolean) => pad.phoneHands("taps", hands({ pad: { pad: n, tap, down } }));
  tap(3, 100, true);
  tap(3, 100, true);
  tap(3, 100, false);
  tap(5, 101, false);
  // An old message that was on its way for long
  tap(3, 100, true);
  expect(did).toEqual([["press", 3, false], ["press", 5, false]]);
  // Also when the phone was away in between
  pass(120_000);
  tap(5, 101, false);
  expect(did).toHaveLength(2);
});

test("a repeating pad goes around until the finger is gone, or the phone is", () => {
  studio.getState().change({ padsRepeat: true });
  const tap = (tap: number, down: boolean) => pad.phoneHands("loops", hands({ pad: { pad: 2, tap, down } }));
  tap(1, true);
  tap(1, false);
  // Too quick to go around
  tap(2, false);
  tap(3, true);
  expect(did).toEqual([["press", 2, true], ["release", 2], ["press", 2, false], ["press", 2, true]]);
  pass(1100);
  expect(did.at(-1)).toEqual(["release", 2]);
});

test("pads that a phone cut leave memory once it has left, unless the Studio shows them", async () => {
  expect(pad.cutForPhones().cutting).toBe(true);
  await Promise.resolve().then(() => Promise.resolve()).then(() => Promise.resolve());
  const answer = pad.phoneHands("a", hands());
  expect(answer).toMatchObject({ cutting: false, problem: "", pads: [{ bars: "059", says: "Hello" }] });
  pass(50_000);
  expect(did).toEqual([]);
  pass(20_000);
  expect(did).toEqual(["forget"]);
  expect(board.onPhone).toBe(false);

  did = [];
  board.inStudio = true;
  pad.phoneHands("a", hands());
  pad.cutForPhones();
  await Promise.resolve().then(() => Promise.resolve()).then(() => Promise.resolve());
  pass(70_000);
  expect(did).toEqual([]);
});

test("nothing happens while another app plays", () => {
  pad.phoneHands("a", hands({ touch: { x: 80, y: 0 }, build: true }));
  player.setState({ localActive: false });
  expect(pad.phoneHands("a", hands({ touch: { x: 80, y: 0 }, build: true }))).toMatchObject({ works: false, pads: null });
  expect([effects.getState().held, filter()]).toEqual([null, 0]);
});
