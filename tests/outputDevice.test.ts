import { afterAll, beforeAll, beforeEach, expect, test } from "bun:test";
import { fakeApp } from "./fakeApp";
import { forgetModules } from "./freshModules";

type Device = { kind: string; deviceId: string; label: string; groupId: string };
const device = (deviceId: string, label: string, groupId = label): Device => ({ kind: "audiooutput", deviceId, label, groupId });
const SPEAKERS = device("s1", "Speakers (Test Audio)");
const HEADSET = device("h1", "Headphones (Test Pods) (Bluetooth)");
const DAC = device("d1", "Speakers (Test DAC) (1234:abcd)");
const system = (d: Device) => device("default", `Default - ${d.label}`, d.groupId);

let devices: Device[] = [];
let asked: [string, unknown][] = [];
const saved = new Map<string, string>();
const media = Object.assign(new EventTarget(), { enumerateDevices: async () => devices });
class FakeContext {
  sinks: string[] = [];
  /** Ids that can't be used. */
  gone = "";
  async setSinkId(id: string) {
    if (id && id === this.gone) throw new Error("NotFoundError");
    this.sinks.push(id);
  }
}
let out: typeof import("../src/lib/local/outputDevice");
let outlets: typeof import("../src/lib/local/outlets");
let app: typeof import("../src/store/appStore").useAppStore;
let player: typeof import("../src/store/playerStore").usePlayerStore;
let stop = () => {};

const settle = () => new Promise((done) => setTimeout(done, 10));
const plug = async (now: Device[]) => {
  devices = now;
  media.dispatchEvent(new Event("devicechange"));
  await settle();
};
const outlet = () => {
  const context = new FakeContext();
  outlets.playThrough(context as unknown as AudioContext);
  return context;
};

let putBack = () => {};
beforeAll(() => {
  const invoke = async (command: string, args: unknown) => {
    asked.push([command, args]);
    return command === "allow_output_choice" ? true : null;
  };
  putBack = fakeApp(invoke, { AudioContext: FakeContext, navigator: { userAgent: "Windows", mediaDevices: media } }, saved);
});
const open = async () => {
  stop();
  forgetModules();
  out = await import("../src/lib/local/outputDevice");
  outlets = await import("../src/lib/local/outlets");
  app = (await import("../src/store/appStore")).useAppStore;
  player = (await import("../src/store/playerStore")).usePlayerStore;
  stop = out.followOutputs();
};
beforeEach(async () => {
  saved.clear();
  asked = [];
  devices = [system(SPEAKERS), device("communications", `Communications - ${HEADSET.label}`), SPEAKERS, HEADSET, DAC];
  await open();
});
afterAll(() => {
  stop();
  putBack();
});

test("lists each device once and knows the system's", () => {
  const { outputs, usual } = out.readOutputs(devices as MediaDeviceInfo[]);
  expect(outputs.map((o) => o.name)).toEqual(["Speakers (Test Audio)", "Headphones (Test Pods)", "Speakers (Test DAC)"]);
  expect(usual).toBe("Speakers (Test Audio)");
  // Without permission there are no names, and then there's nothing to pick
  expect(out.readOutputs([{ kind: "audiooutput", deviceId: "", label: "", groupId: "" }])).toEqual({ outputs: [], usual: null });
  // In a language that puts the word somewhere else
  expect(out.readOutputs([{ ...device("default", "Standard", "g"), kind: "audiooutput" }, { ...device("x", "Boxen", "g"), kind: "audiooutput" }]).usual).toBe("Boxen");
});

test("nothing is looked for until it's needed", async () => {
  await settle();
  expect(asked.filter(([command]) => command === "allow_output_choice")).toEqual([]);
  await out.findOutputs();
  expect(out.useOutputStore.getState()).toMatchObject({ canChoose: true, current: "Speakers (Test Audio)" });
});

test("everything Glint plays goes to the chosen device, also what comes later", async () => {
  const early = outlet();
  await out.findOutputs();
  out.chooseOutput("Headphones (Test Pods)");
  const late = outlet();
  await settle();
  expect([early.sinks, late.sinks]).toEqual([["h1"], ["h1"]]);
  // Nobody has to be told to stay where they are
  out.chooseOutput(null);
  const usual = outlet();
  await settle();
  expect([early.sinks, late.sinks, usual.sinks]).toEqual([["h1", ""], ["h1", ""], []]);
});

test("an unplugged device falls back to the system's and is used again when it's back", async () => {
  await out.findOutputs();
  out.chooseOutput("Headphones (Test Pods)");
  const context = outlet();
  await plug([system(SPEAKERS), SPEAKERS, DAC]);
  expect(context.sinks).toEqual(["h1", ""]);
  expect(out.useOutputStore.getState()).toMatchObject({ chosen: "Headphones (Test Pods)", current: "Speakers (Test Audio)" });
  // Its id can be another one now
  await plug([system(SPEAKERS), SPEAKERS, { ...HEADSET, deviceId: "h2" }]);
  expect(context.sinks).toEqual(["h1", "", "h2"]);
  // A new start remembers it
  await open();
  const next = outlet();
  await settle();
  expect(next.sinks).toEqual(["h2"]);
});

test("tries again when the browser wasn't ready for the device", async () => {
  await out.findOutputs();
  const context = outlet();
  context.gone = "d1";
  out.chooseOutput("Speakers (Test DAC)");
  await settle();
  expect(context.sinks).toEqual([]);
  context.gone = "";
  await plug(devices);
  expect(context.sinks).toEqual(["d1"]);
});

test("each device keeps its own equalizer", async () => {
  await out.findOutputs();
  const bass = [6, 5, 4, 2, 0, 0, 0, 0, 0, 0];
  app.getState().setEqualizerOn(true);
  app.getState().setEqualizerGains(bass);
  // A new device starts with what's on
  await plug([system(HEADSET), SPEAKERS, HEADSET]);
  expect(app.getState()).toMatchObject({ equalizerOn: true, equalizerGains: bass });
  app.getState().setEqualizerOn(false);
  await plug([system(SPEAKERS), SPEAKERS, HEADSET]);
  expect(app.getState()).toMatchObject({ equalizerOn: true, equalizerGains: bass });
  // Also when it was plugged in while Glint was closed
  devices = [system(HEADSET), SPEAKERS, HEADSET];
  await open();
  await settle();
  expect(app.getState().equalizerOn).toBe(false);
  out.chooseOutput("Speakers (Test Audio)");
  expect(app.getState().equalizerOn).toBe(true);
});

test("the visualizer listens where Glint's songs are, and to the system otherwise", async () => {
  await out.findOutputs();
  out.chooseOutput("Headphones (Test Pods)");
  const told = () => asked.filter(([command]) => command === "listen_to_output").map(([, args]) => (args as { name: string | null }).name);
  expect(told()).toEqual([]);
  player.setState({ localActive: true });
  player.setState({ localActive: false });
  expect(told()).toEqual(["Headphones (Test Pods) (Bluetooth)", null]);
});

test("a damaged list does no harm", async () => {
  for (const text of ["nonsense", "null", '{"chosen":5,"equalizers":{"A":{"on":"yes","gains":[1]}}}', '{"equalizers":null}']) {
    saved.set("glint_outputs_v1", text);
    await open();
    expect(out.useOutputStore.getState().chosen).toBeNull();
  }
});
