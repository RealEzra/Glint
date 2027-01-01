/** Song requests and lights on a paired phone. What a phone may do is checked in src-tauri/src/host_remote.rs. */
import { afterAll, beforeAll, beforeEach, expect, test } from "bun:test";
import type { LocalTrack } from "../src/lib/local/types";
import type { SongRequest } from "../src/lib/stream/requests";
import { forgetModules } from "./freshModules";

let phone: typeof import("../src/lib/stream/phoneRequests");
let host: typeof import("../src/lib/companion/hostRemote");
let stream: typeof import("../src/store/streamStore")["useStreamStore"];
let player: typeof import("../src/store/playerStore")["usePlayerStore"];
const real = { fetch: globalThis.fetch, window: globalThis.window };
let sent: unknown[] = [];
let answer: () => Response | Promise<Response>;

beforeAll(async () => {
  forgetModules();
  Object.assign(globalThis, { window: { location: { search: "", href: "http://192.168.1.2:4190/" }, addEventListener() {}, removeEventListener() {}, setTimeout, clearTimeout } });
  phone = await import("../src/lib/stream/phoneRequests");
  host = await import("../src/lib/companion/hostRemote");
  stream = (await import("../src/store/streamStore")).useStreamStore;
  player = (await import("../src/store/playerStore")).usePlayerStore;
});
afterAll(() => {
  Object.assign(globalThis, real);
  forgetModules();
});
beforeEach(() => {
  sent = [];
  globalThis.fetch = (async (_url: string, init?: RequestInit) => {
    sent.push(init?.body ? JSON.parse(String(init.body)) : "look");
    return answer();
  }) as unknown as typeof fetch;
  host.useHostRemote.setState({ requests: null, lights: null, busy: false, error: "" });
});

const track = (title: string, artist = "Someone"): LocalTrack => ({ path: `C:/Private/${title}.mp3`, title, artist, album: "", durationMs: 1000 });
const request = (title: string, state: SongRequest["state"], artist?: string): SongRequest => ({ id: title, user: "Bob", track: track(title, artist), state });
const json = (body: object, status = 200) => new Response(JSON.stringify(body), { status });

test("a phone gets the requests to approve first, and never where the files are", () => {
  stream.setState({ requests: [request("Now", "playing"), request("Next", "waiting"), request("Asked", "asking", "Unknown Artist")] });
  player.setState({ localActive: true });
  const shown = phone.phoneRequests();
  expect(shown.items.map((r) => [r.title, r.artist, r.state])).toEqual([["Asked", "", "asking"], ["Now", "Someone", "playing"], ["Next", "Someone", "waiting"]]);
  expect(JSON.stringify(shown)).not.toContain("Private");
  expect(shown.problem).toBe("");
  player.setState({ localActive: false });
  expect(phone.phoneRequests().problem).toContain("library");
});

test("a phone turns requests down, and hears why one can't be accepted", async () => {
  stream.setState({ requests: [request("One", "asking"), request("Two", "asking")] });
  player.setState({ localActive: false });
  await phone.answerPhoneRequest("One", false);
  expect(stream.getState().requests.map((r) => r.id)).toEqual(["Two"]);
  expect(phone.answerPhoneRequest("Two", true)).rejects.toThrow("library");
  expect(phone.answerPhoneRequest("One", true)).rejects.toThrow("gone already");
  expect(stream.getState().requests).toHaveLength(1);
});

test("the page only shows what this phone may do", async () => {
  answer = () => json({ ok: true, requests: null, lights: { on: false } });
  const stop = host.followHost();
  await Bun.sleep(10);
  expect(host.useHostRemote.getState()).toMatchObject({ requests: null, lights: { on: false } });
  answer = () => json({ ok: true, requests: null, lights: { on: true } });
  await host.useHostRemote.getState().act({ type: "lights", on: true });
  expect(host.useHostRemote.getState()).toMatchObject({ lights: { on: true }, busy: false, error: "" });
  answer = () => json({ ok: false, error: "This device isn't allowed to do that." }, 403);
  await host.useHostRemote.getState().act({ type: "answer", id: "a", accept: true });
  expect(host.useHostRemote.getState()).toMatchObject({ lights: { on: true }, busy: false, error: "This device isn't allowed to do that." });
  expect(sent).toEqual(["look", { type: "lights", on: true }, { type: "answer", id: "a", accept: true }]);
  stop();
});

test("a look from before someone tapped doesn't undo it", async () => {
  let old: (r: Response) => void = () => {};
  answer = () => new Promise((done) => (old = done));
  const stop = host.followHost();
  answer = () => json({ ok: true, requests: null, lights: { on: true } });
  await host.useHostRemote.getState().act({ type: "lights", on: true });
  old(json({ ok: true, requests: null, lights: { on: false } }));
  await Bun.sleep(10);
  expect(host.useHostRemote.getState().lights).toEqual({ on: true });
  stop();
});
