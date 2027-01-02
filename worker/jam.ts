/** Glint Jam: friends hear the same song at the same time. Only words about songs go through here, never the music. */
import { CLOSED, isCode, newCode } from "../src/lib/jam/protocol";
import { JamRelay, type Peer, type PeerInfo } from "../src/lib/jam/relay";
import { JamRoom, type SavedRoom } from "../src/lib/jam/room";

// The parts of Cloudflare's runtime that are used here
interface RoomSocket {
  send(text: string): void;
  close(code?: number, reason?: string): void;
  accept(): void;
  serializeAttachment(value: unknown): void;
  deserializeAttachment(): unknown;
}
interface RoomState {
  storage: {
    get<T>(key: string): Promise<T | undefined>;
    put(key: string, value: unknown): Promise<void>;
    deleteAll(): Promise<void>;
    setAlarm(time: number): Promise<void>;
    deleteAlarm(): Promise<void>;
  };
  blockConcurrencyWhile(work: () => Promise<void>): Promise<void>;
  acceptWebSocket(socket: RoomSocket): void;
  getWebSockets(): RoomSocket[];
  setWebSocketAutoResponse(pair: unknown): void;
  getWebSocketAutoResponseTimestamp(socket: RoomSocket): Date | null;
}
declare const WebSocketPair: new () => { 0: RoomSocket; 1: RoomSocket };
declare const WebSocketRequestResponsePair: new (request: string, response: string) => unknown;

interface Limit {
  limit(options: { key: string }): Promise<{ success: boolean }>;
}
export interface JamEnv {
  JAM?: { idFromName(name: string): unknown; get(id: unknown): { fetch(request: Request): Promise<Response> } };
  JAM_LIMIT?: Limit;
  JAM_START_LIMIT?: Limit;
  /** For everyone together. */
  JAM_ALL_LIMIT?: Limit;
}

/** The app on Windows and Android, on macOS and Linux, while it's being developed, and the web demo. */
const ORIGINS = ["http://tauri.localhost", "tauri://localhost", "http://localhost:1420", "https://demo.glintmedia.app"];

/** One home has endless IPv6 addresses, but they all begin with the same four groups. */
export function limitKey(address: string | null): string {
  const ip = address?.trim().toLowerCase();
  if (!ip) return "unknown";
  if (!ip.includes(":") || ip.includes(".")) return ip.replace(/^.*:/, "");
  const [start, end] = ip.split("::");
  const groups = start ? start.split(":") : [];
  const last = end ? end.split(":") : [];
  while (end !== undefined && groups.length + last.length < 8) groups.push("0");
  return [...groups, ...last].slice(0, 4).map((group) => group.replace(/^0+(?=.)/, "")).join(":");
}

/** `POST /api/jam` starts a Jam and answers with its code. `/api/jam/<code>` is the connection to one. */
export async function answerJam(request: Request, env: JamEnv): Promise<Response> {
  const origin = request.headers.get("Origin");
  if (!origin || !ORIGINS.includes(origin)) return new Response("Only for Glint", { status: 403 });
  const reply = (status: number, body: unknown) =>
    new Response(JSON.stringify(body), {
      status,
      headers: {
        "Content-Type": "application/json; charset=utf-8",
        "Cache-Control": "no-store",
        "Access-Control-Allow-Origin": origin,
        Vary: "Origin",
      },
    });
  const { JAM } = env;
  if (!JAM) return reply(503, { error: "Not set up" });
  const { pathname } = new URL(request.url);
  // Only counted for a minute, and never saved with the Jam
  const key = limitKey(request.headers.get("CF-Connecting-IP"));

  if (pathname === "/api/jam") {
    if (request.method !== "POST") return reply(405, { error: "Use POST" });
    if ((await env.JAM_START_LIMIT?.limit({ key }))?.success === false) return reply(429, { error: "Too many requests" });
    // Each Jam costs a little, so a script with many addresses can't start them without end
    if ((await env.JAM_ALL_LIMIT?.limit({ key: "all" }))?.success === false) return reply(429, { error: "Too many requests" });
    for (let i = 0; i < 3; i++) {
      const code = newCode();
      const made = await JAM.get(JAM.idFromName(code)).fetch(new Request(`https://jam/${code}`, { method: "POST" }));
      if (made.ok) return reply(201, { code });
    }
    return reply(503, { error: "Try again" });
  }

  const code = pathname.slice("/api/jam/".length);
  if (!isCode(code)) return reply(404, { error: "No such Jam" });
  if (request.headers.get("Upgrade")?.toLowerCase() !== "websocket") return reply(426, { error: "Use a WebSocket" });
  if ((await env.JAM_LIMIT?.limit({ key }))?.success === false) return reply(429, { error: "Too many requests" });
  // Without the headers, which hold the address of whoever asks
  return JAM.get(JAM.idFromName(code)).fetch(new Request(`https://jam/${code}`, { headers: { Upgrade: "websocket" } }));
}

const SAVED = "room";
/** The app says "ping" every 25 seconds. Without one for this long, its connection is lost. */
const SILENT_MS = 90_000;

const infoOf = (socket: RoomSocket) => (socket.deserializeAttachment() ?? { member: null, since: 0 }) as PeerInfo;

function toPeer(socket: RoomSocket): Peer {
  return {
    key: socket,
    get info() {
      return infoOf(socket);
    },
    setInfo: (info) => socket.serializeAttachment(info),
    send: (text) => {
      try {
        socket.send(text);
      } catch {
        // It's closing, and `webSocketClose` follows
      }
    },
    close: (code, why) => {
      try {
        socket.close(code, why);
      } catch {
        // Closed already
      }
    },
  };
}

/** Keeps one Jam. It sleeps between messages, so an open Jam costs next to nothing, and everything about it is deleted at its end. */
export class JamObject {
  private relay: JamRelay | null = null;
  private alarmAt = 0;

  constructor(private readonly state: RoomState) {
    state.setWebSocketAutoResponse(new WebSocketRequestResponsePair("ping", "pong"));
    void state.blockConcurrencyWhile(async () => {
      const saved = await state.storage.get<SavedRoom>(SAVED);
      if (saved) this.open(JamRoom.restore(saved));
    });
  }

  private open(room: JamRoom) {
    this.relay = new JamRelay(room, () => this.state.getWebSockets().map(toPeer));
  }

  async fetch(request: Request): Promise<Response> {
    const now = Date.now();
    if (request.method === "POST") {
      if (this.relay) return new Response(null, { status: 409 });
      this.open(JamRoom.create(new URL(request.url).pathname.slice(1), now));
      await this.keep(now);
      return new Response(null, { status: 201 });
    }
    const pair = new WebSocketPair();
    const refused = this.relay ? (this.relay.hasRoom() ? null : "full") : "unknown";
    if (refused) {
      // Browsers can't read why a connection was refused, only why it was closed
      pair[1].accept();
      pair[1].close(CLOSED[refused], refused);
    } else {
      this.state.acceptWebSocket(pair[1]);
      pair[1].serializeAttachment({ member: null, since: now } satisfies PeerInfo);
      await this.keep(now);
    }
    return new Response(null, { status: 101, webSocket: pair[0] } as ResponseInit);
  }

  async webSocketMessage(socket: RoomSocket, data: unknown) {
    const now = Date.now();
    this.relay?.message(toPeer(socket), data, now);
    await this.keep(now);
  }

  async webSocketClose(socket: RoomSocket) {
    const now = Date.now();
    this.relay?.closed(toPeer(socket), now);
    toPeer(socket).close(1000, "bye");
    await this.keep(now);
  }

  async webSocketError(socket: RoomSocket) {
    await this.webSocketClose(socket);
  }

  async alarm() {
    const now = Date.now();
    this.alarmAt = 0;
    for (const socket of this.state.getWebSockets()) {
      const { member, since } = infoOf(socket);
      const heard = this.state.getWebSocketAutoResponseTimestamp(socket)?.getTime() ?? since;
      if (member === null || now - Math.max(heard, since) < SILENT_MS) continue;
      this.relay?.closed(toPeer(socket), now);
      toPeer(socket).close(1001, "silent");
    }
    this.relay?.wake(now);
    await this.keep(now);
  }

  /** Saves what changed, or deletes everything once the Jam is over. */
  private async keep(now: number) {
    const { relay, state } = this;
    if (!relay) return;
    if (relay.room.ended) {
      this.relay = null;
      this.alarmAt = 0;
      for (const socket of state.getWebSockets()) toPeer(socket).close(CLOSED.ended, "ended");
      await state.storage.deleteAlarm();
      await state.storage.deleteAll();
      return;
    }
    if (relay.room.changed) await state.storage.put(SAVED, relay.room.save());
    const at = relay.wakeAt(now);
    // Each change of the alarm is a write, so a later time waits until the earlier one has come
    if (this.alarmAt > now && this.alarmAt <= at) return;
    this.alarmAt = at;
    await state.storage.setAlarm(at);
  }
}
