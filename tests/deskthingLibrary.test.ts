import { afterEach, expect, test } from "bun:test";
import { askLibrary, coverAddress } from "../deskthing-app/server/library";
import { type DialMove, takeDial } from "../deskthing-app/src/dial";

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

test("covers only come from Glint or Spotify", () => {
  const at = (cover: unknown) => coverAddress("http://127.0.0.1:1", cover);
  expect(at("/api/cover?id=a-1")).toBe("http://127.0.0.1:1/api/cover?id=a-1");
  expect(at("https://i.scdn.co/image/ab")).toBe("https://i.scdn.co/image/ab");
  expect(at("https://image-cdn-ak.spotifycdn.com/image/ab")).toBe("https://image-cdn-ak.spotifycdn.com/image/ab");
  for (const other of ["/api/state", "https://example.com/i.scdn.co/", "https://i.scdn.co.example.com/x", "http://192.168.1.1/", null, 5]) expect(at(other)).toBeNull();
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
