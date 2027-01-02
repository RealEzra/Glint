import { afterEach, beforeEach, expect, test } from "bun:test";
import type { Deck } from "../src/lib/local/deck";
import { LocalQueue } from "../src/lib/local/localQueue";
import type { SoundRack } from "../src/lib/local/soundRack";
import { type DecksView, faderLevels, TwoDecks } from "../src/lib/local/twoDecks";
import type { LocalTrack } from "../src/lib/local/types";

const song = (title: string) => ({ path: title, title, artist: "A", album: "B", durationMs: 200_000 }) as LocalTrack;

class FakeDeck {
  audio = { currentTime: 0, paused: true, ended: false, readyState: 4 };
  track: LocalTrack | null = null;
  rate = 1;
  fade = 1;
  bends = false;
  failed = false;
  ready = true;
  durationMs = 200_000;
  get positionMs() {
    return this.audio.currentTime * 1000;
  }
  async open(track: LocalTrack) {
    this.track = track;
    this.audio = { ...this.audio, currentTime: 0, paused: true, ended: false };
  }
  close() {
    this.track = null;
    this.audio.paused = true;
  }
  play() {
    this.audio.paused = false;
  }
  pause() {
    this.audio.paused = true;
  }
  seek(seconds: number) {
    this.audio.currentTime = seconds;
  }
  readStart = async () => null;
}

let clock = 0;
let tick: (() => void) | null = null;
const real = { now: performance.now, window: (globalThis as { window?: unknown }).window, media: (globalThis as { HTMLMediaElement?: unknown }).HTMLMediaElement };
beforeEach(() => {
  clock = 1000;
  performance.now = () => clock;
  Object.assign(globalThis, {
    HTMLMediaElement: { HAVE_METADATA: 1 },
    window: { setInterval: (then: () => void) => ((tick = then), 1), clearInterval: () => (tick = null), setTimeout: () => 0, clearTimeout: () => {} },
  });
});
afterEach(() => {
  performance.now = real.now;
  Object.assign(globalThis, { window: real.window, HTMLMediaElement: real.media });
});
const pass = (ms: number) => {
  for (let left = ms; left > 0; left -= 50) {
    clock += 50;
    tick?.();
  }
};

function setUp(titles: string) {
  const queue = new LocalQueue<LocalTrack>();
  queue.load([...titles].map(song), 0);
  let [main, other] = [new FakeDeck(), new FakeDeck()];
  const [first, second] = [main, other];
  void main.open(queue.current!);
  main.play();
  let playing = true;
  const levels = new Map<unknown, number>();
  const rack = { setLevel: (audio: unknown, level: number) => levels.set(audio === first.audio ? "left" : "right", level), setTone: () => {}, setLouder: () => {}, context: {} } as unknown as SoundRack;
  let view: DecksView | null = null;
  const decks = new TwoDecks({
    rack: () => rack,
    main: () => main as unknown as Deck,
    other: () => other as unknown as Deck,
    next: () => queue.peekNext(false),
    rate: () => 1,
    playing: () => playing,
    toggle: () => {
      playing = !playing;
      if (playing) main.play();
      else main.pause();
    },
    settle: () => {},
    handOver: () => {
      queue.lead(other.track!);
      [main, other] = [other, main];
      decks.check();
    },
    apply: () => {},
  });
  decks.onChange = (next) => (view = next);
  decks.open();
  return { decks, queue, first, second, levels, isPlaying: () => playing, main: () => main, view: () => view! };
}

test("the slider keeps the loudness, and its ends are silent", () => {
  for (let x = 0; x <= 1; x += 0.1) {
    const { left, right } = faderLevels(x);
    expect(left ** 2 + right ** 2).toBeCloseTo(1);
  }
  expect(faderLevels(0)).toEqual({ left: 1, right: 0 });
  expect(faderLevels(1)).toEqual({ left: 0, right: 1 });
});

test("the next song waits on the other side, and sliding over makes it the player's song", () => {
  const { decks, queue, first, second, view, main } = setUp("ABC");
  expect([view().left.track?.title, view().right.track?.title, view().left.main, view().right.playing]).toEqual(["A", "B", true, false]);
  decks.toggle("right");
  expect([first.audio.paused, second.audio.paused]).toEqual([false, false]);
  decks.setFader(0.5);
  pass(5000);
  expect(queue.current?.title).toBe("A");
  decks.setFader(1);
  pass(1000);
  // Still time to come back
  expect(queue.current?.title).toBe("A");
  pass(2500);
  expect(queue.current?.title).toBe("B");
  expect(main()).toBe(second);
  // The left side has the next one now
  expect([view().left.track?.title, view().left.playing, view().right.main, view().right.playing]).toEqual(["C", false, true, true]);
  expect(view().fader).toBe(1);
});

test("a song that ends hands over to the one that plays with it", () => {
  const { decks, queue, levels, isPlaying } = setUp("ABC");
  expect(decks.ended()).toBe(false);
  decks.toggle("right");
  expect(decks.ended()).toBe(true);
  pass(1000);
  expect([queue.current?.title, isPlaying(), levels.get("right"), levels.get("left")]).toEqual(["B", true, 1, 0]);
});

test("one record always plays on when the other is stopped", () => {
  const { decks, queue, isPlaying, first, second } = setUp("ABC");
  decks.toggle("right");
  decks.toggle("left");
  expect([queue.current?.title, isPlaying(), first.audio.paused, second.audio.paused]).toEqual(["B", true, true, false]);
  decks.toggle("right");
  expect(isPlaying()).toBe(false);
  // The left one was only stopped, so it can go on
  decks.check();
  decks.toggle("left");
  expect([queue.current?.title, isPlaying(), first.audio.paused, second.audio.paused]).toEqual(["A", true, false, true]);
  // Another song for the other side takes its place
  queue.playNext([song("X")]);
  decks.check();
  expect(second.track?.title).toBe("X");
});

test("going back and forth between two songs doesn't add them to the queue again", () => {
  const { decks, queue } = setUp("ABC");
  decks.toggle("right");
  for (const side of ["left", "right", "left", "right"] as const) {
    decks.toggle(side);
    decks.toggle(side);
  }
  const songs = queue.snapshot()!.songs.map((s) => s.title);
  expect([...songs].sort()).toEqual(["A", "B", "C"]);
  expect(queue.canUndo).toBe(false);
});

test("pausing the player holds both records, and they go on together", () => {
  const { decks, second } = setUp("AB");
  decks.toggle("right");
  decks.paused();
  expect(second.audio.paused).toBe(true);
  decks.check();
  expect(second.track?.title).toBe("B");
  decks.resumed();
  expect(second.audio.paused).toBe(false);
});

test("Next slides over, and leaving keeps the louder song with both decks at full volume", () => {
  const { decks, queue, levels } = setUp("ABCD");
  expect(decks.skip()).toBe(true);
  pass(2200);
  expect(queue.current?.title).toBe("B");
  decks.toggle("left");
  decks.setFader(0.2);
  decks.close();
  expect(queue.current?.title).toBe("C");
  expect([levels.get("left"), levels.get("right")]).toEqual([1, 1]);
  expect(decks.view()).toBeNull();
  expect(decks.skip()).toBe(false);
});

test("another next song goes onto the other side, but not over one that plays", () => {
  const { decks, queue, second } = setUp("ABC");
  queue.playNext([song("X")]);
  decks.check();
  expect(second.track?.title).toBe("X");
  decks.toggle("right");
  queue.playNext([song("Y")]);
  decks.check();
  expect(second.track?.title).toBe("X");
});

test("without a next song the other side stays empty", () => {
  const { decks, view } = setUp("A");
  expect(view().right.track).toBeNull();
  decks.toggle("right");
  decks.slide("right");
  pass(500);
  expect([view().right.playing, view().fader, decks.skip()]).toEqual([false, 0, false]);
});

test("a song that was still being read when the page closed is read again", async () => {
  const { decks, view, first } = setUp("AB");
  const wait = () => new Promise((then) => setImmediate(then));
  const answers: (() => void)[] = [];
  first.readStart = () => new Promise((then) => answers.push(() => then(null)));
  await wait();
  decks.close();
  decks.open();
  await wait();
  expect(answers).toHaveLength(2);
  // The first reading says nothing about the second
  answers[0]();
  await wait();
  pass(200);
  expect(view().sync).toBe("listening");
  answers[1]();
  await wait();
  pass(200);
  expect(view().sync).toBe("unknown");
});

test("leaving the page keeps a mix going until one record is left", () => {
  const { decks, queue, first, second, view } = setUp("ABC");
  const news: boolean[] = [];
  decks.onAway = (away) => news.push(away);
  decks.toggle("right");
  decks.setFader(0.5);
  decks.leave();
  pass(4000);
  expect([decks.on, first.audio.paused, second.audio.paused]).toEqual([true, false, false]);
  // Back on the page, it's the same mix
  decks.open();
  expect([view().fader, view().right.playing]).toEqual([0.5, true]);
  decks.leave();
  expect(decks.ended()).toBe(true);
  pass(1000);
  expect([decks.on, queue.current?.title, second.audio.paused]).toEqual([false, "B", false]);
  expect(news).toEqual([true, false, true, false]);
});

test("leaving with only one record to hear puts the other away", () => {
  const { decks, queue, second } = setUp("ABC");
  decks.leave();
  expect(decks.on).toBe(false);
  decks.open();
  decks.toggle("right");
  // It plays, but the slider never went there
  decks.leave();
  expect([decks.on, queue.current?.title, second.track]).toEqual([false, "A", null]);
});
