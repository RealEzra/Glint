/** The made-up Jam of the demo and the dev tools, with the real connection in front of it. */
import { afterEach, beforeEach, expect, test } from "bun:test";
import { type Ending, JamConnection } from "../src/lib/jam/connection";
import { DemoJam } from "../src/lib/jam/demoJam";
import type { JamState, ServerMessage } from "../src/lib/jam/protocol";

const had = Object.getOwnPropertyDescriptor(globalThis, "window");
beforeEach(() => void Object.defineProperty(globalThis, "window", { value: { setTimeout, clearTimeout, setInterval, clearInterval }, configurable: true }));
afterEach(() => (had ? Object.defineProperty(globalThis, "window", had) : delete (globalThis as { window?: unknown }).window));

const SONGS = [{ title: "One", artist: "A", album: "X", durationMs: 200_000 }, { title: "Two", artist: "B", album: "Y", durationMs: 200_000 }];
const until = async (ready: () => boolean) => {
  for (let i = 0; i < 150 && !ready(); i++) await Bun.sleep(20);
  expect(ready()).toBe(true);
};

function join(jam: DemoJam) {
  const seen = { state: {} as JamState, you: 0, connected: false, ended: null as Ending | null };
  const connection = new JamConnection({
    open: () => jam.open(), name: "Me",
    onConnected: (on) => (seen.connected = on),
    onEnd: (why) => (seen.ended = why),
    onMessage: (m: ServerMessage) => {
      if (m.type === "welcome") Object.assign(seen, { state: m.state, you: m.you });
      if (m.type === "update") seen.state = { ...seen.state, ...m.state };
    },
  });
  return { seen, connection };
}

test("fills up to 16, and can be ended by the server", async () => {
  const jam = new DemoJam(SONGS);
  const { seen } = join(jam);
  await until(() => seen.connected);
  expect(seen.state.host).toBe(seen.you);
  while (jam.addFriend());
  await until(() => seen.state.members.length === 16);
  expect(new Set(seen.state.members.map((m) => m.name)).size).toBe(16);
  expect(jam.removeFriend()).toBe(true);
  await until(() => seen.state.members.length === 15);
  jam.end("removed");
  expect(seen.ended).toBe("removed");
});

test("keeps the same place through a lost connection", async () => {
  const jam = new DemoJam(SONGS, true);
  const { seen, connection } = join(jam);
  await until(() => seen.connected);
  // A friend was here first
  expect(seen.state.host).not.toBe(seen.you);
  const { you } = seen;
  jam.disconnect(300);
  expect(seen.connected).toBe(false);
  await until(() => seen.connected);
  expect(seen.you).toBe(you);
  expect(seen.ended).toBeNull();
  connection.leave();
});
