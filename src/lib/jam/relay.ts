/** Between the connections and a Jam: checks each message, limits how many come, and passes on what the Jam answers. */
import { CLOSED, type CloseReason, MAX_MEMBERS, readClientMessage } from "./protocol";
import type { JamRoom } from "./room";

/** Someone who connects has this long to say who they are. */
const JOIN_MS = 10_000;
/** So a crowd of silent connections can't fill the server. */
const MAX_PEERS = MAX_MEMBERS * 2;
/** Looks for lost connections this often, even when nothing else happens. */
const LOOK_MS = 60_000;

/** Kept with the connection, also while the server sleeps. */
export interface PeerInfo {
  member: number | null;
  since: number;
  /** Closed from here. Cloudflare can keep listing such a connection for a while. */
  closed?: boolean;
}

export interface Peer {
  /** The connection itself, the same one each time. */
  key: object;
  info: PeerInfo;
  setInfo(info: PeerInfo): void;
  send(text: string): void;
  close(code: number, why: string): void;
}

/** Lets a few messages through at once, then only so many a second. */
export class Bucket {
  private left: number;
  private at: number;
  constructor(private readonly size: number, private readonly perSecond: number, now: number) {
    this.left = size;
    this.at = now;
  }
  take(now: number): boolean {
    this.left = Math.min(this.size, this.left + (Math.max(0, now - this.at) / 1000) * this.perSecond);
    this.at = now;
    if (this.left < 1) return false;
    this.left--;
    return true;
  }
}

interface Limits {
  messages: Bucket;
  reactions: Bucket;
  /** Room for messages that were too many or made no sense. */
  patience: Bucket;
  bad: number;
}

/** After this many bad messages, the connection is closed. One is forgiven each second. */
const MAX_BAD = 25;

export class JamRelay {
  private limits = new WeakMap<object, Limits>();

  constructor(readonly room: JamRoom, private readonly everyPeer: () => Peer[]) {}

  private peers(): Peer[] {
    return this.everyPeer().filter((p) => !p.info.closed);
  }

  /** False when there's no room for one more connection. */
  hasRoom(): boolean {
    return this.peers().length < MAX_PEERS;
  }

  message(peer: Peer, data: unknown, now: number) {
    if (peer.info.closed) return;
    // Keeps the connection open. Cloudflare answers this one by itself, without waking the Jam.
    if (data === "ping") return peer.send("pong");
    const limits = this.limitsOf(peer, now);
    if (!limits.messages.take(now)) {
      this.bad(peer, limits, now);
      if (peer.info.member !== null && limits.bad % 10 === 1) peer.send(JSON.stringify({ type: "refused", why: "too-fast" }));
      return;
    }
    const message = readClientMessage(data);
    if (!message) return this.bad(peer, limits, now);

    const { member } = peer.info;
    if (member === null) {
      if (message.type !== "join") return this.bad(peer, limits, now);
      const joined = this.room.join(message, now);
      if (typeof joined === "string") {
        this.flush(now);
        return this.close(peer, joined);
      }
      // The same person came back before the old connection was noticed to be lost
      for (const old of this.peers()) if (old.key !== peer.key && old.info.member === joined) this.close(old, "elsewhere");
      peer.setInfo({ ...peer.info, member: joined });
    } else {
      // Dropped without a word, since a few fewer hearts are no loss
      if (message.type === "react" && !limits.reactions.take(now)) return;
      this.room.handle(member, message, now);
      if (message.type === "leave") {
        this.shut(peer, 1000, "left");
      }
    }
    this.flush(now);
  }

  closed(peer: Peer, now: number) {
    const { member } = peer.info;
    if (member === null) return;
    peer.setInfo({ ...peer.info, member: null, closed: true });
    this.room.tick(now);
    this.room.gone(member, now);
    this.flush(now);
  }

  wake(now: number) {
    for (const peer of this.peers()) {
      if (peer.info.member === null && now >= peer.info.since + JOIN_MS) this.shut(peer, CLOSED.invalid, "nobody");
    }
    this.room.tick(now);
    this.flush(now);
  }

  /** When to call `wake`. */
  wakeAt(now: number): number {
    const peers = this.peers();
    const joining = peers.filter((p) => p.info.member === null).map((p) => p.info.since + JOIN_MS);
    return Math.max(now + 50, Math.min(this.room.wakeAt(), ...joining, peers.length > 0 ? now + LOOK_MS : Infinity));
  }

  private flush(now: number) {
    for (const out of this.room.take(now)) {
      const peers = this.peers().filter((p) => p.info.member !== null);
      if ("close" in out) {
        for (const peer of peers) if (peer.info.member === out.close) this.close(peer, out.why);
        continue;
      }
      const text = JSON.stringify(out.message);
      for (const peer of peers) if (out.to === undefined || out.to === peer.info.member) peer.send(text);
    }
  }

  private close(peer: Peer, why: CloseReason) {
    this.shut(peer, CLOSED[why], why);
  }

  private shut(peer: Peer, code: number, why: string) {
    peer.setInfo({ ...peer.info, member: null, closed: true });
    peer.close(code, why);
  }

  private bad(peer: Peer, limits: Limits, now: number) {
    limits.bad++;
    if (limits.patience.take(now)) return;
    const { member } = peer.info;
    this.close(peer, "flood");
    if (member !== null) this.room.gone(member, now);
    this.flush(now);
  }

  private limitsOf(peer: Peer, now: number): Limits {
    let limits = this.limits.get(peer.key);
    if (!limits) {
      limits = { messages: new Bucket(30, 5, now), reactions: new Bucket(8, 2, now), patience: new Bucket(MAX_BAD - 1, 1, now), bad: 0 };
      this.limits.set(peer.key, limits);
    }
    return limits;
  }
}
