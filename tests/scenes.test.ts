/** Looks that remember the lights and the equalizer, with the real stores. The app with the lights is a stand-in. */
import { afterAll, beforeAll, beforeEach, expect, test } from "bun:test";
import { forgetModules } from "./freshModules";

const SCENE = { lights: { enabled: true, mode: "beat", brightness: 0.4 }, sound: { equalizerOn: true, equalizerGains: [6, 5, 4, 2, 0, 0, 0, 0, 0, 0] } } as const;
const lamp = { id: "lamp", kind: "wled", address: "192.168.1.5", name: "Lamp", on: true, brightness: 1, parts: [], used: null, status: { state: "on", message: null } };

let looks: typeof import("../src/lib/looks");
let scene: typeof import("../src/lib/scene");
let app: typeof import("../src/store/appStore")["useAppStore"];
let look: typeof import("../src/store/lookStore")["useLookStore"];
let messages: typeof import("../src/store/messageStore")["useMessageStore"];
let lights: Record<string, unknown>;
let refuse = false;
const { window: windowBefore, localStorage: storageBefore, document: documentBefore } = globalThis;

beforeAll(async () => {
  forgetModules();
  const kept = new Map<string, string>();
  const root = { style: { setProperty() {}, removeProperty() {}, getPropertyValue: () => "" }, classList: { toggle() {}, add() {}, remove() {} }, dataset: {}, setAttribute() {}, removeAttribute() {}, toggleAttribute() {} };
  Object.assign(globalThis, {
    localStorage: { getItem: (k: string) => kept.get(k) ?? null, setItem: (k: string, v: string) => void kept.set(k, v), removeItem: (k: string) => void kept.delete(k) },
    document: { documentElement: root, body: root, addEventListener() {}, removeEventListener() {}, querySelector: () => null, hidden: false },
    window: {
      location: { search: "", href: "http://localhost/" }, addEventListener() {}, removeEventListener() {}, setTimeout, clearTimeout,
      matchMedia: () => ({ matches: false, addEventListener() {}, removeEventListener() {} }),
      __TAURI_INTERNALS__: {
        metadata: { currentWindow: { label: "main" } },
        invoke: async (command: string, args: { changes: Record<string, unknown> }) => {
          if (command === "save_lights") {
            if (refuse) throw "The file is locked.";
            lights = args.changes;
          }
          return command.endsWith("lights") ? lights : null;
        },
      },
    },
  });
  looks = await import("../src/lib/looks");
  scene = await import("../src/lib/scene");
  app = (await import("../src/store/appStore")).useAppStore;
  look = (await import("../src/store/lookStore")).useLookStore;
  messages = (await import("../src/store/messageStore")).useMessageStore;
});
afterAll(() => {
  Object.assign(globalThis, { window: windowBefore, localStorage: storageBefore, document: documentBefore });
  forgetModules();
});
beforeEach(() => {
  refuse = false;
  lights = { enabled: false, mode: "calm", idle: "dim", brightness: 0.7, devices: [lamp], hears: true };
  app.getState().applyPrefs({ equalizerOn: false, equalizerGains: Array(10).fill(0), uiStyle: "material" });
});

const settle = () => new Promise((done) => setTimeout(done, 20));
const saved = () => ({ id: "a", name: "Party", settings: { ...looks.LOOK_USUAL, uiStyle: "hifi" as const }, scene: scene.readScene(SCENE) });
const last = () => messages.getState().message;

test("only what's known gets into a scene", () => {
  expect(scene.readScene(SCENE)).toEqual(SCENE as never);
  const dirty = { lights: { ...SCENE.lights, brightness: 9, devices: [lamp], token: "secret" }, sound: { equalizerOn: true, equalizerGains: ["x"], evenVolume: true }, other: 1 };
  expect(scene.readScene(dirty)).toEqual({ lights: { ...SCENE.lights, brightness: 1 }, sound: { equalizerOn: true, equalizerGains: Array(10).fill(0) } });
  for (const bad of [null, "x", {}, { lights: { enabled: true, mode: "constructor", brightness: 1 } }, { lights: { mode: "beat", brightness: 1 } }, { sound: {} }]) {
    expect(scene.readScene(bad)).toBeUndefined();
  }
  expect([SCENE, { lights: SCENE.lights }, { sound: SCENE.sound }, undefined].map((s) => scene.sceneParts(s as never))).toEqual(["lights and equalizer", "lights", "equalizer", ""]);
});

test("a scene stays with the saved look, and never gets into a link or a file", () => {
  const [kept] = looks.readSavedLooks([{ ...saved(), scene: SCENE }]);
  expect(kept.scene).toEqual(SCENE as never);
  expect(looks.lookFile(kept)).not.toMatch(/scene|equalizer|brightness/);
  // Someone could write one into a file by hand
  const file = JSON.stringify({ ...JSON.parse(looks.lookFile(kept)), scene: SCENE });
  expect(looks.parseLook(file)).not.toHaveProperty("scene");
  expect(looks.readSavedLooks([{ ...saved(), scene: undefined }])[0]).not.toHaveProperty("scene");
});

test("a preview leaves the lights and the sound alone, and using it can be undone", async () => {
  look.getState().tryLook(saved());
  await settle();
  expect([app.getState().uiStyle, app.getState().equalizerOn, lights.enabled]).toEqual(["hifi", false, false]);
  look.getState().keep();
  await settle();
  expect([app.getState().uiStyle, app.getState().equalizerOn, app.getState().equalizerGains[0]]).toEqual(["hifi", true, 6]);
  // Everything else about the lights stays
  expect(lights).toEqual({ ...SCENE.lights, idle: "dim", devices: [lamp], hears: true });
  expect(last()?.text).toContain("with its lights and equalizer");
  last()!.undo!();
  await settle();
  expect([app.getState().uiStyle, app.getState().equalizerOn, lights.enabled, lights.mode, lights.brightness]).toEqual(["material", false, false, "calm", 0.7]);
});

test("a look without a scene changes neither, and lights that aren't here are skipped", async () => {
  look.getState().use({ ...saved(), scene: undefined });
  await settle();
  expect([app.getState().uiStyle, app.getState().equalizerOn, lights.enabled]).toEqual(["hifi", false, false]);
  lights = { ...lights, devices: [] };
  look.getState().use(saved());
  await settle();
  expect([app.getState().equalizerOn, lights.enabled]).toEqual([true, false]);
  expect(last()?.text).toContain("with its equalizer");
});

test("says so when the lights couldn't change", async () => {
  refuse = true;
  look.getState().use(saved());
  await settle();
  expect(last()?.text).toContain("The file is locked.");
  expect(app.getState().uiStyle).toBe("hifi");
});
