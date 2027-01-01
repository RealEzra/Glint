import { expect, test } from "bun:test";
import { remote } from "../src/lib/companion/client";
import { ConnectionWatch, fetchWithin } from "../src/lib/companion/connection";
import { isGroup, type RemoteGroup, type RemoteSong } from "../src/lib/companion/protocol";
import { NotFound, type QueuedSong, SharedLibrary, type SharedLibraryData } from "../src/lib/companion/sharedLibrary";
import { setCachedBpm } from "../src/lib/credits/bpmCache";
import { toRef } from "../src/lib/local/playlists";
import { NO_RULES } from "../src/lib/local/smartPlaylists";
import type { LocalTrack } from "../src/lib/local/types";
import { formatLength } from "../src/lib/utils";

const FOLDER = "/Users/someone/Private";
const song = (title: string, x: Partial<LocalTrack> = {}): LocalTrack => ({
  path: `${FOLDER}/${title}.mp3`, title, artist: "Artist", album: "Album", durationMs: 200_000, ...x,
});

function share(x: Partial<SharedLibraryData> = {}) {
  const data: SharedLibraryData = { tracks: [], favorites: [], playlists: [], history: [], loading: false, ...x };
  return { data, library: new SharedLibrary(() => ({ ...data })) };
}
const all = { offset: 0, limit: 60 };
const names = (items: (RemoteSong | RemoteGroup)[]) => items.map((i) => (isGroup(i) ? i.name : i.title));

const tracks = [
  song("Bravo", { artist: "Björk", album: "One" }),
  song("Alpha", { artist: "Björk", album: "One" }),
  song("Charlie", { artist: "Daft Punk", album: "Two" }),
  song("Offline", { missing: true }),
];

test("lists the library without ever naming a file", () => {
  const { library } = share({
    tracks,
    favorites: [toRef(tracks[2])],
    playlists: [
      { id: "p", name: "Mine", createdAt: 0, tracks: [toRef(tracks[0]), toRef(song("Deleted"))] },
      { id: "s", name: "Smart", createdAt: 0, tracks: [], rules: { ...NO_RULES, artist: "Björk" } },
    ],
  });
  const lists = (["songs", "albums", "artists", "playlists"] as const).map((list) => library.browse({ type: "browse", list, ...all }));
  expect(lists.map((l) => names(l.items))).toEqual([["Alpha", "Bravo", "Charlie"], ["One", "Two"], ["Björk", "Daft Punk"], ["Favorites", "Mine", "Smart"]]);
  const inside = lists.flatMap((l, i) => l.items.filter(isGroup).map((g) => library.browse({ type: "browse", list: (["songs", "albums", "artists", "playlists"] as const)[i], group: g.id, ...all })));
  expect(inside.map((l) => names(l.items))).toEqual([["Alpha", "Bravo"], ["Charlie"], ["Alpha", "Bravo"], ["Charlie"], ["Charlie"], ["Bravo"], ["Alpha", "Bravo"]]);
  const queue = library.queue([{ ...song("Queued"), id: "x", queueUid: `${FOLDER}/Queued.mp3`, coverUrl: `data:${FOLDER}` }], true, { type: "queue", ...all });
  const sent = JSON.stringify([lists, inside, queue]);
  expect(sent).not.toContain("Private");
  expect(sent).not.toContain(".mp3");
  // Every ID has to get past the server
  for (const [, id] of sent.matchAll(/"id":"(.*?)"/g)) expect(id).toMatch(/^[A-Za-z0-9-]{1,64}$/);
});

test("pages and searches", () => {
  const { library } = share({ tracks: Array.from({ length: 250 }, (_, i) => song(`Song ${i}`, { artist: i % 2 ? "Odd" : "Even" })) });
  const at = (offset: number, search = "") => library.browse({ type: "browse", list: "songs", search, offset, limit: 60 });
  expect(at(0)).toMatchObject({ total: 250 });
  expect(names(at(240).items)).toEqual(Array.from({ length: 10 }, (_, i) => `Song ${240 + i}`));
  expect(at(5000).items).toEqual([]);
  expect(at(0, "odd song 1").total).toBe(73);
  expect(names(library.browse({ type: "browse", list: "artists", search: " ODD ", ...all }).items)).toEqual(["Odd"]);
});

test("plays the list that was shown, from the chosen song", () => {
  const { library, data } = share({ tracks });
  const [, bravo] = library.browse({ type: "browse", list: "songs", ...all }).items;
  const [one] = library.browse({ type: "browse", list: "albums", ...all }).items;
  const played = library.play({ type: "play", list: "albums", group: one.id, id: bravo.id });
  expect([played.tracks.map((t) => t.title), played.options]).toEqual([["Alpha", "Bravo"], { startIndex: 1 }]);
  expect(library.play({ type: "play", list: "songs", shuffle: true }).options).toEqual({ shuffle: true });

  // Paths and made up IDs find nothing
  for (const id of [tracks[0].path, "Alpha", "x-1", "__proto__"]) {
    expect(() => library.play({ type: "play", list: "songs", id })).toThrow(NotFound);
    expect(() => library.play({ type: "play", list: "albums", group: id })).toThrow(NotFound);
    expect(library.findForCover(id, [])).toEqual({});
  }
  // An ID of one list isn't a group of another
  expect(() => library.play({ type: "play", list: "artists", group: one.id })).toThrow(NotFound);
  // Another session's IDs don't mean another song here
  expect(() => share({ tracks }).library.play({ type: "play", list: "songs", id: bravo.id })).toThrow(NotFound);
  data.tracks = tracks.slice(1);
  expect(() => library.play({ type: "play", list: "songs", id: bravo.id })).toThrow(NotFound);
});

test("enqueues a song next or at the end of the queue", () => {
  const { library, data } = share({ tracks });
  const [alpha, bravo] = library.browse({ type: "browse", list: "songs", ...all }).items;
  const [one] = library.browse({ type: "browse", list: "albums", ...all }).items;

  expect(library.enqueue({ type: "enqueue", id: bravo.id, next: true })).toEqual({ track: tracks[0], where: "next" });
  expect(library.enqueue({ type: "enqueue", id: alpha.id, next: false })).toEqual({ track: tracks[1], where: "end" });
  expect(library.enqueue({ type: "enqueue", id: alpha.id })).toEqual({ track: tracks[1], where: "end" });

  // Paths, group IDs, and made up IDs are rejected
  for (const id of [tracks[0].path, one.id, "Alpha", "x-1", "__proto__"]) {
    expect(() => library.enqueue({ type: "enqueue", id, next: true })).toThrow(NotFound);
  }
  // Another session's IDs don't match
  expect(() => share({ tracks }).library.enqueue({ type: "enqueue", id: bravo.id, next: true })).toThrow(NotFound);
  // Missing or removed songs are rejected
  data.tracks = tracks.map((t) => (t === tracks[0] ? { ...t, missing: true } : t));
  expect(() => library.enqueue({ type: "enqueue", id: bravo.id, next: false })).toThrow(NotFound);
  data.tracks = tracks.slice(1);
  expect(() => library.enqueue({ type: "enqueue", id: bravo.id, next: false })).toThrow(NotFound);
});

test("jumps to the song that was tapped, even after the queue moved", () => {
  const { library } = share();
  const queued = (title: string): QueuedSong => ({ ...song(title), id: title, queueUid: `${FOLDER}/${title}`, coverUrl: null });
  const [a, b, c] = ["A", "B", "C"].map(queued);
  const { items } = library.queue([a, b, c, a], true, { type: "queue", ...all });
  const jump = (queue: QueuedSong[], shown: number) => library.findQueued(queue, { type: "jump", id: items[shown].id, index: shown });
  expect(jump([a, b, c, a], 3)).toBe(3);
  expect(jump([a, b, c, a], 0)).toBe(0);
  expect(jump([b, c, a], 2)).toBe(1);
  expect(() => jump([b, a], 2)).toThrow(NotFound);
});

test("finds covers for library songs and for others in the queue", () => {
  const { library } = share({ tracks });
  const opened: QueuedSong = { ...song("Opened"), id: "o", queueUid: `${FOLDER}/Opened`, coverUrl: "data:image/jpeg;base64,AA" };
  const spotify: QueuedSong = { ...song("Spotify"), id: "s", coverUrl: "https://i.scdn.co/a" };
  const { items } = library.queue([opened, spotify], true, { type: "queue", ...all });
  expect(items[0].cover).toBe(`/api/cover?id=${items[0].id}`);
  expect(items[1].cover).toBe("https://i.scdn.co/a");
  expect(library.findForCover(items[0].id, [opened]).url).toBe(opened.coverUrl);
  const [alpha] = library.browse({ type: "browse", list: "songs", ...all }).items;
  expect(library.findForCover(alpha.id, []).track).toBe(tracks[1]);
});

test("one missed answer isn't a lost connection, and it comes back by itself", () => {
  const seen: boolean[] = [];
  const watch = new ConnectionWatch((lost) => seen.push(lost));
  watch.answered();
  watch.missed();
  watch.answered();
  watch.missed();
  expect(seen).toEqual([]);
  watch.missed();
  watch.missed();
  expect(seen).toEqual([true]);
  watch.answered();
  watch.answered();
  expect(seen).toEqual([true, false]);
});

test("gives up on a computer that never answers", async () => {
  const server = Bun.serve({ port: 0, hostname: "127.0.0.1", fetch: () => new Promise<Response>(() => {}) });
  await expect(fetchWithin(50, `http://127.0.0.1:${server.port}/`)).rejects.toThrow();
  void server.stop(true);
});

test("streams have no length", () => {
  expect([formatLength(0), formatLength(undefined), formatLength(61_000)]).toEqual(["–:––", "–:––", "1:01"]);
});

test("smart playlists by tempo also know the BPMs that were looked up", () => {
  setCachedBpm("Looked up", "Artist", { bpm: 124 });
  const rules = { ...NO_RULES, bpmFrom: 120, bpmTo: 130 };
  const { library } = share({
    tracks: [song("Tagged", { bpm: 128 }), song("Looked up", { artist: "Artist" }), song("Slow", { bpm: 80 }), song("Unknown")],
    playlists: [{ id: "s", name: "Fast", createdAt: 0, tracks: [], rules }],
  });
  const fast = library.browse({ type: "browse", list: "playlists", ...all }).items.find((i) => isGroup(i) && i.name === "Fast") as RemoteGroup;
  expect(names(library.browse({ type: "browse", list: "playlists", group: fast.id, ...all }).items).sort()).toEqual(["Looked up", "Tagged"]);
});

test("a device that was removed gets the pairing page without an error first", async () => {
  const real = { fetch: globalThis.fetch, window: globalThis.window };
  let reloads = 0;
  globalThis.fetch = (async () => new Response("<html>", { status: 401 })) as unknown as typeof fetch;
  globalThis.window = { location: { reload: () => void reloads++ } } as unknown as typeof globalThis.window;
  try {
    const outcome = await Promise.race([remote.queue(0, 10).then(() => "answer", () => "error"), Bun.sleep(20).then(() => "nothing")]);
    expect([outcome, reloads]).toEqual(["nothing", 1]);
  } finally {
    Object.assign(globalThis, real);
  }
});
