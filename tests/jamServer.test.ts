/** Friends on real WebSockets, against a small server that keeps the room the way Cloudflare does. */
import { afterAll, expect, test } from "bun:test";
import { JamClock } from "../src/lib/jam/clock";
import { type Ending, JamConnection, type JamSocket, retryDelay } from "../src/lib/jam/connection";
import { CLOSED, type ClientMessage, JAM_VERSION, type JamState, positionAt, type ServerMessage } from "../src/lib/jam/protocol";
import { JamRelay, type Peer, type PeerInfo } from "../src/lib/jam/relay";
import { JamRoom } from "../src/lib/jam/room";
import { answerJam, type JamEnv, limitKey } from "../worker/jam";

const CODE = "ABCD2345";
interface Data {
  relay: JamRelay | undefined;
  info: PeerInfo;
}
type Socket = Bun.ServerWebSocket<Data>;

const rooms = new Map<string, { relay: JamRelay; sockets: Set<Socket> }>();
const toPeer = (ws: Socket): Peer => ({
  key: ws,
  get info() {
    return ws.data.info;
  },
  setInfo: (info) => (ws.data.info = info),
  send: (text) => void ws.send(text),
  close: (code, why) => ws.close(code, why),
});
const server = Bun.serve<Data, never>({
  port: 0,
  hostname: "127.0.0.1",
  fetch(request, server) {
    const code = new URL(request.url).pathname.slice(1);
    const relay = rooms.get(code)?.relay;
    if (server.upgrade(request, { data: { relay, info: { member: null, since: Date.now() } } })) return;
    return new Response(null, { status: 400 });
  },
  websocket: {
    open(ws) {
      const room = [...rooms.values()].find((r) => r.relay === ws.data.relay);
      if (room) room.sockets.add(ws);
      else ws.close(CLOSED.unknown, "unknown");
    },
    message: (ws, data) => ws.data.relay?.message(toPeer(ws), data, Date.now()),
    close(ws) {
      for (const room of rooms.values()) room.sockets.delete(ws);
      ws.data.relay?.closed(toPeer(ws), Date.now());
    },
  },
});
const waking = setInterval(() => rooms.forEach(({ relay }) => relay.wake(Date.now())), 20);
const connections: JamConnection[] = [];
afterAll(() => {
  clearInterval(waking);
  for (const c of connections) c.leave();
  server.stop(true);
});

function makeRoom(code = CODE) {
  const sockets = new Set<Socket>();
  const relay = new JamRelay(JamRoom.create(code, Date.now()), () => [...sockets].map(toPeer));
  rooms.set(code, { relay, sockets });
  return relay;
}

async function until(what: string, ready: () => boolean, ms = 3000) {
  for (const end = Date.now() + ms; Date.now() < end; await Bun.sleep(5)) if (ready()) return;
  throw new Error(`Waited too long for: ${what}`);
}

/** One friend's Glint, without its screen. */
class Friend {
  state = {} as JamState;
  you = 0;
  heard: ServerMessage[] = [];
  connected = false;
  ending: Ending | null = null;
  clock = new JamClock();
  sockets: WebSocket[] = [];
  connection: JamConnection;
  constructor(name: string, code = CODE, token?: string) {
    this.connection = new JamConnection({
      open: () => {
        const ws = new WebSocket(`ws://127.0.0.1:${server.port}/${code}`);
        this.sockets.push(ws);
        return ws as unknown as JamSocket;
      },
      name,
      token,
      onConnected: (connected) => (this.connected = connected),
      onEnd: (why) => (this.ending = why),
      onMessage: (m) => {
        this.heard.push(m);
        if (m.type === "welcome") this.you = m.you;
        if (m.type === "welcome" || m.type === "update") Object.assign(this.state, m.state);
        if (m.type === "clock") this.clock.add(m.sent, m.time, Date.now());
      },
    });
    connections.push(this.connection);
  }
  say = (message: ClientMessage) => this.connection.send(message);
  add = (title: string, durationMs = 200_000) => this.say({ type: "add", song: { title, artist: "A", album: "", durationMs }, positionMs: 0 });
  get title() {
    return this.state.now?.song.title;
  }
}

async function friends(code: string, ...names: string[]) {
  makeRoom(code);
  const all: Friend[] = [];
  for (const name of names) {
    const friend = new Friend(name, code);
    await until(`${name} to join`, () => friend.connected);
    all.push(friend);
  }
  await until("everyone to see everyone", () => all.every((f) => f.state.members?.length === names.length));
  return all;
}

test("everyone sees the same song, position and queue", async () => {
  const [a, b, c] = await friends("AAAA2222", "Ann", "Ben", "Cem");
  a.add("One");
  b.add("Two");
  c.add("Three", 5000);
  await until("the queue", () => [a, b, c].every((f) => f.state.queue.length === 2));
  expect(b.state).toEqual(a.state);
  expect(c.state).toEqual(a.state);
  expect(a.state.queue.map((s) => `${s.title} from ${s.byName}`)).toEqual(["Two from Ben", "Three from Cem"]);

  for (const f of [a, b, c]) f.say({ type: "clock", sent: Date.now() });
  await until("the clocks", () => [a, b, c].every((f) => f.heard.some((m) => m.type === "clock")));
  expect(Math.abs(a.clock.offset)).toBeLessThan(50);

  a.say({ type: "seek", positionMs: 60_000 });
  await until("the jump", () => c.state.now!.positionMs === 60_000);
  const places = [a, b, c].map((f) => positionAt(f.state.now!, Date.now() + f.clock.offset));
  expect(Math.max(...places) - Math.min(...places)).toBeLessThan(100);

  b.say({ type: "react", reaction: "🎉" });
  await until("the reaction", () => [a, b, c].every((f) => f.heard.some((m) => m.type === "reaction" && m.by === b.you)));

  // Two of three
  b.say({ type: "vote", on: true });
  await until("the first vote", () => a.state.votes.length === 1);
  expect(a.title).toBe("One");
  c.say({ type: "vote", on: true });
  await until("the next song", () => [a, b, c].every((f) => f.title === "Two"));

  // It goes on by itself at the end
  a.say({ type: "skip" });
  await until("the short song", () => a.title === "Three");
  a.say({ type: "seek", positionMs: 4950 });
  await until("its end", () => [a, b, c].every((f) => f.state.now === null));

  a.connection.leave();
  await until("a new host", () => b.state.host === b.you && c.state.host === b.you);
  expect(b.state.members.map((m) => m.name)).toEqual(["Ben", "Cem"]);
});

test("a lost connection comes back to the same place", async () => {
  const [a, b] = await friends("BBBB2222", "Ann", "Ben");
  a.add("One");
  a.add("Two");
  await until("the song", () => b.title === "One");
  const { you } = b;
  b.sockets[0].close();
  await until("Ben to be gone", () => a.state.members[1].here === false);
  expect(b.connected).toBe(false);
  expect(b.say({ type: "vote", on: true })).toBe(false);
  await until("Ben to be back", () => b.connected && a.state.members[1].here, 5000);
  expect(b.you).toBe(you);
  expect(b.state).toEqual(a.state);
  expect(a.state.members).toHaveLength(2);
  expect(b.sockets).toHaveLength(2);
});

test("the same place can't be used twice, and nobody can guess it", async () => {
  const [a] = await friends("CCCC2222", "Ann");
  const token = a.heard.flatMap((m) => (m.type === "welcome" ? [m.token] : []))[0];
  const again = new Friend("Ann", "CCCC2222", token);
  await until("the older one to stop", () => a.ending !== null);
  expect(a.ending).toBe("elsewhere");
  expect(again.you).toBe(a.you);
  const guess = new Friend("Ann", "CCCC2222", "0".repeat(32));
  await until("a new place", () => guess.connected);
  expect(guess.you).not.toBe(a.you);
  expect(guess.state.members.map((m) => m.name)).toEqual(["Ann", "Ann (2)"]);
  expect(JSON.stringify(guess.heard)).not.toContain(token);
});

test("wrong codes, locked and ended Jams, and being removed", async () => {
  const wrong = new Friend("Ann", "ZZZZ9999");
  await until("an answer", () => wrong.ending !== null);
  expect(wrong.ending).toBe("unknown");

  const [a, b, c] = await friends("DDDD2222", "Ann", "Ben", "Cem");
  a.say({ type: "kick", member: b.you });
  await until("Ben to be out", () => b.ending !== null);
  expect(b.ending).toBe("removed");
  a.say({ type: "settings", change: { locked: true } });
  await until("the lock", () => c.state.settings.locked);
  const late = new Friend("Dee", "DDDD2222");
  await until("the refusal", () => late.ending !== null);
  expect(late.ending).toBe("locked");
  c.say({ type: "end" });
  await until("a no", () => c.heard.some((m) => m.type === "refused"));
  a.say({ type: "end" });
  await until("the end", () => a.ending === "ended" && c.ending === "ended");
});

test("a flood is cut off without harm to the others", async () => {
  const [a, b] = await friends("EEEE2222", "Ann", "Mal");
  const before = a.heard.length;
  for (let i = 0; i < 40; i++) b.say({ type: "react", reaction: "🔥" });
  await Bun.sleep(100);
  expect(a.heard.slice(before).filter((m) => m.type === "reaction").length).toBeLessThanOrEqual(9);
  for (let i = 0; i < 200; i++) b.sockets[0].send("garbage");
  await until("the cut", () => b.ending !== null);
  expect(b.ending).toBe("flood");
  await until("Ann to see it", () => a.state.members[1].here === false);
  a.add("Still fine");
  await until("a song", () => a.title === "Still fine");
});

test("too much at once is forgiven after a while", () => {
  const closes: string[] = [];
  const peer: Peer = { key: {}, info: { member: null, since: 0 }, setInfo: (info) => (peer.info = info), send: () => {}, close: (_, why) => closes.push(why) };
  const relay = new JamRelay(JamRoom.create(CODE, 0), () => [peer]);
  relay.message(peer, JSON.stringify({ type: "join", version: JAM_VERSION, name: "Ann" }), 0);
  const hold = (from: number, presses: number) => {
    for (let i = 0; i < presses; i++) relay.message(peer, JSON.stringify({ type: "seek", positionMs: i * 1000 }), from + i * 33);
  };
  // An older Glint sends every repeat of a held key. A minute later that's forgotten.
  for (let minute = 0; minute < 5; minute++) hold(minute * 60_000, 45);
  expect(closes).toEqual([]);
  hold(300_000, 200);
  expect(closes).toEqual(["flood"]);
});

test("strangers who say nothing useful get nothing", async () => {
  makeRoom("FFFF2222");
  const ws = new WebSocket(`ws://127.0.0.1:${server.port}/FFFF2222`);
  const heard: unknown[] = [];
  ws.onmessage = (e) => heard.push(e.data);
  await new Promise((done) => (ws.onopen = done));
  for (const text of ['{"type":"skip"}', '{"type":"add"}', '{"type":"clock","sent":1}', "x".repeat(100_000)]) ws.send(text);
  await Bun.sleep(100);
  expect(heard).toEqual([]);
  ws.close();
});

test("a closed connection that stays in the list is left alone", () => {
  const closes: string[] = [];
  const makePeer = (since: number): Peer => {
    const peer: Peer = {
      key: {},
      info: { member: null, since },
      setInfo: (info) => (peer.info = info),
      send: () => {},
      close: (_, why) => closes.push(why),
    };
    return peer;
  };
  const silent = makePeer(0);
  const friend = makePeer(0);
  const relay = new JamRelay(JamRoom.create(CODE, 0), () => [silent, friend]);
  relay.message(friend, JSON.stringify({ type: "join", version: JAM_VERSION, name: "Ann" }), 1000);

  relay.wake(10_000);
  relay.wake(10_050);
  expect(closes).toEqual(["nobody"]);
  // Otherwise the server would wake up every moment until the connection is gone
  expect(relay.wakeAt(10_050)).toBeGreaterThan(60_000);

  relay.message(silent, JSON.stringify({ type: "join", version: JAM_VERSION, name: "Ben" }), 10_100);
  expect(relay.room.state().members.map((m) => m.name)).toEqual(["Ann"]);
});

test("waits longer between tries", () => {
  expect([0, 1, 2, 3, 4, 10].map((n) => retryDelay(n, 0.5))).toEqual([1000, 2000, 4000, 8000, 15_000, 15_000]);
});

test("the Worker answers only Glint, and only for real codes", async () => {
  const asked: string[] = [];
  const env = {
    JAM: { idFromName: (name) => name, get: (id) => ({ fetch: async (r) => (asked.push(`${r.method} ${id} ${r.headers.get("CF-Connecting-IP")}`), new Response(null, { status: 201 })) }) },
  } as JamEnv;
  const ask = (path: string, init: RequestInit = {}, more: JamEnv = env) =>
    answerJam(new Request(`https://glintmedia.app${path}`, { ...init, headers: { Origin: "tauri://localhost", "CF-Connecting-IP": "1.2.3.4", ...init.headers } }), more);

  const made = await ask("/api/jam", { method: "POST" });
  expect(made.status).toBe(201);
  expect(made.headers.get("Access-Control-Allow-Origin")).toBe("tauri://localhost");
  const { code } = await made.json();
  expect(code).toMatch(/^[2-9A-HJ-NP-Z]{8}$/);
  const upgrade = { headers: { Upgrade: "websocket" } };
  await ask(`/api/jam/${code}`, upgrade);
  // The room never learns the address
  expect(asked).toEqual([`POST ${code} null`, `GET ${code} null`]);

  expect((await ask("/api/jam")).status).toBe(405);
  expect((await ask(`/api/jam/${code}`)).status).toBe(426);
  expect((await ask("/api/jam/nope", upgrade)).status).toBe(404);
  expect((await ask("/api/jam", { method: "POST" }, {})).status).toBe(503);
  const busy = { limit: async () => ({ success: false }) };
  expect((await ask("/api/jam", { method: "POST" }, { ...env, JAM_START_LIMIT: busy })).status).toBe(429);
  expect((await ask(`/api/jam/${code}`, upgrade, { ...env, JAM_LIMIT: busy })).status).toBe(429);
  for (const Origin of ["https://evil.example", "null"]) expect((await ask("/api/jam", { method: "POST", headers: { Origin } })).status).toBe(403);
  expect((await answerJam(new Request("https://glintmedia.app/api/jam", { method: "POST" }), env)).status).toBe(403);
  expect(asked).toHaveLength(2);
});

test("one home counts as one, and there's a limit for all starts together", async () => {
  expect(limitKey("1.2.3.4")).toBe("1.2.3.4");
  expect(limitKey("::ffff:1.2.3.4")).toBe("1.2.3.4");
  expect(limitKey(null)).toBe("unknown");
  const home = ["2001:db8:1:2:aaaa:bbbb:cccc:dddd", "2001:DB8:1:2::1", "2001:0db8:0001:0002:0:0:0:9", "2001:db8:1:2::"].map(limitKey);
  expect(new Set(home)).toEqual(new Set(["2001:db8:1:2"]));
  expect(limitKey("2001:db8:1:3::1")).not.toBe(home[0]);
  expect([limitKey("2001:db8::1"), limitKey("::1")]).toEqual(["2001:db8:0:0", "0:0:0:0"]);

  const keys: string[] = [];
  let left = 2;
  const env = {
    JAM: { idFromName: (name) => name, get: () => ({ fetch: async () => new Response(null, { status: 201 }) }) },
    JAM_START_LIMIT: { limit: async ({ key }) => (keys.push(key), { success: true }) },
    JAM_ALL_LIMIT: { limit: async () => ({ success: left-- > 0 }) },
  } as JamEnv;
  const start = async (ip: string) =>
    (await answerJam(new Request("https://glintmedia.app/api/jam", { method: "POST", headers: { Origin: "tauri://localhost", "CF-Connecting-IP": ip } }), env)).status;
  expect([await start("2001:db8:1:2::1"), await start("2001:db8:1:2::2"), await start("5.6.7.8")]).toEqual([201, 201, 429]);
  expect(keys).toEqual(["2001:db8:1:2", "2001:db8:1:2", "5.6.7.8"]);
});
