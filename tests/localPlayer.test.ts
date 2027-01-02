import { afterAll, afterEach, beforeAll, beforeEach, expect, test } from "bun:test";
import type { Deck, tagBytes as tagBytesType } from "../src/lib/local/deck";
import type { LocalPlayer } from "../src/lib/local/localPlayer";
import { DEFAULT_SOUND } from "../src/lib/local/sound";
import type { LocalPlayerState, LocalTrack } from "../src/lib/local/types";

/** Files that can't be opened. "all" is a drive that was unplugged. */
let missing: Set<string> | "all" = new Set();

class FakeAudio extends EventTarget {
  currentTime = 0;
  duration = NaN;
  volume = 1;
  playbackRate = 1;
  readyState = 0;
  paused = true;
  preload = "";
  private name = "";
  set src(url: string) {
    this.name = url;
    this.currentTime = 0;
    setTimeout(() => {
      if (this.name !== url) return;
      const broken = missing === "all" || missing.has(url);
      this.duration = broken ? NaN : 200;
      this.readyState = broken ? 0 : 4;
      if (!broken && !this.paused && !this.currentTime) this.currentTime = 1;
      this.dispatchEvent(new Event(broken ? "error" : "timeupdate"));
    });
  }
  removeAttribute() {
    this.name = "";
  }
  load() {}
  canPlayType() {
    return "maybe";
  }
  async play() {
    this.paused = false;
  }
  pause() {
    this.paused = true;
  }
}

const fakes: Record<string, unknown> = {
  Audio: FakeAudio,
  HTMLMediaElement: { HAVE_FUTURE_DATA: 3 },
  localStorage: { getItem: () => null, setItem: () => {}, removeItem: () => {} },
  fetch: async () => new Response(null, { status: 404 }),
};
const real = new Map<string, PropertyDescriptor | undefined>();

let player: LocalPlayer;
let state: LocalPlayerState;
let errors: string[];
let Player: typeof LocalPlayer;
let Decks: typeof Deck;
let tagBytes: typeof tagBytesType;

const song = (name: string): LocalTrack => ({ path: name, title: name, artist: "A", album: "B", durationMs: 200_000 }) as LocalTrack;
const names = (tracks: LocalTrack[]) => tracks.map((t) => t.title).join("");
const settle = () => new Promise((done) => setTimeout(done, 60));

beforeAll(async () => {
  const fakeWindow = Object.assign(new EventTarget(), {
    setTimeout, clearTimeout, setInterval, clearInterval,
    location: { search: "", hash: "", pathname: "/", hostname: "localhost", href: "http://localhost/" },
    __TAURI_INTERNALS__: { invoke: async () => null, convertFileSrc: (path: string) => path },
  });
  for (const [key, value] of Object.entries({ ...fakes, window: fakeWindow })) {
    real.set(key, Object.getOwnPropertyDescriptor(globalThis, key));
    Object.defineProperty(globalThis, key, { value, configurable: true, writable: true });
  }
  Player = (await import("../src/lib/local/localPlayer")).LocalPlayer;
  ({ Deck: Decks, tagBytes } = await import("../src/lib/local/deck"));
});

afterAll(() => {
  for (const [key, old] of real) {
    if (old) Object.defineProperty(globalThis, key, old);
    else delete (globalThis as Record<string, unknown>)[key];
  }
});

beforeEach(() => {
  missing = new Set();
  errors = [];
  player = new Player({ onChange: (s) => (state = s), onError: (e) => errors.push(e), onNext: () => player.next(), onPrevious: () => player.previous(), onSeek: (ms) => player.seek(ms) });
});

// Its timers would otherwise run on into other tests, where the stand-ins are gone
afterEach(async () => {
  player.stop();
  await settle();
});

test("a drive that goes away pauses the music and keeps the whole queue", async () => {
  missing = "all";
  const songs = Array.from({ length: 3000 }, (_, i) => song(`${i}.mp3`));
  player.play(songs, { startIndex: 5 });
  await settle();
  expect(state.isPlaying).toBe(false);
  expect(state.current?.title).toBe("5.mp3");
  expect([state.history.length, state.upcoming.length]).toEqual([5, 2994]);
  expect(state.durationMs).toBe(200_000);
  expect(errors).toHaveLength(3);
  expect(errors[2]).toContain("Glint paused");

  // Trying again while it's still away changes nothing
  player.toggle();
  await settle();
  expect([state.isPlaying, state.current?.title, state.upcoming.length]).toEqual([false, "5.mp3", 2994]);

  // The drive is back
  missing = new Set();
  player.toggle();
  await settle();
  expect([state.isPlaying, state.current?.title, state.positionMs]).toEqual([true, "5.mp3", 1000]);
});

test("undo brings back the queue that a single song replaced, at its place", async () => {
  player.play([..."abcd"].map(song), { startIndex: 1 });
  await settle();
  player.seek(90_000);
  player.play([song("x")]);
  await settle();
  expect([state.current?.title, state.upcoming.length, state.canUndo]).toEqual(["x", 0, true]);
  player.undo();
  await settle();
  expect([names(state.history), state.current?.title, names(state.upcoming), state.isPlaying]).toEqual(["a", "b", "cd", true]);
  expect(Math.round(state.positionMs / 1000)).toBe(90);
  expect(state.canUndo).toBe(false);

  // A paused queue comes back paused
  player.toggle();
  player.play([song("x")]);
  await settle();
  player.undo();
  await settle();
  expect([state.current?.title, state.isPlaying, Math.round(state.positionMs / 1000)]).toEqual(["b", false, 90]);
});

test("the volume still changes when there's no room to save it", async () => {
  player.play([song("a")]);
  await settle();
  const { localStorage } = globalThis;
  Object.defineProperty(globalThis, "localStorage", {
    value: { setItem: () => { throw new DOMException("Full", "QuotaExceededError"); } }, configurable: true, writable: true,
  });
  player.setVolume(30);
  Object.defineProperty(globalThis, "localStorage", { value: localStorage, configurable: true, writable: true });
  expect(state.volume).toBe(30);
});

test("the alarm's level is a part of the volume, also for the next song", async () => {
  player.play([song("a"), song("b")]);
  await settle();
  const loud = () => player["deck"].audio.volume;
  player.setVolume(60);
  const full = loud();
  player.setRise(0.25);
  expect(loud()).toBeCloseTo(full / 4);
  expect(state.volume).toBe(60);
  player.next();
  await settle();
  expect(loud()).toBeCloseTo(full / 4);
  player.setRise(1);
  expect(loud()).toBeCloseTo(full);
});

test("a song only counts as heard while it moves", async () => {
  player.play([song("a")]);
  await settle();
  const { audio } = player["deck"];
  player.seek(90_000);
  player.toggle();
  expect(player.isHeard()).toBe(false);
  // It was paused in the middle, and then the speakers are gone
  player.toggle();
  expect([player.isHeard(), player.isHeard()]).toEqual([false, false]);
  audio.currentTime = 91;
  expect(player.isHeard()).toBe(true);
  expect(player.isHeard()).toBe(false);
});

test("letting go of a record that was pushed past its end plays the next song", async () => {
  player.play([song("a"), song("b")]);
  await settle();
  const hand = (speed: number | null) => window.dispatchEvent(new CustomEvent("glint:scratch", { detail: { speed } }));
  const { audio } = player["deck"];
  hand(3);
  Object.assign(audio, { ended: true, currentTime: 200 });
  audio.dispatchEvent(new Event("ended"));
  expect(state.current?.title).toBe("a");
  hand(null);
  await settle();
  expect(state.current?.title).toBe("b");
});

test("a song without a known length plays until it's over", async () => {
  player.play([{ ...song("a"), durationMs: 0 }, song("b")]);
  await settle();
  const { audio } = player["deck"];
  audio.duration = Infinity;
  for (audio.currentTime = 2; audio.currentTime < 5; audio.currentTime++) audio.dispatchEvent(new Event("timeupdate"));
  await settle();
  expect(state.current?.title).toBe("a");
  audio.dispatchEvent(new Event("ended"));
  await settle();
  expect(state.current?.title).toBe("b");
});

test("a damaged spot doesn't start the song over, and it stays in the queue", async () => {
  const before = globalThis.fetch;
  globalThis.fetch = (async () => new Response("the whole file")) as unknown as typeof fetch;
  player.play([song("a"), song("b")]);
  await settle();
  const { audio } = player["deck"];
  audio.currentTime = 120;
  audio.dispatchEvent(new Event("timeupdate"));
  audio.dispatchEvent(new Event("error"));
  await settle();
  // Read in another way, from the same place
  expect([state.current?.title, Math.round(player.state().positionMs / 1000), errors.length]).toEqual(["a", 120, 0]);
  audio.dispatchEvent(new Event("error"));
  await settle();
  expect([names(state.history), state.current?.title, state.isPlaying]).toEqual(["a", "b", true]);
  expect(errors).toEqual(["“a” has a damaged spot, so Glint couldn't play it to the end."]);

  // The last one waits, and can be played again
  audio.dispatchEvent(new Event("error"));
  await settle();
  audio.dispatchEvent(new Event("error"));
  await settle();
  expect([state.current?.title, state.isPlaying]).toEqual(["b", false]);
  player.toggle();
  await settle();
  expect([state.current?.title, state.isPlaying, player["deck"].failed]).toEqual(["b", true, false]);
  globalThis.fetch = before;
});

test("one missing song is skipped and stays out, so Previous works", async () => {
  missing = new Set(["b"]);
  player.play([..."abcd"].map(song), { startIndex: 0 });
  await settle();
  player.next();
  await settle();
  expect([names(state.history), state.current?.title, names(state.upcoming), state.isPlaying]).toEqual(["a", "c", "d", true]);
  expect(errors).toHaveLength(1);
});

test("a missing song at the end of the queue doesn't empty it", async () => {
  missing = new Set(["b"]);
  player.play([song("a"), song("b")], { startIndex: 1 });
  await settle();
  expect([names(state.history), state.current?.title, state.isPlaying]).toEqual(["a", "b", false]);
});

test("Next still goes on after the player gave up", async () => {
  missing = new Set(["a", "b", "c"]);
  player.play([..."abcd"].map(song), { startIndex: 0 });
  await settle();
  expect(state.current?.title).toBe("a");
  player.next();
  await settle();
  expect([state.current?.title, state.isPlaying]).toEqual(["d", true]);
});

test("the position stays while a song opens again, and a jump in the meantime counts", async () => {
  player.play([song("a.mp3")]);
  await settle();
  const { deck } = player as unknown as { deck: { reopen: () => void; positionMs: number; audio: { currentTime: number } } };
  player.seek(90_000);
  deck.reopen();
  expect(player.state().positionMs).toBe(90_000);
  player.seek(120_000);
  expect(player.state().positionMs).toBe(120_000);
  await new Promise((done) => setTimeout(done));
  expect(deck.audio.currentTime).toBe(120);
});

test("says how fast the song really moves, and takes off the way to the ears", async () => {
  player.play([song("a.mp3")]);
  await settle();
  player.seek(50_000);
  const inside = player as unknown as { tape: number; rack: unknown };
  inside.rack = { delay: 0.2, hold() {}, rest() {}, resume() {}, setPadPitch() {} };
  expect([player.state().positionMs, player.state().speed]).toEqual([49_800, 1]);
  inside.tape = 0.5;
  expect([player.state().positionMs, player.state().speed]).toEqual([49_900, 0.5]);
  inside.tape = 1;
  player.toggle();
  expect(player.state().positionMs).toBe(50_000);
});

test("another next song gets its beat looked for too", async () => {
  const inside = player as unknown as {
    rack: unknown;
    listener: { stop: () => void } | null;
    spare: { readStart: () => Promise<ArrayBuffer | null> };
    pick: (from: LocalTrack, to: LocalTrack) => { style: string };
    findBeats: (picked: unknown) => void;
  };
  player.setSound({ ...DEFAULT_SOUND, transition: "beat" });
  inside.rack = { listenTo: () => null, context: { sampleRate: 48_000 }, hold: () => {}, rest: () => {}, setTail: () => {}, setBeat: () => {}, resume: () => {}, setPadPitch: () => {}, delay: 0 };
  let looks = 0;
  inside.spare.readStart = async () => (looks++, null);
  const [a, b, c] = ["a", "b", "c"].map((name) => ({ ...song(name), bpm: 120 }));
  for (const next of [b, b, c, c]) inside.findBeats(inside.pick(a, next));
  expect(looks).toBe(2);
  inside.listener?.stop();
});

test("a large cover in front of the sound isn't mistaken for it", async () => {
  const mp3 = new Uint8Array(64);
  mp3.set([0x49, 0x44, 0x33, 4, 0, 0, 0, 0x7a, 0x12, 0x00]);
  expect(tagBytes(mp3)).toBe(10 + 0x7a * 128 * 128 + 0x12 * 128);
  const flac = new Uint8Array(64);
  flac.set([0x66, 0x4c, 0x61, 0x43, 0, 0, 0, 34]);
  // Its picture goes on past what was read
  flac.set([0x86, 0x20, 0, 5], 42);
  expect(tagBytes(flac)).toBe(46 + 0x200005);
  expect(tagBytes(new Uint8Array([0xff, 0xfb, 0x90, 0, 0, 0, 0, 0, 0, 0, 0]))).toBe(0);

  const deck = new Decks({ onChange: () => {}, onEnd: () => {}, onFail: () => {} });
  const size = 10 + 0x7a * 16_384 + 0x12 * 128 + 3000;
  const file = new Uint8Array(size + 500_000);
  file.set(mp3);
  const before = globalThis.fetch;
  globalThis.fetch = (async () => new Response(new ReadableStream({ start: (c) => { for (let at = 0; at < file.length; at += 65_536) c.enqueue(file.slice(at, at + 65_536)); c.close(); } }))) as unknown as typeof fetch;
  const read = await deck.readStart(3000);
  globalThis.fetch = before;
  expect(read!.byteLength).toBeGreaterThanOrEqual(size);
  expect(read!.byteLength).toBeLessThan(size + 65_536);
});

test("pausing and playing go softly where they can be seen, and at once elsewhere", async () => {
  const page = { hidden: false };
  Object.assign(globalThis, { document: page });
  try {
    player.play([song("a"), song("b")], { startIndex: 0 });
    await settle();
    const { audio } = (player as unknown as { deck: Deck }).deck;
    const full = audio.volume;
    player.toggle();
    // Everything else knows right away
    expect([state.isPlaying, audio.paused]).toEqual([false, false]);
    await settle();
    expect(audio.volume).toBeLessThan(full);
    // Changing your mind goes on from there
    player.toggle();
    await settle();
    await settle();
    expect([state.isPlaying, audio.paused, audio.volume]).toEqual([true, false, full]);
    player.toggle();
    await settle();
    await settle();
    expect([audio.paused, audio.volume]).toEqual([true, full]);
    player.toggle();
    expect([audio.paused, audio.volume]).toEqual([false, 0]);
    // Another song doesn't wait for it
    player.next();
    expect(audio.volume).toBe(full);
    page.hidden = true;
    player.toggle();
    expect(audio.paused).toBe(true);
  } finally {
    Reflect.deleteProperty(globalThis, "document");
  }
});
