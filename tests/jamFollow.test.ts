import { expect, test } from "bun:test";
import { JamClock } from "../src/lib/jam/clock";
import { type Copy, type FollowState, JamFollower, type JamPlayer, type Look, nextStep } from "../src/lib/jam/follow";
import { artistNames, findCopy, isSameSong, songTitle } from "../src/lib/jam/match";
import type { JamPlaying } from "../src/lib/jam/protocol";
import type { LocalTrack } from "../src/lib/local/types";

test("the clock trusts the quickest answer", () => {
  const clock = new JamClock();
  expect(clock.offset).toBe(0);
  clock.guess(105_300, 100_000);
  expect(clock.offset).toBe(5300);
  // The server is 5000 ahead. The way there took much longer than the way back.
  clock.add(100_000, 105_900, 101_000);
  clock.add(102_000, 107_020, 102_040);
  clock.add(103_000, 108_600, 103_700);
  expect(clock.offset).toBe(5000);
  // After the computer's clock was set, only new answers count
  clock.reset();
  clock.add(200_000, 201_050, 200_100);
  expect(clock.offset).toBe(1000);
  clock.add(300_000, 0, 299_000);
  expect(clock.offset).toBe(1000);
});

test("titles match without what stores add to them", () => {
  for (const title of ["Get Lucky", "Get Lucky (feat. Pharrell Williams)", "Get Lucky [Remastered 2013]", "Get Lucky - 2013 Remaster", "get lucky ft. Pharrell", "Get Lucky (Album Version)"]) {
    expect(songTitle(title)).toBe("get lucky");
  }
  expect(songTitle("Don’t Stop")).toBe(songTitle("Don't Stop"));
  // These are other recordings, or simply part of the name
  expect(songTitle("Get Lucky (Live)")).toBe("get lucky live");
  expect(songTitle("Get Lucky - Daft Punk Remix")).not.toBe("get lucky");
  expect(songTitle("Dancing with Myself")).toBe("dancing with myself");
  expect(songTitle("(Remastered)")).toBe("remastered");
  // Marks that make another letter stay, and accents go
  expect(songTitle("夜に駆ける").normalize("NFC")).toBe("夜に駆ける");
  expect(songTitle("दिल")).not.toBe(songTitle("दाल"));
  expect(songTitle("Déjà Vu")).toBe("deja vu");
  expect(artistNames("The Beatles feat. Billy Preston & Beyoncé")).toEqual(["beatles", "billy preston", "beyonce"]);
});

const track = (title: string, artist: string, seconds: number, more: Partial<LocalTrack> = {}): LocalTrack => ({
  path: `${title}|${seconds}|${more.album ?? ""}`, title, artist, album: "", durationMs: seconds * 1000, ...more,
});

test("finds the closest copy, and no other version", () => {
  const shared = { title: "Song (feat. B)", artist: "A, B", album: "Hits", durationMs: 200_000 };
  const close = track("Song", "A", 201);
  const library = [track("Song", "A", 240), track("Song", "Z", 200), track("Song (Live)", "A", 200), track("Song", "A", 204), close, track("Song", "A", 200, { missing: true })];
  expect(findCopy(library, shared)).toBe(close);
  const onAlbum = track("Song", "A", 201, { album: "Hits" });
  expect(findCopy([...library, onAlbum], shared)).toBe(onAlbum);
  expect(findCopy([track("Song", "A", 206)], shared)).toBeNull();
  expect(isSameSong(track("Song", "", 200), { title: "Song", artist: "", durationMs: 200_000 })).toBe(true);
  expect(isSameSong(track("Song", "Unknown Artist", 200), { title: "Song", artist: "", durationMs: 200_000 })).toBe(true);
  expect(isSameSong(track("Song", "", 200), shared)).toBe(false);
  expect(isSameSong(track("Song", "Unknown Artist", 200), shared)).toBe(false);
});

test("corrects only what someone would hear, and not all the time", () => {
  const look = (change: Partial<Look>): Look => ({
    room: { playing: true, positionMs: 60_000 }, mine: { playing: true, positionMs: 60_000, durationMs: 200_000 },
    now: 1_000_000, toldAt: 0, settled: true, fixedAt: 0, misses: 0, ...change,
  });
  const at = (positionMs: number) => ({ playing: true, positionMs, durationMs: 200_000 });
  expect(nextStep(look({}))).toBe("ok");
  expect(nextStep(look({ mine: at(61_100) }))).toBe("ok");
  expect(nextStep(look({ mine: at(61_300) }))).toBe("seek");
  expect(nextStep(look({ mine: at(58_000), fixedAt: 995_000 }))).toBe("wait");
  expect(nextStep(look({ mine: at(58_000), fixedAt: 991_000 }))).toBe("seek");
  expect(nextStep(look({ mine: at(58_000), fixedAt: 991_000, misses: 2 }))).toBe("wait");
  expect(nextStep(look({ mine: { ...at(50_000), speed: 1.5 } }))).toBe("ok");
  const paused = { ...at(60_000), playing: false };
  expect(nextStep(look({ mine: paused }))).toBe("changed");
  expect(nextStep(look({ mine: paused, settled: false }))).toBe("play");
  expect(nextStep(look({ mine: paused, settled: false, toldAt: 999_000 }))).toBe("wait");
  expect(nextStep(look({ room: { playing: false, positionMs: 0 }, settled: false }))).toBe("pause");
  // This copy ended before the others did
  expect(nextStep(look({ mine: { playing: false, positionMs: 0, durationMs: 200_000 }, room: { playing: true, positionMs: 199_000 } }))).toBe("wait");
});

/** A player with a clock of its own. */
class FakePlayer implements JamPlayer<Copy & { title: string }> {
  open = "";
  playing = false;
  ms = 0;
  log: string[] = [];
  source: Copy["source"] = "library";
  constructor(public has: string[]) {}
  async find({ title }: { title: string }) {
    return this.has.includes(title) ? { source: this.source, title } : null;
  }
  heard({ title }: { title: string }) {
    return this.open === title ? { source: "other" as const, title } : null;
  }
  async load({ title }: { title: string }) {
    this.log.push(`load ${title}`);
    this.open = title;
    this.playing = true;
    this.ms = 0;
  }
  isOpen({ title }: { title: string }) {
    return this.open === title;
  }
  look() {
    return { playing: this.playing, positionMs: this.ms, durationMs: 200_000 };
  }
  setPlaying(on: boolean) {
    this.log.push(on ? "play" : "pause");
    this.playing = on;
  }
  seek(ms: number) {
    this.log.push(`seek ${Math.round(ms / 1000)}`);
    this.ms = ms;
  }
}

const settle = () => new Promise((done) => setTimeout(done, 5));
let id = 1;
const plays = (title: string, positionMs = 0, playing = true): JamPlaying => ({
  song: { id: id++, by: 1, byName: "A", title, artist: "", album: "", durationMs: 200_000 }, playing, positionMs, at: Date.now(),
});
function follow(player: FakePlayer, onToggle: (playing: boolean) => boolean = () => false) {
  const states: FollowState[] = [];
  const follower = new JamFollower(player, { onChange: (s) => states.push(s), onToggle });
  return { follower, states, last: () => states[states.length - 1] };
}

test("opens the song and catches up when the Jam is in the middle of it", async () => {
  const player = new FakePlayer(["One", "Two"]);
  const { follower, last } = follow(player);
  const now = plays("One", 90_000);
  follower.update(now, Date.now());
  await settle();
  expect(player.log).toEqual(["load One", "seek 90"]);
  expect(last()).toMatchObject({ songId: now.song.id, has: "yes", source: "library", following: "jam" });
  follower.update({ ...now, playing: false }, Date.now());
  expect(player.log.pop()).toBe("pause");
  follower.update({ ...now, positionMs: 20_000, at: Date.now() }, Date.now());
  // First it plays again, then it goes to the right place
  follower.align(Date.now());
  expect(player.log.slice(-2)).toEqual(["play", "seek 20"]);
  follower.update(null, Date.now());
  expect(player.playing).toBe(false);
});

test("a paused Jam opens nothing until it goes on", async () => {
  const player = new FakePlayer(["One"]);
  const { follower } = follow(player);
  const now = plays("One", 5000, false);
  follower.update(now, Date.now());
  await settle();
  expect(player.log).toEqual([]);
  follower.update({ ...now, playing: true, at: Date.now() }, Date.now());
  await settle();
  expect(player.log[0]).toBe("load One");
});

test("someone without a song waits for the next one", async () => {
  const player = new FakePlayer(["One", "Three"]);
  const { follower, last } = follow(player);
  follower.update(plays("One"), Date.now());
  await settle();
  follower.update(plays("Two"), Date.now());
  await settle();
  expect(player.playing).toBe(false);
  expect(last()).toMatchObject({ has: "no", source: null, following: "jam" });
  // They found it in another app
  player.open = "Two";
  player.playing = true;
  follower.lookAgain();
  expect(last()).toMatchObject({ has: "yes", source: "other" });
  follower.update(plays("Three"), Date.now());
  await settle();
  expect(player.open).toBe("Three");
});

test("pausing or playing something else is only for oneself", async () => {
  const player = new FakePlayer(["One", "Two"]);
  const { follower, last } = follow(player);
  const now = plays("One");
  follower.update(now, Date.now());
  await settle();
  const t = Date.now();
  follower.align(t, t);
  player.playing = false;
  follower.align(t + 1000, t + 1000);
  expect(last().following).toBe("paused");
  player.playing = true;
  follower.align(t + 30_000, t + 30_000);
  expect(last().following).toBe("jam");
  expect(player.log.pop()).toBe("seek 30");

  player.open = "Something else";
  for (const s of [31, 33, 36]) follower.align(t + s * 1000, t + s * 1000);
  expect(last().following).toBe("own");
  player.log = [];
  follower.update(plays("Two"), Date.now());
  await settle();
  expect(player.log).toEqual([]);
  follower.rejoin(Date.now());
  await settle();
  expect(player.open).toBe("Two");
});

test("a song that never opens counts as missing", async () => {
  const player = new FakePlayer(["One"]);
  player.load = async () => void player.log.push("load");
  player.open = "Something from before";
  player.playing = true;
  const { follower, last } = follow(player);
  follower.update(plays("One"), Date.now());
  await settle();
  const t = Date.now();
  follower.align(t + 7000, t + 7000);
  expect(last().has).toBe("yes");
  follower.align(t + 9000, t + 9000);
  expect(last()).toMatchObject({ has: "no", following: "jam" });
  expect(player.log).toEqual(["load", "pause"]);
});

test("the host's media keys count for everyone", async () => {
  const player = new FakePlayer(["One"]);
  const heard: boolean[] = [];
  const { follower, states } = follow(player, ((on: boolean) => heard.push(on) > 0) as () => boolean);
  follower.update(plays("One"), Date.now());
  await settle();
  const t = Date.now();
  follower.align(t, t);
  player.playing = false;
  follower.align(t + 1000, t + 1000);
  expect(heard).toEqual([false]);
  // It isn't undone while the server answers
  follower.align(t + 2000, t + 2000);
  expect(player.playing).toBe(false);
  expect(states.every((s) => s.following === "jam")).toBe(true);
});

/** Opening a song takes a while, and ends when the test says so. */
class SlowPlayer extends FakePlayer {
  private opening: (() => void)[] = [];
  broken = new Set<string>();
  async load(copy: { title: string }) {
    this.log.push(`load ${copy.title}`);
    await new Promise<void>((done) => this.opening.push(done));
    if (this.broken.has(copy.title)) throw new Error("It can't be opened");
    this.open = copy.title;
    this.playing = true;
    this.ms = 0;
  }
  async opens() {
    this.opening.shift()!();
    await settle();
  }
}

test("a song that opens late doesn't get in the way of the next one", async () => {
  for (const broken of [false, true]) {
    const player = new SlowPlayer(["One", "Two"]);
    if (broken) player.broken.add("One");
    const { follower, last } = follow(player);
    follower.update(plays("One"), Date.now());
    await settle();
    follower.update(plays("Two"), Date.now());
    await settle();
    // One after the other
    expect(player.log).toEqual(["load One"]);
    await player.opens();
    expect(player.log).toEqual(["load One", "load Two"]);
    await player.opens();
    const t = Date.now();
    for (let s = 1; s <= 12; s++) {
      player.ms = s * 1000;
      follower.align(t + s * 1000, t + s * 1000);
    }
    expect([player.open, player.playing]).toEqual(["Two", true]);
    expect(last()).toMatchObject({ has: "yes", following: "jam" });
  }
});

test("a song that opens too late falls silent when nothing follows it", async () => {
  const one = plays("One");
  const cases: [string, (f: ReturnType<typeof follow>["follower"]) => void | Promise<void>][] = [
    ["the next one is missing", (f) => f.update(plays("Missing"), Date.now())],
    ["two were skipped, and the last one is missing", async (f) => {
      f.update(plays("Two"), Date.now());
      await settle();
      f.update(plays("Missing"), Date.now());
    }],
    ["the queue ran out", (f) => f.update(null, Date.now())],
    ["the person paused", (f) => f.pause()],
    ["the Jam paused", (f) => f.update({ ...one, playing: false }, Date.now())],
  ];
  for (const [what, happens] of cases) {
    const player = new SlowPlayer(["One", "Two"]);
    const { follower, last } = follow(player);
    follower.update(one, Date.now());
    await settle();
    await happens(follower);
    await settle();
    await player.opens();
    expect([what, player.playing]).toEqual([what, false]);
    expect([what, last().following]).toEqual([what, what === "the person paused" ? "paused" : "jam"]);
  }
});

test("gives up on a song that opens but never plays", async () => {
  const player = new FakePlayer(["Broken", "Two"]);
  const { follower, last } = follow(player);
  player.setPlaying = (on) => void player.log.push(on ? "play" : "pause");
  player.load = async ({ title }) => void (player.open = title);
  follower.update(plays("Broken"), Date.now());
  await settle();
  const start = Date.now();
  for (let s = 1; s <= 30; s++) {
    follower.align(start + s * 1000, start + s * 1000);
    follower.lookAgain();
  }
  expect(last().has).toBe("no");
  expect(player.log.filter((l) => l === "play").length).toBe(4);
});

test("a song that breaks isn't a pause, and the next one plays", async () => {
  const player = new FakePlayer(["Broken", "Two"]);
  const toggled: boolean[] = [];
  const { follower, last } = follow(player, (on) => (toggled.push(on), true));
  follower.update(plays("Broken"), Date.now());
  await settle();
  player.playing = false;
  follower.failed();
  follower.align(Date.now() + 1000, Date.now() + 1000);
  follower.lookAgain();
  expect(last()).toMatchObject({ has: "no", following: "jam" });
  expect(toggled).toEqual([]);
  follower.update(plays("Two"), Date.now());
  await settle();
  expect([player.open, player.playing, last().has]).toEqual(["Two", true, "yes"]);
});

test("the same song twice in a row starts again", async () => {
  // It ended a moment before the Jam went on, or a moment after
  for (const ended of [true, false]) {
    const player = new FakePlayer(["One"]);
    const { follower, last } = follow(player);
    follower.update(plays("One"), Date.now());
    await settle();
    follower.align(Date.now());
    player.ms = ended ? 0 : 199_800;
    player.playing = !ended;
    player.log = [];
    const again = plays("One");
    follower.update(again, Date.now());
    await settle();
    follower.align(Date.now());
    expect(player.log).toEqual([ended ? "play" : "seek 0"]);
    expect(last()).toMatchObject({ songId: again.song.id, has: "yes", following: "jam" });
    follower.align(Date.now());
    expect(player.playing).toBe(true);
  }
});
