import { afterAll, beforeAll, beforeEach, expect, setSystemTime, test } from "bun:test";
import type { AndroidMediaBridge } from "../src/lib/runtime";
import type { LocalTrack } from "../src/lib/local/types";
import { forgetModules } from "./freshModules";

/** Glint on Android next to another music app. The phone is a stand-in for Glint's service and the other app. */
const song = (n: number): LocalTrack => ({ path: `/m/${n}.mp3`, title: `Song ${n}`, artist: `Artist ${n}`, album: "", durationMs: 200_000 });
const entry = (track: LocalTrack) => ({ uid: track.path, track });
const IDLE = { active: false, isPlaying: false, positionMs: 0, durationMs: 0, volumePercent: 50, speed: 1, shuffle: false, repeat: "off", errorId: 0, error: "" };
const phone = {
  own: { ...IDLE },
  queue: [] as LocalTrack[],
  /** What its file still says. */
  saved: null as unknown,
  other: { isPlaying: false, positionMs: 1000 },
  sent: [] as string[],
};

const waits: number[] = [];
const page = new Map<string, (e?: unknown) => void>();
const listen = (name: string, run: (e?: unknown) => void) => void page.set(name, run);
const before = { window: globalThis.window, document: globalThis.document, localStorage: globalThis.localStorage };
let player: typeof import("../src/store/playerStore").usePlayerStore;
let dj: typeof import("../src/store/djStore").useDjStore;
let stop = () => {};
const look = () => page.get("glint-local-playback")!();

beforeAll(async () => {
  forgetModules();
  const bridge: Partial<AndroidMediaBridge> = {
    getMediaSessionJson: () => JSON.stringify({ hasPermission: true, volumePercent: 50, active: true, sourceApp: "Spotify", title: "Theirs", artist: "Them", album: "", coverDataUrl: null, durationMs: 100_000, ...phone.other }),
    getLocalPlaybackJson: () => JSON.stringify(phone.own),
    getLocalQueueJson: () => JSON.stringify({ current: phone.queue[0] ? entry(phone.queue[0]) : null, upcoming: phone.queue.slice(1).map(entry), history: [] }),
    getSavedQueueJson: () => JSON.stringify(phone.saved),
    startLocalPlayback: (json: string) => void phone.sent.push(json),
    controlLocalPlayback: (action: string) => void phone.sent.push(action),
    addLocalTracks: () => void phone.sent.push("add"),
    togglePlay: () => (phone.sent.push("their toggle"), true),
    nextTrack: () => (phone.sent.push("their next"), true),
  };
  Object.assign(globalThis, {
    window: { __GLINT_ANDROID__: bridge, location: { search: "", hostname: "" }, addEventListener: listen, removeEventListener: () => {}, setInterval: () => 0, clearInterval: () => {}, setTimeout: (_: () => void, ms: number) => void waits.push(ms), clearTimeout },
    document: { hidden: false, addEventListener: () => {}, removeEventListener: () => {} },
    localStorage: { getItem: () => null, setItem: () => {}, removeItem: () => {} },
  });
  player = (await import("../src/store/playerStore")).usePlayerStore;
  dj = (await import("../src/store/djStore")).useDjStore;
  stop = player.getState().startNativeWatcher();
});
afterAll(() => {
  stop();
  forgetModules();
  setSystemTime();
  Object.assign(globalThis, before);
});
beforeEach(() => {
  Object.assign(phone, { own: { ...IDLE }, queue: [], saved: null, other: { isPlaying: false, positionMs: 1000 }, sent: [] });
  look();
});

test("songs that load slowly don't replace what was picked after them", async () => {
  const played = () => phone.sent.map((sent) => JSON.parse(sent).tracks[0].title);
  const slow = (n: number) => {
    let loaded = () => {};
    const done = player.getState().playWhenLoaded(() => new Promise((resolve) => (loaded = () => resolve([song(n)]))));
    return () => (loaded(), done);
  };
  const first = slow(1);
  await player.getState().playLocalTracks([song(2)]);
  await first();
  expect(played()).toEqual(["Song 2"]);
  // Also when that one loads too, whichever is done first
  const [third, fourth] = [slow(3), slow(4)];
  await fourth();
  await third();
  expect(played()).toEqual(["Song 2", "Song 4"]);
  await expect(player.getState().playWhenLoaded(() => Promise.reject(new Error("Away")))).rejects.toThrow("Away");
});

test("playing one song says that the queue can come back, and asks the phone for it", async () => {
  phone.queue = [song(1), song(2), song(3)];
  phone.own = { ...IDLE, active: true, isPlaying: true };
  look();
  const { useMessageStore } = await import("../src/store/messageStore");
  // Nothing gets lost
  await player.getState().playLocalTracks([song(3), song(2)], { startIndex: 0 });
  expect(useMessageStore.getState().message).toBeNull();
  await player.getState().playLocalTracks([song(9)]);
  expect(JSON.parse(phone.sent.at(-1)!)).toMatchObject({ tracks: [{ title: "Song 9" }], undo: true });
  const { message } = useMessageStore.getState();
  expect(message?.text).toBe("Playing “Song 9” instead of your queue");
  message!.undo!();
  expect(phone.sent.at(-1)).toBe("undo");
  expect(useMessageStore.getState().message).toBeNull();
});

test("the lock screen's buttons do what Glint's own do, which a Jam takes over", () => {
  phone.queue = [song(1)];
  phone.own = { ...IDLE, active: true, isPlaying: true };
  look();
  const press = (action: string, positionMs = 0) => page.get("glint-media-button")!({ detail: { action, positionMs } });
  phone.sent = [];
  press("next");
  press("previous");
  press("seek", 5000);
  expect(phone.sent).toEqual(["next", "previous", "seek"]);
  const { nextTrack } = player.getState();
  let skips = 0;
  player.setState({ nextTrack: async () => void skips++ });
  press("next");
  player.setState({ nextTrack });
  expect([skips, phone.sent.length]).toEqual([1, 3]);
});

test("a song paused by hand makes way once another app plays, and comes back", () => {
  phone.queue = [song(1)];
  phone.own = { ...IDLE, active: true, isPlaying: true };
  look();
  expect(player.getState()).toMatchObject({ localActive: true, localHeld: false });
  phone.own.isPlaying = false;
  look();
  // Nothing else plays, so the paused song stays
  expect(player.getState().localActive).toBe(true);
  phone.other.isPlaying = true;
  look();
  expect(player.getState()).toMatchObject({ localActive: false, localHeld: true, isPlaying: true });
  expect(player.getState().track?.title).toBe("Theirs");
  // Pausing the other app doesn't switch back by itself
  phone.other.isPlaying = false;
  look();
  expect(player.getState()).toMatchObject({ localActive: false, localHeld: true });
  phone.own.isPlaying = true;
  look();
  expect(player.getState()).toMatchObject({ localActive: true, localHeld: false });
});

test("an endless mix waits until the phone has changed songs", async () => {
  phone.queue = [song(99)];
  phone.saved = null;
  phone.own = { ...IDLE, active: true, isPlaying: true };
  look();
  const songs = Array.from({ length: 20 }, (_, n) => ({ track: song(n) }));
  dj.setState({ plan: { songs, request: { arc: "steady", minutes: null, seed: 1, now: 0 }, start: { kind: "surprise" }, followsPlaying: false, started: false, known: { all: 20, tempo: 0, key: 0 } } as never });
  await dj.getState().play("now");
  expect(dj.getState().running).toBe(true);
  // A cover that arrives late is a change too
  player.setState({ track: { ...player.getState().track!, coverUrl: "data:" } });
  expect(dj.getState().running).toBe(true);
  // The service starts, while its file still has the last queue
  phone.saved = { songs: [song(99)], current: 0, upcoming: [], history: [], original: null, shuffle: false, repeat: "off" };
  phone.queue = songs.map((s) => s.track);
  look();
  expect(player.getState().track?.title).toBe("Song 0");
  expect(dj.getState().running).toBe(true);
  // Someone picks another song
  phone.queue = [song(50)];
  look();
  expect(dj.getState().running).toBe(false);
});

test("play and pause don't flip back while the other app still has to react", async () => {
  const start = Date.now();
  phone.other.isPlaying = true;
  look();
  expect(player.getState().isPlaying).toBe(true);
  waits.length = 0;
  setSystemTime(start);
  await player.getState().togglePlay();
  expect(phone.sent).toEqual(["their toggle"]);
  expect(waits).toEqual([150, 400]);
  setSystemTime(start + 300);
  look();
  expect(player.getState().isPlaying).toBe(false);
  phone.other.isPlaying = false;
  look();
  expect(player.getState().isPlaying).toBe(false);

  // An app that doesn't listen is right in the end
  await player.getState().togglePlay();
  setSystemTime(start + 600);
  look();
  expect(player.getState().isPlaying).toBe(true);
  setSystemTime(start + 1400);
  look();
  expect(player.getState().isPlaying).toBe(false);
});

test("another song right after a tap shows at once", async () => {
  phone.other.isPlaying = true;
  look();
  await player.getState().togglePlay();
  Object.assign(phone.other, { title: "Next one" });
  look();
  expect(player.getState()).toMatchObject({ isPlaying: true, track: { title: "Next one" } });
});
