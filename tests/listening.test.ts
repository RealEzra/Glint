import { afterAll, beforeAll, beforeEach, expect, test } from "bun:test";
import { forgetModules } from "./freshModules";

/** The desktop app, which answers only when the test says so. */
let waiting: (() => void)[] = [];
let listeners = new Set<number>();
let calls: string[] = [];
let next = 0;
const invoke = (command: string, args: { eventId?: number }) => {
  if (command === "plugin:event|unlisten") return Promise.resolve(void listeners.delete(args.eventId!));
  if (!command.startsWith("plugin:")) calls.push(command);
  return new Promise((done) =>
    waiting.push(() => {
      if (command !== "plugin:event|listen") return done(null);
      listeners.add(++next);
      done(next);
    })
  );
};
const answerAll = async () => {
  for (let i = 0; i < 20; i++) {
    for (const answer of waiting.splice(0)) answer();
    await Promise.resolve();
    await new Promise((done) => setTimeout(done));
  }
};

const real = new Map<string, PropertyDescriptor | undefined>();
let store: typeof import("../src/lib/audio/systemAudioVisualizer").useAudioVisualizerStore;
beforeAll(async () => {
  forgetModules();
  const window = Object.assign(new EventTarget(), {
    setTimeout, clearTimeout, setInterval, clearInterval,
    matchMedia: () => ({ matches: false, addEventListener: () => {} }),
    location: { search: "", hash: "", pathname: "/", hostname: "localhost", href: "http://localhost/" },
    __TAURI_INTERNALS__: { invoke, transformCallback: () => 0, metadata: { currentWindow: { label: "main" }, currentWebview: { label: "main", windowLabel: "main" } } },
    __TAURI_EVENT_PLUGIN_INTERNALS__: { unregisterListener: () => {} },
  });
  const root = { classList: { toggle: () => {}, add: () => {}, remove: () => {} }, dataset: {}, style: { setProperty: () => {}, removeProperty: () => {}, getPropertyValue: () => "" } };
  const fakes = {
    window,
    document: Object.assign(new EventTarget(), { hidden: false, documentElement: root }),
    localStorage: { getItem: () => null, setItem: () => {}, removeItem: () => {} },
  };
  for (const [key, value] of Object.entries(fakes)) {
    real.set(key, Object.getOwnPropertyDescriptor(globalThis, key));
    Object.defineProperty(globalThis, key, { value, configurable: true, writable: true });
  }
  store = (await import("../src/lib/audio/systemAudioVisualizer")).useAudioVisualizerStore;
});
afterAll(() => {
  forgetModules();
  for (const [key, old] of real) {
    if (old) Object.defineProperty(globalThis, key, old);
    else delete (globalThis as Record<string, unknown>)[key];
  }
});
beforeEach(() => {
  [waiting, listeners, calls] = [[], new Set(), []];
});

test("starting twice at once listens once", async () => {
  const both = [store.getState().start(), store.getState().start()];
  await answerAll();
  await Promise.all(both);
  expect(listeners.size).toBe(3);
  expect(store.getState().active).toBe(true);
  expect(calls).toEqual(["start_audio_visualizer"]);
  store.getState().stop();
  await answerAll();
  expect(listeners.size).toBe(0);
  expect(calls.at(-1)).toBe("stop_audio_visualizer");
});

test("stopping while it starts leaves nothing on", async () => {
  // Before the app was asked to listen, and while it's still starting
  for (const answered of [0, 1, 2, 3]) {
    const start = store.getState().start();
    for (let i = 0; i < answered; i++) {
      waiting.shift()?.();
      await new Promise((done) => setTimeout(done));
    }
    store.getState().stop();
    await answerAll();
    await start;
    expect(listeners.size).toBe(0);
    expect(store.getState().active).toBe(false);
    expect(calls.at(-1) ?? "stop_audio_visualizer").toBe("stop_audio_visualizer");
  }
});
