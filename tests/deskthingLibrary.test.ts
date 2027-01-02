import { afterEach, expect, test } from "bun:test";
import { askHands, askLibrary, coverAddress } from "../deskthing-app/server/library";
import { type DialMove, takeDial } from "../deskthing-app/src/dial";
import { filterWords, turnFilter } from "../deskthing-app/src/filterDial";

const realFetch = globalThis.fetch;
afterEach(() => void (globalThis.fetch = realFetch));
const answers = (status: number, body: string) => {
  const asked: { url: string; body: unknown }[] = [];
  globalThis.fetch = (async (url: string, init: RequestInit) => {
    asked.push({ url, body: JSON.parse(String(init.body)) });
    return new Response(body, { status });
  }) as unknown as typeof fetch;
  return asked;
};

test("the Car Thing's requests go to Glint on the computer", async () => {
  const asked = answers(200, '{"ok":true,"total":1,"items":[]}');
  const request = { type: "browse", list: "albums", group: null, offset: 0, limit: 60 } as const;
  expect(await askLibrary("http://127.0.0.1:1", request)).toEqual({ ok: true, total: 1, items: [] });
  expect(asked).toEqual([{ url: "http://127.0.0.1:1/api/library", body: request }]);
});

test("the Car Thing says what to do when Glint can't answer", async () => {
  const error = async (status: number, body: string) => {
    answers(status, body);
    const answer = await askLibrary("", { type: "queue", offset: 0, limit: 60 });
    return answer.ok ? "" : answer.error;
  };
  expect(await error(409, '{"ok":false,"error":"There\'s nothing to play here."}')).toBe("There's nothing to play here.");
  expect(await error(401, '{"ok":false,"error":"Pair this device first"}')).toContain("Allow all devices without pairing");
  expect(await error(404, "Not found")).toContain("Update Glint");
  expect(await error(500, "<html>")).toContain("Can't reach Glint");
  globalThis.fetch = (async () => Promise.reject(new Error("ECONNREFUSED 127.0.0.1"))) as unknown as typeof fetch;
  expect(await askLibrary("", { type: "queue", offset: 0, limit: 60 })).toMatchObject({ ok: false, error: expect.not.stringContaining("ECONNREFUSED") });
});

test("the Remix view tells Glint what the dial holds, and hears only whether it works", async () => {
  const hands = { touch: { x: -40, y: null }, build: false, loop: true, pad: null };
  const asked = answers(200, '{"ok":true,"works":true,"pads":[{"bars":"123","says":""}]}');
  expect(await askHands("http://127.0.0.1:1", hands)).toEqual({ ok: true, works: true });
  expect(asked).toEqual([{ url: "http://127.0.0.1:1/api/host", body: { type: "effects", hands } }]);
  // An older Glint doesn't know the loop, and a busy one is asked again
  for (const status of [400, 403, 404]) {
    answers(status, '{"ok":false}');
    expect(await askHands("", hands)).toMatchObject({ ok: false, refused: true, error: expect.stringContaining("Update Glint") });
  }
  answers(503, '{"ok":false}');
  expect(await askHands("", hands)).not.toHaveProperty("refused");
});

test("the dial passes the middle of the filter exactly and stops at both ends", () => {
  let filter = -20;
  const seen = [1, 1, 1].map(() => (filter = turnFilter(filter, 1)));
  expect(seen).toEqual([-10, 0, 10]);
  expect([turnFilter(100, 1), turnFilter(-100, -1)]).toEqual([100, -100]);
  expect([0, -10, -40, 80].map(filterWords)).toEqual(["The song as it is", "A little more bass", "Mostly bass", "Only treble"]);
});

test("covers only come from Glint or Spotify", () => {
  const at = (cover: unknown) => coverAddress("http://127.0.0.1:1", cover);
  expect(at("/api/cover?id=a-1")).toBe("http://127.0.0.1:1/api/cover?id=a-1");
  expect(at("https://i.scdn.co/image/ab")).toBe("https://i.scdn.co/image/ab");
  expect(at("https://image-cdn-ak.spotifycdn.com/image/ab")).toBe("https://image-cdn-ak.spotifycdn.com/image/ab");
  for (const other of ["/api/state", "https://example.com/i.scdn.co/", "https://i.scdn.co.example.com/x", "http://192.168.1.1/", null, 5]) expect(at(other)).toBeNull();
});

test("what the dial holds ends when it's let go, also after it was given back", () => {
  const target = new EventTarget();
  const did: string[] = [];
  const release = takeDial((move) => did.push(move), target, () => did.push("let go"));
  const key = (type: string, key: string) => target.dispatchEvent(Object.assign(new Event(type, { cancelable: true }), { key }));
  key("keydown", "Enter");
  key("keyup", "Enter");
  key("keydown", "ArrowDown");
  key("keyup", "ArrowDown");
  expect(did).toEqual(["press", "let go", "next"]);
  key("keydown", "Enter");
  release();
  key("keyup", "Enter");
  expect(did).toEqual(["press", "let go", "next", "press"]);
});

const dial = () => {
  const target = new EventTarget();
  const moves: DialMove[] = [];
  const heard: string[] = [];
  const release = takeDial((move) => moves.push(move), target);
  // DeskThing's own listener comes after
  for (const type of ["wheel", "keydown", "keyup"]) target.addEventListener(type, (e) => heard.push(`${type} ${(e as KeyboardEvent).key ?? ""}`.trim()));
  const send = (type: string, x: object) => target.dispatchEvent(Object.assign(new Event(type, { cancelable: true }), x));
  return { moves, heard, release, send };
};

test("the library takes the dial and Back, and leaves DeskThing the other buttons", () => {
  const { moves, heard, send } = dial();
  send("wheel", { deltaX: 53, deltaY: 0 });
  send("wheel", { deltaX: -53, deltaY: 0 });
  send("wheel", { deltaX: 0, deltaY: 100 });
  send("keydown", { key: "Enter" });
  // Held down, which is still one press
  send("keydown", { key: "Enter", repeat: true });
  send("keyup", { key: "Enter" });
  expect(moves).toEqual(["next", "previous", "next", "press"]);
  expect(heard).toEqual([]);
  send("keydown", { key: "1" });
  send("keyup", { key: "1" });
  expect(heard).toEqual(["keydown 1", "keyup 1"]);
});

test("DeskThing doesn't hear the end of the press that closed the library, and everything after it", () => {
  const { moves, heard, release, send } = dial();
  send("keydown", { key: "Escape" });
  release();
  send("keydown", { key: "Escape", repeat: true });
  send("wheel", { deltaX: 53, deltaY: 0 });
  send("keyup", { key: "Escape" });
  expect(moves).toEqual(["back"]);
  expect(heard).toEqual(["wheel"]);
  send("keydown", { key: "Escape" });
  send("keyup", { key: "Escape" });
  expect(heard).toEqual(["wheel", "keydown Escape", "keyup Escape"]);
});

test("letting go of a button that was pressed before the library opened is DeskThing's", () => {
  const { heard, send } = dial();
  send("keyup", { key: "Enter" });
  expect(heard).toEqual(["keyup Enter"]);
});
