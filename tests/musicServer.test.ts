import { afterAll, beforeAll, beforeEach, expect, test } from "bun:test";
import { mergePlaylists } from "../src/lib/backup/backup";
import { SharedLibrary } from "../src/lib/companion/sharedLibrary";
import { isGroup } from "../src/lib/companion/protocol";
import { Deck } from "../src/lib/local/deck";
import { addRefs, toRef, TrackFinder } from "../src/lib/local/playlists";
import type { LocalTrack } from "../src/lib/local/types";
import { lyricsSourceName, readLocalLyrics } from "../src/lib/lyrics/localLyrics";
import { fetchAlbums, fetchSongs, fetchSongsOfAlbums, readServerLyrics } from "../src/lib/server/request";
import { isServerPath, readServerPath, serverPath } from "../src/lib/server/serverSong";
import { listOf, lyricsText, needsMp3, readGain, toDetails, toTrack, toTracks } from "../src/lib/server/subsonic";

const KEY = "0a1b2c3d4e5f";
const child = { id: "t/1 é", title: "Song", artist: "Artist", album: "Album", albumId: "al-1", artistId: 7, coverArt: "c1", duration: 200, track: 2, suffix: "flac" };
const online = toTrack(child, KEY);
const file: LocalTrack = { path: "/music/song.flac", title: "Song", artist: "Artist", album: "Album", durationMs: 200_000 };

// ---- Stand-ins for the native app and the audio element ----

type Answer = (args: Record<string, any>) => unknown;
let native: Record<string, Answer> = {};
let asked: { command: string; args: Record<string, any> }[] = [];
const keep = { window: Object.getOwnPropertyDescriptor(globalThis, "window"), Audio: globalThis.Audio, media: globalThis.HTMLMediaElement, fetch: globalThis.fetch };

class FakeAudio extends EventTarget {
  src = "";
  currentTime = 0;
  duration = NaN;
  readyState = 4;
  playing = false;
  play = async () => void (this.playing = true);
  pause = () => void (this.playing = false);
  load() {}
  removeAttribute() {
    this.src = "";
  }
  canPlayType = (type: string) => (/ogg|webm/.test(type) ? "" : "maybe");
}

beforeAll(() => {
  const internals = {
    invoke: async (command: string, args: Record<string, unknown>) => {
      asked.push({ command, args });
      if (!native[command]) throw new Error(`Nothing answers ${command}`);
      return native[command](args);
    },
    convertFileSrc: (path: string, protocol: string) => `${protocol}://localhost/${encodeURIComponent(path)}`,
  };
  Object.defineProperty(globalThis, "window", { configurable: true, value: { __TAURI_INTERNALS__: internals, location: { search: "" } } });
  globalThis.Audio = FakeAudio as unknown as typeof Audio;
  Object.assign(globalThis, { HTMLMediaElement: { HAVE_FUTURE_DATA: 3 } });
});
beforeEach(() => {
  native = {};
  asked = [];
});
afterAll(() => {
  if (keep.window) Object.defineProperty(globalThis, "window", keep.window);
  else delete (globalThis as { window?: unknown }).window;
  globalThis.Audio = keep.Audio;
  Object.assign(globalThis, { HTMLMediaElement: keep.media });
  globalThis.fetch = keep.fetch;
});

const settle = () => new Promise((resolve) => setTimeout(resolve, 5));

test("server songs have paths that no file has", () => {
  expect(readServerPath(online.path)).toEqual({ server: KEY, id: "t/1 é" });
  expect(online.path).not.toContain("/");
  for (const path of ["/music/server:1:2.mp3", "C:\\server:1:2", "server:", "server:xyz:1", "server:ab:%E0%A4%A", "", undefined]) expect(isServerPath(path)).toBe(false);
});

test("reads what servers send, also when they leave things out", () => {
  expect(online).toMatchObject({ title: "Song", durationMs: 200_000, trackNumber: 2, onServer: { albumId: "al-1", artistId: "7", coverId: "c1" } });
  expect(toTrack({ id: 5 }, KEY)).toMatchObject({ path: serverPath(KEY, "5"), title: "Unknown title", artist: "Unknown Artist", album: "", durationMs: 0 });
  expect(toTracks([child, { id: "d", isDir: true }, { id: "v", isVideo: true }], KEY)).toHaveLength(1);
  expect([toTrack({ id: 5, bpm: 128 }, KEY).bpm, toTrack({ id: 5, bpm: 0 }, KEY).bpm]).toEqual([128, undefined]);
  const people = [{ role: "producer", artist: { name: "Bo" } }, { role: "performer", subRole: "guitar", artist: { name: "Flo" } }, { role: "composer", artist: { name: "Ada" } }, { role: "artist", artist: { name: "Artist" } }, {}];
  expect(toDetails({ id: 5, contributors: people })).toMatchObject({
    credits: [{ role: "Composer", names: ["Ada"] }, { role: "Producer", names: ["Bo"] }, { role: "Guitar", names: ["Flo"] }],
  });
  expect(listOf(undefined)).toEqual([]);
  expect(listOf({ id: 1 })).toEqual([{ id: 1 }]);
  expect(readGain({ id: 1, replayGain: { trackGain: -7.5 } })).toEqual({ song: -7.5, album: null });
  expect(readGain({ id: 1, replayGain: { trackGain: 0, albumGain: 0 } })).toBeNull();
  expect(toDetails({ ...child, bitRate: 900, samplingRate: 44100, isrc: ["X1"] })).toMatchObject({ format: "FLAC", bitrate: 900, sampleRate: 44100, isrc: "X1" });
});

test("a file and a server song never stand in for each other", () => {
  const finder = new TrackFinder([file], KEY);
  const ref = toRef(online);
  expect(finder.find(ref)?.path).toBe(online.path);
  // Lists compare songs by object
  expect(finder.find(ref)).toBe(finder.find({ ...ref }));
  expect(finder.find(toRef(file))).toBe(file);
  expect(finder.findSong("Song", "Artist", 200_000)).toBe(file);

  // Without the server, or with another one
  expect(new TrackFinder([file]).find(ref)).toBeNull();
  expect(new TrackFinder([file], "ffff").find(ref)).toBeNull();
  // And the other way around
  const songs = new TrackFinder([online], KEY);
  expect(songs.find(toRef(file))).toBeNull();
  expect(songs.findSong("Song", "Artist", 200_000)).toBeNull();
});

test("playlists and backups keep both", () => {
  const refs = addRefs([], [file, online, online]);
  expect(refs.map((r) => r.path)).toEqual([file.path, online.path]);
  const saved = { favorites: refs, playlists: [] };
  expect(mergePlaylists({ favorites: [toRef(file)], playlists: [] }, saved).favorites).toHaveLength(2);
  expect(mergePlaylists(saved, saved).favorites).toHaveLength(2);
});

test("phones can play server songs in playlists without learning where they are", () => {
  const data = { tracks: [file], favorites: [toRef(online), toRef(file)], playlists: [], history: [], loading: false, server: KEY };
  const library = new SharedLibrary(() => ({ ...data }));
  const all = { offset: 0, limit: 60 };
  const lists = library.browse({ type: "browse", list: "playlists", ...all });
  const [favorites] = lists.items.filter(isGroup);
  const songs = library.browse({ type: "browse", list: "playlists", group: favorites.id, ...all });
  expect(songs.total).toBe(2);
  expect(JSON.stringify([lists, songs])).not.toContain(KEY);
  expect(library.play({ type: "play", list: "playlists", group: favorites.id }).tracks[0].path).toBe(online.path);
  expect(library.findForCover(songs.items[0].id, []).track?.path).toBe(online.path);
  expect(library.browse({ type: "browse", list: "songs", ...all }).total).toBe(1);

  data.server = "";
  expect(library.browse({ type: "browse", list: "playlists", ...all }).items[0]).toMatchObject({ songs: 1 });
});

test("reads synced lyrics first, then plain ones", () => {
  const plain = { synced: false, line: [{ value: "One" }, { value: "Two" }] };
  const synced = { synced: true, offset: 500, line: [{ start: 1500, value: "One" }, { start: 65_250, value: "Two" }] };
  expect(lyricsText([plain, synced])).toBe("[00:01.00]One\n[01:04.75]Two");
  expect(lyricsText([{ synced: true, line: [] }, plain])).toBe("One\nTwo");
  expect(lyricsText([])).toBeNull();
  const read = readLocalLyrics({ file: null, tags: null, server: lyricsText([synced]) })!;
  expect(read.syncedLines).toEqual([{ timeMs: 1000, text: "One" }, { timeMs: 64_750, text: "Two" }]);
  expect(lyricsSourceName(read)).toBe("your music server");
});

test("asks older servers for lyrics by title", async () => {
  native.ask_music_server = ({ method }) => {
    if (method === "getLyricsBySongId") throw { kind: "other", message: "The server couldn't do that." };
    return method === "getSong" ? { song: child } : { lyrics: { value: "Words" } };
  };
  expect((await readServerLyrics({ server: KEY, id: "1" })).server).toBe("Words");
  expect(asked.at(-1)!.args.params).toEqual({ artist: "Artist", title: "Song" });
  // Without a connection there's no point in asking again
  native.ask_music_server = () => { throw { kind: "offline", message: "Gone" }; };
  asked = [];
  expect(readServerLyrics({ server: KEY, id: "1" })).rejects.toThrow("Gone");
  expect(asked).toHaveLength(1);
});

test("lists come in pages", async () => {
  native.ask_music_server = ({ params }) => {
    const from = Number(params.offset ?? params.songOffset);
    const size = Number(params.size ?? params.songCount);
    const items = Array.from({ length: Math.max(0, Math.min(size, 250 - from)) }, (_, i) => ({ id: from + i, name: `${from + i}`, title: `${from + i}` }));
    return params.size ? { albumList2: { album: items } } : { searchResult3: { song: items } };
  };
  const albums = [await fetchAlbums(KEY, "title", 0), await fetchAlbums(KEY, "title", 2)];
  expect(albums.map((p) => [p.items.length, p.items[0].id, p.more])).toEqual([[100, "0", true], [50, "200", false]]);
  const songs = await fetchSongs(KEY, "", 1);
  expect([songs.items.length, songs.items[0].title, songs.more]).toEqual([50, "200", false]);

  native.ask_music_server = ({ params }) => ({ album: { id: params.id, song: [{ id: `${params.id}-1` }, { id: `${params.id}-2` }] } });
  const all = await fetchSongsOfAlbums(KEY, ["a", "b", "c", "d", "e"].map((id) => ({ id })));
  expect(all.map((t) => readServerPath(t.path)!.id)).toEqual(["a-1", "a-2", "b-1", "b-2", "c-1", "c-2", "d-1", "d-2", "e-1", "e-2"]);
});

test("asks for a converted song only when the webview can't play it", () => {
  const canPlay = (type: string) => type.includes("mpeg") || type.includes("flac");
  expect(["mp3", "FLAC", "opus", "wma", undefined].map((s) => needsMp3(s, canPlay))).toEqual([false, false, true, true, false]);
});

const makeDeck = () => {
  const failed: (string | null)[] = [];
  const deck = new Deck({ onChange: () => {}, onEnd: () => {}, onFail: (d) => failed.push(d.blocked?.message ?? null) });
  return { deck, failed, audio: deck.audio as unknown as FakeAudio };
};

test("plays server songs from inside the app, with their loudness", async () => {
  native.ask_music_server = () => ({ song: { ...child, replayGain: { trackGain: -8 } } });
  const { deck, audio } = makeDeck();
  void deck.open(online, 30);
  deck.play();
  await settle();
  const url = new URL(audio.src);
  expect([url.protocol, url.host, url.pathname]).toEqual(["glint-music:", "localhost", "/song"]);
  expect(Object.fromEntries(url.searchParams)).toEqual({ server: KEY, id: "t/1 é" });
  expect([audio.currentTime, audio.playing, deck.gain?.song]).toEqual([30, true, -8]);

  native.ask_music_server = () => ({ song: { ...child, suffix: "opus" } });
  await deck.open(online);
  expect(new URL(audio.src).searchParams.get("as")).toBe("mp3");
});

test("waits at the same place while the server is away", async () => {
  const { deck, failed, audio } = makeDeck();
  native.ask_music_server = () => ({ song: child });
  await deck.open(online);
  audio.currentTime = 42;
  audio.dispatchEvent(new Event("timeupdate"));
  globalThis.fetch = (async () => new Response("Glint can't reach the server.", { status: 503 })) as unknown as typeof fetch;
  audio.dispatchEvent(new Event("error"));
  await settle();
  expect(failed).toEqual(["Glint can't reach the server."]);
  expect(deck.positionMs).toBe(42_000);

  native.ask_music_server = () => { throw { kind: "offline", message: "Still away" }; };
  deck.reopen();
  await settle();
  expect([failed.at(-1), deck.positionMs]).toEqual(["Still away", 42_000]);

  native.ask_music_server = () => ({ song: child });
  deck.reopen();
  deck.play();
  await settle();
  expect([deck.blocked, audio.currentTime, audio.playing]).toEqual([null, 42, true]);

  // A song that's gone is skipped like a missing file
  native.ask_music_server = () => { throw { kind: "missing", message: "Gone" }; };
  await deck.open(online);
  expect(failed.at(-1)).toBeNull();
});

test("tries a converted song when the original doesn't play", async () => {
  const { deck, failed, audio } = makeDeck();
  native.ask_music_server = () => ({ song: child });
  const fetched: string[] = [];
  globalThis.fetch = (async (url: string) => {
    fetched.push(new URL(url).searchParams.get("as") ?? "raw");
    return new Response("sound");
  }) as unknown as typeof fetch;
  await deck.open(online);
  for (let i = 0; i < 3; i++) {
    audio.dispatchEvent(new Event("error"));
    await settle();
  }
  expect(fetched).toEqual(["raw", "mp3"]);
  expect(failed).toEqual([null]);
});
