/** The gold that passes along the lights at a milestone: when it's asked for, and when it's called off. */
import { afterAll, beforeAll, beforeEach, expect, test } from "bun:test";
import { fakeApp } from "./fakeApp";

let bows: boolean[] = [];
let sinks = 0;
const rust = async (command: string, args: { on: boolean }) => {
  if (command === "set_lights_bow") bows.push(args.on);
  if (command === "set_lights_sink") sinks++;
};

let putBack: () => void;
let bowLights: typeof import("../src/lib/lights/bow").bowLights;
let sinkLights: typeof import("../src/lib/lights/bow").sinkLights;
let player: typeof import("../src/store/playerStore").usePlayerStore;
let app: typeof import("../src/store/appStore").useAppStore;
beforeAll(async () => {
  putBack = fakeApp(rust as never);
  ({ bowLights, sinkLights } = await import("../src/lib/lights/bow"));
  player = (await import("../src/store/playerStore")).usePlayerStore;
  app = (await import("../src/store/appStore")).useAppStore;
});
afterAll(() => putBack());

const play = (id: string) => player.setState({ track: { id, title: id, artist: "A", coverUrl: null, durationMs: 200_000 } as never, isPlaying: true });
beforeEach(() => {
  bows = [];
  app.setState({ surprises: true, animationPreset: "smooth" });
  play("one");
});

test("asks once, and calls it off at the next song, even one with the same cover", () => {
  bowLights();
  player.setState({ progressMs: 21_000 });
  expect(bows).toEqual([true]);
  play("two");
  play("three");
  expect(bows).toEqual([true, false]);
});

test("a song that starts after it needs nothing", () => {
  const { setTimeout: real } = globalThis;
  let over = () => {};
  globalThis.setTimeout = ((work: () => void, ms: number) => (ms === 4000 ? ((over = work), 0) : real(work, ms))) as never;
  bowLights();
  globalThis.setTimeout = real;
  over();
  play("two");
  expect(bows).toEqual([true]);
});

test("only with small surprises on, not with minimal animation, and not in the widget", () => {
  app.setState({ surprises: false });
  bowLights();
  sinkLights();
  app.setState({ surprises: true, animationPreset: "minimal" });
  sinkLights();
  bowLights();
  app.setState({ animationPreset: "smooth" });
  const { metadata } = (window as unknown as { __TAURI_INTERNALS__: { metadata: { currentWindow: { label: string } } } }).__TAURI_INTERNALS__;
  const { currentWindow } = metadata;
  metadata.currentWindow = { ...currentWindow, label: "mini" };
  bowLights();
  sinkLights();
  metadata.currentWindow = currentWindow;
  expect(bows).toEqual([]);
  expect(sinks).toBe(0);
  sinkLights();
  expect(sinks).toBe(1);
});
