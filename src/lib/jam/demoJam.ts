/** A Jam for the web demo. The real room runs right in the page, and made-up friends join it. */
import type { LocalTrack } from "@/lib/local/types";
import type { JamSocket } from "./connection";
import { type ClientMessage, JAM_VERSION, type JamSong, newCode, REACTIONS, type ServerMessage } from "./protocol";
import { JamRelay, type Peer, type PeerInfo } from "./relay";
import { JamRoom } from "./room";

const FRIENDS = ["Maya", "Theo", "Juno"];

class DemoPeer implements Peer {
  readonly key = this;
  info: PeerInfo = { member: null, since: Date.now() };
  constructor(readonly send: (text: string) => void, readonly close: (code: number) => void = () => {}) {}
  setInfo(info: PeerInfo) {
    this.info = info;
  }
}

const pick = <T>(list: readonly T[]): T => list[Math.floor(Math.random() * list.length)];

export class DemoJam {
  readonly code = newCode();
  private readonly peers: Peer[] = [];
  private readonly relay = new JamRelay(JamRoom.create(this.code, Date.now()), () => this.peers);
  private readonly timers = new Set<number>();
  private playing: number | null = null;
  private readonly scored: number[] = [];
  private aux = false;

  constructor(private readonly songs: readonly LocalTrack[]) {
    this.timers.add(window.setInterval(() => this.relay.wake(Date.now()), 500));
  }

  /** What the page uses instead of a WebSocket. */
  open(): JamSocket {
    const socket: JamSocket = { send: () => {}, close: () => this.stop(), onopen: null, onmessage: null, onclose: null };
    const peer = new DemoPeer(
      (data) => this.later(0, () => socket.onmessage?.({ data })),
      (code) => this.later(0, () => {
        this.stop();
        socket.onclose?.({ code });
      })
    );
    this.peers.push(peer);
    socket.send = (text) => this.relay.message(peer, text, Date.now());
    this.later(150, () => {
      socket.onopen?.();
      FRIENDS.forEach((name, i) => this.later(900 + i * 1100, () => this.join(name, i)));
    });
    return socket;
  }

  private join(name: string, place: number) {
    const friend = new DemoPeer((text) => this.answer(friend, JSON.parse(text) as ServerMessage, place));
    this.peers.push(friend);
    this.say(friend, { type: "join", version: JAM_VERSION, name });
    this.later(700 + place * 600, () => this.say(friend, { type: "add", song: this.anySong(), positionMs: 0 }));
    const react = () => {
      this.say(friend, { type: "react", reaction: pick(REACTIONS) });
      this.later(9000 + Math.random() * 16_000, react);
    };
    this.later(4000 + place * 2500, react);
  }

  /** Friends say if they have the song, vote along, and add another one when few are left. */
  private answer(friend: DemoPeer, message: ServerMessage, place: number) {
    if (message.type !== "update" && message.type !== "welcome") return;
    const { now, votes, queue } = message.state;
    if (now && (message.type === "welcome" || now.song.id !== this.playing || place > 0)) {
      this.playing = now.song.id;
      const { id } = now.song;
      // One friend doesn't have every song, which is how it goes
      const has = place === 2 && id % 3 === 0 ? "no" : "yes";
      this.later(500 + place * 400, () => this.say(friend, { type: "has", id, has }));
    }
    const { id: song, by } = now?.song ?? {};
    if (song !== undefined && by !== friend.info.member && song !== this.scored[place]) {
      this.scored[place] = song;
      // The room leaves it aside while the aux isn't passed around
      this.later(6000 + Math.random() * 9000, () => this.say(friend, { type: "score", id: song, stars: pick([3, 4, 4, 5]) }));
    }
    if (message.state.settings?.aux) this.aux = true;
    if (message.state.settings?.aux === false) this.aux = false;
    // Everyone has a song ready for their turn
    if (this.aux && queue && !queue.some((q) => q.by === friend.info.member)) {
      this.later(1500 + place * 1300, () => this.say(friend, { type: "add", song: this.anySong(), positionMs: 0 }));
    }
    if (votes?.length === 1 && votes[0] !== friend.info.member && place < 2) {
      this.later(1200 + place * 900, () => this.say(friend, { type: "vote", on: true }));
    }
    if (queue && queue.length === 0 && place === 0 && !this.aux) this.later(2500, () => this.say(friend, { type: "add", song: this.anySong(), positionMs: 0 }));
  }

  private anySong(): JamSong {
    const { title, artist, album, durationMs } = pick(this.songs);
    return { title, artist, album, durationMs };
  }

  private say(friend: DemoPeer, message: ClientMessage) {
    this.relay.message(friend, JSON.stringify(message), Date.now());
  }

  private later(ms: number, work: () => void) {
    const timer = window.setTimeout(() => {
      this.timers.delete(timer);
      work();
    }, ms);
    this.timers.add(timer);
  }

  private stop() {
    for (const timer of this.timers) window.clearTimeout(timer);
    this.timers.clear();
  }
}
