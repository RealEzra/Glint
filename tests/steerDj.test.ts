import { afterAll, beforeAll, expect, test } from "bun:test";
import { djSong, type DjSong, planMinutes, planQueue, rankEnergy, steerRequest } from "../src/lib/foryou/smartDj";
import type { LocalTrack } from "../src/lib/local/types";
import { fakeApp } from "./fakeApp";

const track = (n: number): LocalTrack => ({ path: `/m/${n}.mp3`, title: `Song ${n}`, artist: `Artist ${n % 60}`, album: `Album ${n}`, durationMs: 200_000, bpm: 60 + (n * 37) % 120, genre: ["Ambient", "Folk", "Pop", "House", "Techno"][n % 5] });
const tracks = Array.from({ length: 300 }, (_, i) => track(i));
const songs = rankEnergy(tracks.map((t) => djSong(t, { bpm: t.bpm, favorite: false, plays: 0, last: 0 })));
const mean = (list: DjSong[]) => list.reduce((sum, s) => sum + s.energy, 0) / list.length;
const middle = songs.find((s) => Math.abs(s.energy - 0.5) < 0.03)!;

test("calmer and livelier move the rest of a mix, step by step", () => {
  const request = { arc: "steady" as const, minutes: null, first: middle, seed: 1, now: 0 };
  const before = planQueue(songs, request).slice(0, 4);
  const at = planMinutes(before);
  const next = (r: typeof request) => mean(planQueue(songs, r, before));
  const up = steerRequest(request, middle, at, "livelier");
  const upTwice = steerRequest(up as typeof request, middle, at, "livelier");
  const down = steerRequest(request, middle, at, "calmer");
  expect(next(up as typeof request)).toBeGreaterThan(next(request) + 0.1);
  expect(next(upTwice as typeof request)).toBeGreaterThan(next(up as typeof request) + 0.05);
  expect(next(down as typeof request)).toBeLessThan(next(request) - 0.1);
  // At the top, one press back is enough to hear it
  let top = request as ReturnType<typeof steerRequest>;
  for (let i = 0; i < 9; i++) top = steerRequest(top, middle, at, "livelier");
  expect(next(steerRequest(top, middle, at, "calmer") as typeof request)).toBeLessThan(0.5);
});

test("more like this stays with the song that plays", () => {
  const calm = songs.find((s) => s.energy < 0.1)!;
  const request = steerRequest({ arc: "build", minutes: 60, artist: "x", lift: 0.4, seed: 1, now: 0 }, calm, 30, "same");
  expect(request).toMatchObject({ arc: "steady", lift: 0, first: calm });
  expect(mean(planQueue(songs, { ...request, minutes: null }, [calm]))).toBeLessThan(0.3);
});

let putBack = () => {};
let stores: { dj: typeof import("../src/store/djStore").useDjStore; player: typeof import("../src/store/playerStore").usePlayerStore };
let queue: LocalTrack[] = [];
const show = (progressMs = 0) => stores.player.setState({ localActive: true, track: { id: queue[0].path, title: queue[0].title, artist: queue[0].artist, durationMs: 200_000 } as never, progressMs });
beforeAll(async () => {
  putBack = fakeApp(async () => null);
  stores = { dj: (await import("../src/store/djStore")).useDjStore, player: (await import("../src/store/playerStore")).usePlayerStore };
  (await import("../src/store/libraryStore")).useLibraryStore.setState({ tracks });
  stores.player.setState({
    localUpNext: () => queue, localPlaying: () => queue[0] ?? null,
    clearQueue: () => void (queue = queue.slice(0, 1)),
    queueLocalTracks: async (list) => (queue.push(...list), true),
    playLocalTracks: async (list) => { queue = [...list]; show(); },
  });
});
afterAll(() => putBack());

const settle = () => new Promise((done) => setTimeout(done, 20));
const start = async (minutes: 30 | null) => {
  stores.dj.setState({ start: { kind: "song", path: middle.track.path, label: "x" }, arc: "steady", minutes });
  await stores.dj.getState().create();
  await stores.dj.getState().play("now");
  await settle();
};
const energyOf = (list: LocalTrack[]) => mean(list.map((t) => songs.find((s) => s.track.path === t.path)!));

test("steering keeps the song that plays and what someone added, and replaces the rest", async () => {
  await start(null);
  expect(stores.dj.getState()).toMatchObject({ running: true, steerable: true });
  const own = { ...track(900), title: "Mine" };
  queue.splice(3, 0, own);
  const [now, next] = queue;
  const was = energyOf(queue.slice(1).filter((t) => t !== own));
  await stores.dj.getState().steer("livelier");
  expect(queue.slice(0, 2)).toEqual([now, own]);
  expect(queue[2]).not.toBe(next);
  expect(energyOf(queue.slice(2))).toBeGreaterThan(was + 0.1);
  expect(stores.dj.getState()).toMatchObject({ steering: false, steered: { how: "livelier", next: queue[2].title } });
  expect(stores.dj.getState().plan!.songs.map((s) => s.track.path)).toEqual([now, ...queue.slice(2)].map((t) => t.path));
  // It goes on when the next song of the new plan plays
  queue = queue.slice(2);
  show();
  await settle();
  expect(stores.dj.getState().steerable).toBe(true);
});

test("a song that's about to begin stays", async () => {
  await start(30);
  expect(stores.dj.getState()).toMatchObject({ running: false, steerable: true });
  const next = queue[1];
  show(190_000);
  await stores.dj.getState().steer("calmer");
  expect(queue[1]).toBe(next);
  // Another song ends the mix
  queue = [track(901)];
  show();
  await settle();
  expect(stores.dj.getState().steerable).toBe(false);
  await stores.dj.getState().steer("calmer");
  expect(queue).toHaveLength(1);
});
