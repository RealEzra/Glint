/** The connection to a Jam. Comes back by itself after it's lost, and takes the same place again. */
import { type ClientMessage, type CloseReason, closeReason, JAM_VERSION, type ServerMessage } from "./protocol";

/** What's used of a WebSocket. The demo has one of its own. */
export interface JamSocket {
  send(text: string): void;
  close(code?: number): void;
  onopen: (() => void) | null;
  onmessage: ((e: { data: unknown }) => void) | null;
  onclose: ((e: { code: number }) => void) | null;
}

export type Ending = CloseReason | "offline";

interface Options {
  open: () => JamSocket;
  name: string;
  /** From an earlier connection, to take that place again. */
  token?: string;
  onMessage: (message: ServerMessage) => void;
  /** False while it's trying to come back. */
  onConnected: (connected: boolean) => void;
  /** It's over, and it's no use to try again. */
  onEnd: (why: Ending) => void;
}

const PING_MS = 25_000;
/** Without any answer for this long, the connection is lost, even if nobody said so. */
const SILENT_MS = 60_000;
const ANSWER_MS = 10_000;
/** Later than this, someone else has the place. */
const GIVE_UP_MS = 3 * 60_000;
/** The first connection fails sooner, since someone waits for it. */
const FIRST_TRIES = 3;

export const retryDelay = (attempt: number, random = Math.random()) => Math.min(15_000, 1000 * 2 ** attempt) * (0.7 + 0.6 * random);

export class JamConnection {
  private socket: JamSocket | null = null;
  private token: string | undefined;
  private attempt = 0;
  private lostAt = 0;
  private welcomed = false;
  private everWelcomed = false;
  private heardAt = 0;
  private retry: ReturnType<typeof setTimeout> | undefined;
  private retryAt = 0;
  private readonly pulse: ReturnType<typeof setInterval>;
  private done = false;

  constructor(private readonly o: Options) {
    this.token = o.token;
    this.connect();
    this.pulse = setInterval(() => this.check(), 5000);
  }

  private lastPing = 0;
  private check() {
    const now = Date.now();
    if (!this.socket) return;
    if (now - this.heardAt > (this.welcomed ? SILENT_MS : ANSWER_MS)) return this.lost();
    if (this.welcomed && now - this.lastPing >= PING_MS) {
      this.lastPing = now;
      this.socket.send("ping");
    }
  }

  /** What the timers here do, for when they run late, such as on a phone with its screen off. */
  tick() {
    if (this.done) return;
    if (!this.socket && Date.now() >= this.retryAt) this.tryNow();
    this.check();
  }

  /** False while there's no connection, and then it's not sent later either. */
  send(message: ClientMessage): boolean {
    if (!this.welcomed || !this.socket) return false;
    this.socket.send(JSON.stringify(message));
    return true;
  }

  /** Doesn't wait any longer, such as when the network is back. */
  tryNow() {
    if (this.done || this.socket) return;
    clearTimeout(this.retry);
    this.connect();
  }

  leave() {
    this.send({ type: "leave" });
    this.finish();
  }

  private connect() {
    let socket: JamSocket;
    try {
      socket = this.o.open();
    } catch {
      return this.lost();
    }
    this.socket = socket;
    this.heardAt = Date.now();
    socket.onopen = () => {
      const { name } = this.o;
      socket.send(JSON.stringify({ type: "join", version: JAM_VERSION, name, token: this.token, duels: true } satisfies ClientMessage));
    };
    socket.onmessage = ({ data }) => {
      if (this.socket !== socket) return;
      this.heardAt = Date.now();
      if (typeof data !== "string" || data === "pong") return;
      let message: ServerMessage;
      try {
        message = JSON.parse(data) as ServerMessage;
      } catch {
        return;
      }
      if (message.type === "welcome") {
        this.token = message.token;
        this.welcomed = this.everWelcomed = true;
        this.attempt = 0;
        this.lastPing = Date.now();
        this.o.onConnected(true);
      }
      if (this.welcomed) this.o.onMessage(message);
    };
    socket.onclose = ({ code }) => {
      if (this.socket !== socket) return;
      const why = closeReason(code);
      if (why) {
        this.finish();
        // It was there a moment ago
        this.o.onEnd(why === "unknown" && this.everWelcomed ? "ended" : why);
      } else this.lost();
    };
  }

  private lost() {
    if (this.done) return;
    const now = Date.now();
    if (this.welcomed || this.lostAt === 0) this.lostAt = now;
    if (this.welcomed) this.o.onConnected(false);
    this.drop();
    const giveUp = this.everWelcomed ? now - this.lostAt > GIVE_UP_MS : this.attempt >= FIRST_TRIES - 1;
    if (giveUp) {
      this.finish();
      return this.o.onEnd("offline");
    }
    const wait = retryDelay(this.attempt++);
    this.retryAt = now + wait;
    this.retry = setTimeout(() => this.connect(), wait);
  }

  private drop() {
    const { socket } = this;
    this.socket = null;
    this.welcomed = false;
    try {
      socket?.close();
    } catch {
      // It never opened
    }
  }

  private finish() {
    this.done = true;
    clearTimeout(this.retry);
    clearInterval(this.pulse);
    this.drop();
  }
}
