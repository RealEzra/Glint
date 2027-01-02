/** The whole of Glint's side of a Jam, with its real stores and player, and a friend in the same real room. Only the sound and the network are stand-ins. */
import { afterAll, afterEach, beforeAll, beforeEach, expect, setDefaultTimeout, test } from "bun:test";
import { JamConnection, type JamSocket } from "../src/lib/jam/connection";
import { type ClientMessage, JAM_VERSION, type ServerMessage } from "../src/lib/jam/protocol";
import { JamRelay, type Peer, type PeerInfo } from "../src/lib/jam/relay";
import { JamRoom, KEEP_PLACE_MS } from "../src/lib/jam/room";
import type { LocalTrack } from "../src/lib/local/types";
import { forgetModules } from "./freshModules";

setDefaultTimeout(15_000);
const CODE = "ABCD2345";
const SONG_S = 200;

let audios: FakeAudio[] = [];
class FakeAudio extends EventTarget {
  duration = NaN;
  volume = 1;
  playbackRate = 1;
  readyState = 0;
  paused = true;
  name = "";
  private at = 0;
  private since = 0;
  constructor() {
    super();
    audios.push(this);
  }
  get currentTime() {
    return this.at + (this.paused || !this.readyState ? 0 : (performance.now() - this.since) / 1000);
  }
  set currentTime(at: number) {
    this.at = at;
    this.since = performance.now();
    if (at >= this.duration) this.finish();
    else if (this.readyState) this.tell("seeked");
  }
  set src(url: string) {
    this.name = url;
    this.at = 0;
    this.readyState = 0;
    setTimeout(() => {
      if (this.name !== url) return;
      this.duration = SONG_S;
      this.since = performance.now();
      this.readyState = 4;
      this.tell("timeupdate");
    });
  }
  private ending: ReturnType<typeof setTimeout> | undefined;
  /** It ends by itself. */
  private plan() {
    clearTimeout(this.ending);
    if (!this.paused && this.readyState) this.ending = setTimeout(() => this.finish(), (this.duration - this.currentTime) * 1000);
  }
  private finish() {
    this.at = this.duration;
    this.paused = true;
    this.tell("ended");
  }
  private tell(event: string) {
    this.plan();
    setTimeout(() => this.dispatchEvent(new Event(event)));
  }
  removeAttribute() {
    this.name = "";
    this.readyState = 0;
  }
  load() {}
  canPlayType() {
    return "maybe";
  }
  async play() {
    if (!this.paused) return;
    this.since = performance.now();
    this.paused = false;
    this.tell("play");
  }
  pause() {
    if (this.paused) return;
    this.at = this.currentTime;
    this.paused = true;
    this.tell("pause");
  }
}
const sounding = () => audios.filter((a) => !a.paused && a.name).map((a) => a.name);

let room: JamRoom;
let relay: JamRelay;
let peers: Peer[] = [];
/** Glint's latest connection. */
let socket: FakeSocket;
let sent: ClientMessage[] = [];

function makePeer(send: (text: string) => void, close: (code: number) => void = () => {}): Peer {
  const peer: Peer = { key: {}, info: { member: null, since: Date.now() } as PeerInfo, setInfo: (info) => (peer.info = info), send, close };
  peers.push(peer);
  return peer;
}

class FakeSocket implements JamSocket {
  onopen: JamSocket["onopen"] = null;
  onmessage: JamSocket["onmessage"] = null;
  onclose: JamSocket["onclose"] = null;
  private peer = makePeer(
    (data) => setTimeout(() => this.onmessage?.({ data }), 5),
    (code) => setTimeout(() => this.onclose?.({ code }), 5)
  );
  constructor() {
    socket = this;
    setTimeout(() => this.onopen?.());
  }
  /** The network is gone. */
  drop() {
    this.close();
    this.onclose?.({ code: 1006 });
  }
  send(text: string) {
    if (text !== "ping") sent.push(JSON.parse(text) as ClientMessage);
    relay.message(this.peer, text, Date.now());
  }
  close() {
    relay.closed(this.peer, Date.now());
  }
}

/** Someone else in the Jam. */
function friend(name: string) {
  const heard: ServerMessage[] = [];
  const peer = makePeer((text) => heard.push(JSON.parse(text) as ServerMessage));
  const say = (message: ClientMessage) => relay.message(peer, JSON.stringify(message), Date.now());
  say({ type: "join", version: JAM_VERSION, name });
  const add = (title: string) => say({ type: "add", song: { title, artist: "A", album: "B", durationMs: SONG_S * 1000 }, positionMs: 0 });
  return { say, add, heard, id: () => peer.info.member! };
}

const keys = new Map<string, (details: { seekTime?: number }) => void>();
const press = (key: string, details = {}) => keys.get(key)!(details);
const fakes: Record<string, unknown> = {
  Audio: FakeAudio,
  HTMLMediaElement: { HAVE_FUTURE_DATA: 3 },
  MediaMetadata: class {},
  WebSocket: FakeSocket,
  localStorage: { getItem: (key: string) => (key === "glint_jam_name" ? "Ann" : null), setItem: () => {}, removeItem: () => {} },
  sessionStorage: { getItem: () => null, setItem: () => {}, removeItem: () => {} },
  document: Object.assign(new EventTarget(), { hidden: false }),
  fetch: async () => Response.json({ code: CODE }),
};
const real = new Map<string, PropertyDescriptor | undefined>();
const song = (title: string): LocalTrack => ({ path: title, title, artist: "A", album: "B", durationMs: SONG_S * 1000 }) as LocalTrack;

/** What the computer finds in a dropped folder. */
let files: LocalTrack[] = [];

let useJamStore: typeof import("../src/store/jamStore").useJamStore;
let usePlayerStore: typeof import("../src/store/playerStore").usePlayerStore;

const jam = () => useJamStore.getState();
const wait = (ms: number) => new Promise((done) => setTimeout(done, ms));
async function until(what: string, ready: () => boolean, ms = 3500) {
  for (const end = Date.now() + ms; Date.now() < end; await wait(5)) if (ready()) return;
  throw new Error(`Waited too long for: ${what}`);
}
const plays = (title: string) => until(`${title} to play`, () => room.state().now?.song.title === title && sounding().join() === title && usePlayerStore.getState().isPlaying);

/** What the player still wanted to do later, such as saving its queue. */
const timers = new Set<ReturnType<typeof setTimeout>>();
const later = (run: () => void, ms?: number) => {
  const timer = setTimeout(run, ms);
  timers.add(timer);
  return timer;
};

beforeAll(async () => {
  forgetModules();
  const fakeWindow = Object.assign(new EventTarget(), {
    setTimeout: later, clearTimeout, setInterval, clearInterval,
    location: { search: "", hash: "", pathname: "/", hostname: "localhost", href: "http://localhost/" },
    __TAURI_INTERNALS__: {
      invoke: async (command: string) => (command === "load_local_media" ? files : null),
      convertFileSrc: (path: string) => path,
      transformCallback: () => 0,
      metadata: { currentWindow: { label: "main" }, currentWebview: { label: "main", windowLabel: "main" } },
    },
  });
  for (const [key, value] of Object.entries({ ...fakes, window: fakeWindow })) {
    real.set(key, Object.getOwnPropertyDescriptor(globalThis, key));
    Object.defineProperty(globalThis, key, { value, configurable: true, writable: true });
  }
  const setActionHandler = (key: string, handler: () => void) => keys.set(key, handler);
  Object.defineProperty(navigator, "mediaSession", { value: { setActionHandler, metadata: null }, configurable: true });
  ({ useJamStore } = await import("../src/store/jamStore"));
  ({ usePlayerStore } = await import("../src/store/playerStore"));
  const { useLibraryStore } = await import("../src/store/libraryStore");
  useLibraryStore.setState({ status: "ready", tracks: ["One", "Two", "Three", "Four"].map(song) });
});

afterAll(() => {
  timers.forEach(clearTimeout);
  forgetModules();
  delete (navigator as unknown as Record<string, unknown>).mediaSession;
  for (const [key, old] of real) {
    if (old) Object.defineProperty(globalThis, key, old);
    else delete (globalThis as Record<string, unknown>)[key];
  }
});

let waking: ReturnType<typeof setInterval>;
beforeEach(async () => {
  peers = [];
  sent = [];
  room = JamRoom.create(CODE, Date.now());
  relay = new JamRelay(room, () => peers);
  waking = setInterval(() => relay.wake(Date.now()), 20);
  await jam().start();
  await until("the Jam", () => jam().phase === "on");
  sent = [];
});

afterEach(async () => {
  jam().leave();
  usePlayerStore.getState().stopLocal();
  clearInterval(waking);
  await wait(60);
});

test("the code starts hidden in every Jam", async () => {
  expect(jam()).toMatchObject({ code: CODE, codeShown: false });
  jam().showCode(true);
  expect(jam().codeShown).toBe(true);
  jam().leave();
  expect(jam().codeShown).toBe(false);
  // Shown while typing a friend's code, which doesn't count for the Jam itself
  jam().showCode(true);
  await jam().start();
  await until("the next Jam", () => jam().phase === "on");
  expect(jam().codeShown).toBe(false);
});

test("the media keys do what Glint's own buttons do", async () => {
  const guest = friend("Ben");
  for (const title of ["One", "Two", "Three"]) guest.add(title);
  await plays("One");
  press("nexttrack");
  await plays("Two");
  press("seekto", { seekTime: 100 });
  await until("the jump", () => room.state().now!.positionMs >= 100_000);
  expect(usePlayerStore.getState().progressMs).toBeGreaterThan(99_000);
  press("previoustrack");
  await until("the start", () => room.state().now!.positionMs === 0);
  expect(room.state().now).toMatchObject({ playing: true, song: { title: "Two" } });

  // Without the controls it's a vote, and their own music goes on
  jam().send({ type: "host", member: guest.id() });
  await until("another host", () => jam().host === guest.id());
  press("nexttrack");
  await until("the vote", () => jam().votes.includes(jam().you!));
  press("previoustrack");
  await wait(1200);
  expect(room.state().now).toMatchObject({ playing: true, song: { title: "Two" } });
  expect(sounding()).toEqual(["Two"]);
});

test("an earlier queue can't come back in the middle of a Jam", async () => {
  jam().leave();
  const { playLocalTracks } = usePlayerStore.getState();
  const { useMessageStore } = await import("../src/store/messageStore");
  await playLocalTracks(["Three", "Four"].map(song));
  await playLocalTracks([song("One")]);
  expect(useMessageStore.getState().message).toMatchObject({ text: "Playing “One” instead of your queue" });
  expect(usePlayerStore.getState().canUndoQueue).toBe(true);
  await jam().start();
  await until("the Jam", () => jam().phase === "on");
  expect([usePlayerStore.getState().canUndoQueue, useMessageStore.getState().message?.undo]).toEqual([false, undefined]);
  await plays("One");
  friend("Ben").add("Two");
  await until("the song", () => jam().queue.length > 0);
  void usePlayerStore.getState().nextTrack();
  await plays("Two");
  await usePlayerStore.getState().playLocalTracks(["Three", "Four"].map(song));
  await usePlayerStore.getState().playLocalTracks([song("One")]);
  expect([usePlayerStore.getState().canUndoQueue, useMessageStore.getState().message?.undo]).toEqual([false, undefined]);
  jam().leave();
  expect(usePlayerStore.getState().playLocalTracks).toBe(playLocalTracks);
});

const file = (name: string, durationMs = SONG_S * 1000): LocalTrack => ({ path: `/beats/${name}.wav`, title: name, artist: "Unknown Artist", album: "", durationMs }) as LocalTrack;

test("a dropped folder goes into the Jam, and plays although it isn't in the library", async () => {
  files = ["Beat 10", "Beat 2", "Beat 1"].map((name) => file(name));
  const { openLocalPaths } = usePlayerStore.getState();
  expect(await openLocalPaths(["/beats"])).toBe(null);
  await until("the folder", () => room.state().queue.length === 2);
  expect([room.state().now!.song.title, ...room.state().queue.map((s) => s.title)]).toEqual(["Beat 1", "Beat 2", "Beat 10"]);
  // Nobody hears where the files are
  expect(JSON.stringify(sent)).not.toContain("/beats");
  await until("the song", () => sounding().join() === "/beats/Beat 1.wav");
  jam().leave();
  expect(usePlayerStore.getState().openLocalPaths).not.toBe(openLocalPaths);
});

test("a big folder is shown first, and then goes in little by little, up to the limit", async () => {
  files = Array.from({ length: 42 }, (_, i) => file(`Take ${i + 1}`));
  await usePlayerStore.getState().openLocalPaths(["/beats"]);
  expect(jam().chosen?.length).toBe(42);
  expect(room.state().now).toBe(null);
  const chosen = jam().chosen!;
  jam().choose(null);
  jam().add(chosen);
  await until("the first ones", () => room.state().queue.length === 9);
  await until("all of them", () => room.state().queue.length === 29, 8000);
  await wait(400);
  expect(room.state().queue.length).toBe(29);
  expect(room.state().queue.at(-1)!.title).toBe("Take 30");
  const { useMessageStore } = await import("../src/store/messageStore");
  expect(useMessageStore.getState().message?.text).toBe("Added the first 30 songs to the Jam. There's no room for more right now.");
  expect(jam().phase).toBe("on");
});

test("leaving stops songs that are still on their way", async () => {
  jam().add(Array.from({ length: 20 }, (_, i) => file(`Take ${i + 1}`)));
  await until("the first ones", () => room.state().queue.length === 9);
  jam().leave();
  const count = sent.length;
  await wait(600);
  expect(sent.length).toBe(count);
});

test("two quick presses skip two songs", async () => {
  const guest = friend("Ben");
  for (const title of ["One", "Two", "Three"]) guest.add(title);
  await plays("One");
  press("nexttrack");
  press("nexttrack");
  await plays("Three");
  await wait(1200);
  expect([room.state().now!.playing, jam().follow.has, jam().follow.following]).toEqual([true, "yes", "jam"]);
});

test("the same song twice in a row plays twice, also after the queue ran out", async () => {
  const guest = friend("Ben");
  guest.add("One");
  guest.add("One");
  await plays("One");
  const first = room.state().now!.song.id;
  // Once the player has settled
  await wait(1100);
  jam().send({ type: "seek", positionMs: SONG_S * 1000 - 300 });
  await until("the second time", () => room.state().now?.song.id !== first);
  await plays("One");
  await wait(1200);
  expect([room.state().now!.playing, jam().follow.following, sounding()]).toEqual([true, "jam", ["One"]]);
  expect(usePlayerStore.getState().progressMs).toBeLessThan(4000);

  jam().send({ type: "seek", positionMs: SONG_S * 1000 - 300 });
  await until("the end", () => room.state().now === null && sounding().length === 0);
  guest.add("One");
  await plays("One");
  await wait(1200);
  expect([room.state().now!.playing, jam().follow.following, sounding()]).toEqual([true, "jam", ["One"]]);
});

test("holding an arrow key on the seek bar tells the others once, and stays where it went", async () => {
  const guest = friend("Ben");
  guest.add("One");
  guest.add("Two");
  await plays("One");
  await wait(1100);
  sent = [];
  const { seek } = usePlayerStore.getState();
  const startedAt = Date.now();
  let at = 0;
  // The first press, a pause, and then the key repeats
  void seek((at += 1000));
  await wait(400);
  while (Date.now() - startedAt < 2600) {
    void seek((at += 1000));
    await wait(33);
    // Nothing moves it back in between
    expect(usePlayerStore.getState().progressMs).toBeGreaterThan(at - 1500);
  }
  await until("the last place", () => Math.abs(room.state().now!.positionMs - at) < 400);
  const seeks = sent.filter((m) => m.type === "seek");
  expect(seeks.length).toBeLessThanOrEqual(2);
  await wait(1100);
  expect(audios.find((a) => !a.paused)!.currentTime * 1000).toBeGreaterThan(at + 1000);
  expect([jam().phase, jam().follow.following, room.state().now!.playing]).toEqual(["on", "jam", true]);

  // What's pressed right after it comes after it
  void seek(120_000);
  void usePlayerStore.getState().nextTrack();
  await plays("Two");
  await wait(400);
  expect(room.state().now!.positionMs).toBe(0);
});

test("a jump on the lock screen reaches the others while Android has the page's timers asleep", async () => {
  friend("Ben").add("One");
  await plays("One");
  await wait(1100);
  sent = [];
  const now = Date.now;
  try {
    void usePlayerStore.getState().seek(100_000);
    window.dispatchEvent(new Event("glint-jam-tick"));
    // They may still be moving
    expect(sent.filter((m) => m.type === "seek")).toEqual([]);
    Date.now = () => now() + 1000;
    window.dispatchEvent(new Event("glint-jam-tick"));
    expect(sent.filter((m) => m.type === "seek").length).toBe(1);
  } finally {
    Date.now = now;
  }
  await wait(400);
  expect(sent.filter((m) => m.type === "seek").length).toBe(1);
});

test("seeking past the end goes on to the next song", async () => {
  const guest = friend("Ben");
  guest.add("One");
  guest.add("Two");
  await plays("One");
  await wait(1100);
  void usePlayerStore.getState().seek(SONG_S * 1000);
  await plays("Two");
  await wait(1200);
  expect([room.state().now!.playing, sounding()]).toEqual([true, ["Two"]]);
});

test("someone who sent too much gets their place back", async () => {
  const guest = friend("Ben");
  jam().send({ type: "settings", change: { locked: true } });
  const { you } = jam();
  // More than anyone could press
  for (let i = 0; i < 80; i++) jam().send({ type: "react", reaction: "🔥" });
  await until("the cut", () => jam().phase === "off");
  expect(jam().lost).toBe(CODE);
  jam().join(CODE);
  await until("the Jam again", () => jam().phase === "on" && jam().members.length === 2);
  expect(jam()).toMatchObject({ you, host: you, lost: null });
  jam().send({ type: "kick", member: guest.id() });
});

test("a laptop that was closed for too long comes back into its locked Jam", async () => {
  const guest = friend("Ben");
  guest.add("One");
  await plays("One");
  jam().send({ type: "settings", change: { locked: true } });
  const { you } = jam();
  await until("the song", () => room.state().members[0].has === "yes");
  socket.drop();
  await until("the loss", () => jam().phase === "reconnecting");
  room.tick(Date.now() + KEEP_PLACE_MS);
  expect(room.state().members.map((m) => m.name)).toEqual(["Ben"]);
  await until("the Jam again", () => jam().phase === "on");
  expect(jam().you).toBe(you);
  // The others see again that they have the song
  await until("the news", () => room.state().members.find((m) => m.id === jam().you)?.has === "yes");
  expect(sounding()).toEqual(["One"]);
});

test("only songs that were really sent count as added", async () => {
  friend("Ben");
  const { useMessageStore } = await import("../src/store/messageStore");
  const text = () => useMessageStore.getState().message?.text;
  jam().add([{ ...song("One"), durationMs: 4000 }]);
  expect(text()).toContain("from 5 seconds");
  jam().add([{ ...song("One"), durationMs: 4000 }, song("Two")]);
  expect(text()).toContain("“Two” to the Jam");
  await until("the song", () => room.state().now?.song.title === "Two");
  socket.drop();
  await until("the loss", () => jam().phase === "reconnecting");
  jam().add([song("Three")]);
  expect(text()).toContain("not connected");
  await until("the Jam again", () => jam().phase === "on");
});

test("chat can't request songs during a Jam", async () => {
  const { useStreamStore } = await import("../src/store/streamStore");
  const { answerChat } = await import("../src/lib/stream/chat");
  await usePlayerStore.getState().playLocalTracks([song("One")]);
  useStreamStore.setState({ rules: { ...useStreamStore.getState().rules, on: true, approve: false } });
  const ask = () => answerChat({ type: "stream", command: "request", user: "viewer", text: "Two A" } as never, { tracks: ["One", "Two"].map(song), loading: false });
  sent = [];
  expect(await ask()).toContain("during a Jam");
  expect(sent.filter((m) => m.type === "add")).toEqual([]);
  jam().leave();
  expect(await ask()).toContain("Added");
});

test("a lost connection comes back with the phone's own clock when timers run late", () => {
  const sockets: JamSocket[] = [];
  const open = () => {
    const made: JamSocket = { send: () => {}, close: () => {}, onopen: null, onmessage: null, onclose: null };
    sockets.push(made);
    return made;
  };
  const connection = new JamConnection({ open, name: "Ann", onMessage: () => {}, onConnected: () => {}, onEnd: () => {} });
  const now = Date.now;
  try {
    sockets[0].onclose!({ code: 1006 });
    connection.tick();
    expect(sockets.length).toBe(1);
    Date.now = () => now() + 5000;
    connection.tick();
    expect(sockets.length).toBe(2);
  } finally {
    Date.now = now;
    connection.leave();
  }
});

test("a phone keeps running during a Jam, but not for hours without music", async () => {
  jam().leave();
  const told: boolean[] = [];
  const buttons: boolean[] = [];
  const page = window as unknown as Record<string, unknown>;
  const screen = document as unknown as { hidden: boolean };
  const now = Date.now;
  // Android's own connection, which tells the page with events
  const lines = new Map<number, FakeSocket>();
  const event = (detail: object) => window.dispatchEvent(new CustomEvent("glint-jam-socket", { detail }));
  page.__GLINT_ANDROID__ = {
    getMediaSessionJson: () => "{}",
    setInJam: (on: boolean) => told.push(on),
    setJamButtons: (on: boolean) => buttons.push(on),
    openJamSocket: (id: number, code: string) => {
      expect(code).toBe(CODE);
      const line = new FakeSocket();
      lines.set(id, line);
      line.onopen = () => event({ id, type: "open" });
      line.onmessage = ({ data }) => event({ id, type: "message", data });
      line.onclose = ({ code }) => event({ id, type: "close", code });
      // Late news of an older connection
      event({ id: id - 1, type: "close", code: 4001 });
    },
    sendJamSocket: (id: number, text: string) => lines.get(id)!.send(text),
    closeJamSocket: (id: number) => lines.get(id)!.close(),
  };
  try {
    await jam().start();
    await until("the Jam", () => jam().phase === "on");
    expect(told).toEqual([true]);
    expect(lines.size).toBe(1);
    // It's lost, and comes back over Android again
    socket.drop();
    await until("the loss", () => jam().phase === "reconnecting");
    await until("the Jam again", () => jam().phase === "on");
    expect(lines.size).toBe(2);
    screen.hidden = true;
    document.dispatchEvent(new Event("visibilitychange"));
    window.dispatchEvent(new Event("glint-jam-tick"));
    expect(told).toEqual([true]);
    Date.now = () => now() + 31 * 60_000;
    window.dispatchEvent(new Event("glint-jam-tick"));
    expect(told).toEqual([true, false]);
    Date.now = now;
    screen.hidden = false;
    document.dispatchEvent(new Event("visibilitychange"));
    expect(told).toEqual([true, false, true]);
    jam().leave();
    expect(told).toEqual([true, false, true, false]);
    // The lock screen's buttons belong to the Jam all along
    expect(buttons).toEqual([true, false]);
  } finally {
    Date.now = now;
    screen.hidden = false;
    delete page.__GLINT_ANDROID__;
  }
});

test("the stars someone gave are still there after they looked at another page", async () => {
  const guest = friend("Ben");
  jam().send({ type: "settings", change: { aux: true } });
  guest.add("One");
  await plays("One");
  const { id } = jam().now!.song;
  jam().score(4);
  expect(jam().given).toEqual({ song: id, stars: 4 });
  await until("the score", () => jam().aux!.scored.includes(jam().you!));
  jam().leave();
  expect(jam().given).toBeNull();
});

// The last one, since the player store keeps Android's player from here on
test("Repeat is off for the Jam's songs, also on Android, which answers late", async () => {
  const guest = friend("Ben");
  guest.add("One");
  await plays("One");
  usePlayerStore.getState().cycleRepeat();
  expect(usePlayerStore.getState().repeat).toBe("context");
  guest.add("Two");
  void usePlayerStore.getState().nextTrack();
  await plays("Two");
  await until("Repeat to be off", () => usePlayerStore.getState().repeat === "off");

  const told: string[] = [];
  const service = { active: true, isPlaying: false, repeat: "context" };
  const phone = {
    getMediaSessionJson: () => "{}",
    startLocalPlayback: () => told.push("start"),
    getLocalPlaybackJson: () => JSON.stringify(service),
    getLocalQueueJson: () => JSON.stringify({ current: null, upcoming: [], history: [] }),
    controlLocalPlayback: (action: string, value: string) => action === "repeat" && told.push(value),
  };
  const page = window as unknown as Record<string, unknown>;
  page.__GLINT_ANDROID__ = phone;
  try {
    usePlayerStore.setState({ repeat: "context" });
    guest.add("Three");
    void usePlayerStore.getState().nextTrack();
    await until("the song to open", () => told.length > 0);
    await wait(50);
    expect(told).toEqual(["start", "off"]);

    // Two quick presses on the button are two steps, before the service has said anything
    const { AndroidPlayer } = await import("../src/lib/local/androidPlayer");
    const player = new AndroidPlayer();
    player.sync();
    player.setRepeat("track");
    expect(player.state().repeat).toBe("track");
    player.sync();
    expect(player.state().repeat).toBe("context");
  } finally {
    delete page.__GLINT_ANDROID__;
  }
});
