/** A Jam for the web demo and the dev tools. The real room runs right in the page, and made-up friends join it. */
import type { JamSocket } from "./connection";
import { fitsTheme } from "./duel";
import { type ClientMessage, CLOSED, type CloseReason, JAM_VERSION, type JamSong, MAX_MEMBERS, newCode, REACTIONS, type ServerMessage } from "./protocol";
import { JamRelay, type Peer, type PeerInfo } from "./relay";
import { JamRoom } from "./room";

const FRIENDS = ["Maya", "Theo", "Juno"];
/** Who else can be asked to come. Together with the person and the first three, that fills a Jam. */
const MORE = ["Ravi", "Noor", "Elif", "Sam", "Kaito", "Lucía", "Bo", "Ines", "Tomasz", "Ada", "Wren", "Otto"];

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
  /** What each friend last saw of a duel. */
  private readonly duelSeen: (string | undefined)[] = [];

  /** The one whose connection this page has. */
  private own: { peer: DemoPeer; socket: JamSocket } | null = null;
  private readonly friends: DemoPeer[] = [];
  private begun = false;
  private cut = false;

  /** With `friendHosts`, one of them was there before. */
  constructor(private readonly songs: readonly Pick<JamSong, "title" | "artist" | "album" | "durationMs">[], private readonly friendHosts = false) {
    this.timers.add(window.setInterval(() => this.relay.wake(Date.now()), 500));
  }

  /** What the page uses instead of a WebSocket. */
  open(): JamSocket {
    if (this.cut) throw new Error("There's no connection.");
    // A lost connection comes back, and only leaving ends the Jam
    const socket: JamSocket = { send: () => {}, close: () => this.own?.socket === socket && this.stop(), onopen: null, onmessage: null, onclose: null };
    const peer = new DemoPeer(
      (data) => this.later(0, () => socket.onmessage?.({ data })),
      (code) => this.later(0, () => {
        this.stop();
        socket.onclose?.({ code });
      })
    );
    this.peers.push(peer);
    this.own = { peer, socket };
    const again = this.begun;
    this.begun = true;
    if (this.friendHosts && !again) this.join(FRIENDS[0], 0);
    socket.send = (text) => this.relay.message(peer, text, Date.now());
    this.later(150, () => {
      socket.onopen?.();
      if (again) return;
      FRIENDS.forEach((name, i) => {
        if (i > 0 || !this.friendHosts) this.later(900 + i * 1100, () => this.join(name, i));
      });
    });
    return socket;
  }

  // ---- What the dev tools make happen ----

  /** The name of who comes, or null when the Jam is full. */
  addFriend(): string | null {
    const here = this.relay.room.state().members;
    const name = [...FRIENDS, ...MORE].find((n) => !here.some((m) => m.name === n));
    if (!name || here.length >= MAX_MEMBERS) return null;
    this.join(name, this.friends.length);
    return name;
  }

  /** The newest one leaves. False when nobody is left. */
  removeFriend(): boolean {
    const friend = this.friends.pop();
    if (friend) this.say(friend, { type: "leave" });
    return Boolean(friend);
  }

  /** Everyone does the same, as far as the Jam lets them. */
  everyFriend(what: (song: number | null) => ClientMessage) {
    const song = this.relay.room.state().now?.song.id ?? null;
    for (const friend of this.friends) this.say(friend, what(song));
  }

  addSong() {
    const friend = pick(this.friends);
    if (friend) this.say(friend, { type: "add", song: this.anySong(), positionMs: 0 });
  }

  /** The person's connection breaks, and can't come back for this long. The friends stay. */
  disconnect(ms: number) {
    const { own } = this;
    if (!own) return;
    this.own = null;
    this.cut = true;
    this.later(ms, () => (this.cut = false));
    this.relay.closed(own.peer, Date.now());
    // Not one of the codes that say it's over
    own.socket.onclose?.({ code: 1006 });
  }

  /** The server closes the connection for good. */
  end(why: CloseReason) {
    const { own } = this;
    this.stop();
    own?.socket.onclose?.({ code: CLOSED[why] });
  }

  private join(name: string, place: number) {
    const friend = new DemoPeer((text) => this.answer(friend, JSON.parse(text) as ServerMessage, place));
    this.peers.push(friend);
    this.friends.push(friend);
    this.say(friend, { type: "join", version: JAM_VERSION, name, duels: true });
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
    const { duel } = message.state;
    const me = friend.info.member;
    if (duel && me !== null && duel.phase !== this.duelSeen[place]) {
      const mine = duel.by.includes(me);
      if (duel.phase === "picking" && mine) this.later(3000 + Math.random() * 5000, () => this.say(friend, { type: "duelPick", song: this.anySong(duel.theme) }));
      if (duel.phase === "voting" && !mine) this.later(2000 + Math.random() * 6000, () => this.say(friend, { type: "duelVote", side: pick([0, 1] as const) }));
    }
    if (duel !== undefined) this.duelSeen[place] = duel?.phase;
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

  /** One that fits the theme, when there is one. */
  private anySong(theme?: string): JamSong {
    const fitting = theme === undefined ? [] : this.songs.filter((song) => fitsTheme(theme, song));
    const { title, artist, album, durationMs } = pick(fitting.length > 0 ? fitting : this.songs);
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
    this.own = null;
    for (const timer of this.timers) window.clearTimeout(timer);
    this.timers.clear();
  }
}
