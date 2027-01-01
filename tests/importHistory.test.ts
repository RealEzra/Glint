import { afterAll, beforeAll, expect, test } from "bun:test";
import { deflateRawSync } from "node:zlib";
import { pastImports, planImport, playsPerYear } from "../src/lib/history/importPlays";
import { readSpotifyFiles, SpotifyReader } from "../src/lib/history/spotifyHistory";
import type { ListeningRecord } from "../src/lib/history/types";
import type { LocalTrack } from "../src/lib/local/types";
import { fakeHistory } from "./fakeHistory";
import { forgetModules } from "./freshModules";

const at = (time: string) => Date.parse(`2024-05-0${time}Z`);
/** What Spotify writes, with the parts that shouldn't be taken. */
const entry = (end: string, name: string, ms = 180_000, x: object = {}) => ({
  ts: `2024-05-0${end}Z`, platform: "windows", ms_played: ms, conn_country: "SE", ip_addr: "203.0.113.7", master_metadata_track_name: name,
  master_metadata_album_artist_name: "The Band", master_metadata_album_album_name: "Album", spotify_track_uri: "spotify:track:abc", episode_name: null,
  reason_start: "trackdone", reason_end: "trackdone", shuffle: false, skipped: false, offline: false, incognito_mode: false, ...x,
});
const read = (...entries: object[]) => {
  const reader = new SpotifyReader();
  reader.add(JSON.stringify(entries));
  return reader.finish();
};
const glint = (start: string, name: string, listenedMs = 180_000, x: Partial<ListeningRecord> = {}): ListeningRecord => ({
  trackId: `${name.toLowerCase()}::the band`, name, artist: "The Band", durationMs: 181_000, listenedMs, playedAt: at(start), source: "Spotify", ...x,
});
const plan = (history: ReturnType<typeof read>, ours: ListeningRecord[] = [], library: LocalTrack[] = [], withHidden = false) => planImport(history, ours, library, { withHidden, importId: 7 });

/** A small archive, like the one Spotify sends. */
function zip(files: Record<string, string>): File {
  const parts: Buffer[] = [];
  const list: Buffer[] = [];
  let offset = 0;
  for (const [name, text] of Object.entries(files)) {
    const raw = Buffer.from(text);
    const data = deflateRawSync(raw);
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(8, 8);
    local.writeUInt16LE(Buffer.byteLength(name), 26);
    const central = Buffer.alloc(46);
    central.writeUInt32LE(0x02014b50, 0);
    central.writeUInt16LE(8, 10);
    central.writeUInt32LE(data.length, 20);
    central.writeUInt32LE(raw.length, 24);
    central.writeUInt16LE(Buffer.byteLength(name), 28);
    central.writeUInt32LE(offset, 42);
    parts.push(local, Buffer.from(name), data);
    list.push(central, Buffer.from(name));
    offset += 30 + Buffer.byteLength(name) + data.length;
  }
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(Object.keys(files).length, 10);
  end.writeUInt32LE(Buffer.concat(list).length, 12);
  end.writeUInt32LE(offset, 16);
  return new File([Buffer.concat([...parts, ...list, end])], "my_spotify_data.zip");
}

test("takes only the song and the time, and counts what's left out", async () => {
  const history = read(
    entry("1T10:03:00", "One"),
    entry("1T10:03:00", "One"), // the same play in another file
    entry("1T10:10:00", "Short", 19_999),
    entry("1T11:00:00", null as never, 900_000, { episode_name: "Talk", master_metadata_album_artist_name: null }),
    entry("1T12:00:00", "Two", 60_000, { reason_end: "fwdbtn" }),
    { ts: "nonsense", ms_played: 60_000 }
  );
  expect([history.plays.length, history.brief, history.spoken]).toEqual([2, 1, 1]);
  const { plays } = await plan(history);
  expect(plays[0]).toEqual({
    trackId: "one::the band", name: "One", artist: "The Band", album: "Album", source: "Spotify", durationMs: 180_000, listenedMs: 180_000, playedAt: at("1T10:00:00"), importId: 7,
  });
  // Only whole plays say how long a song is
  expect(plays[1]).toMatchObject({ durationMs: 0, listenedMs: 60_000 });
  expect(JSON.stringify([history, plays])).not.toMatch(/203\.0|SE"|windows/);
});

test("reads several files and archives, and says what's wrong with others", async () => {
  const one = JSON.stringify([entry("1T10:03:00", "Ünë")]);
  const two = JSON.stringify([entry("2T10:03:00", "Two")]);
  const archive = zip({ "Spotify Extended Streaming History/Streaming_History_Audio_2024_1.json": one, "Spotify Extended Streaming History/ReadMeFirst.pdf": "x", "Playlist1.json": "{" });
  const history = await readSpotifyFiles([archive, new File([two], "endsong_0.json")]);
  expect(history.plays.map((p) => p.name)).toEqual(["Ünë", "Two"]);
  await expect(readSpotifyFiles([new File(["{}"], "a.json")])).rejects.toThrow("no Spotify history");
  await expect(readSpotifyFiles([new File(["{"], "a.json")])).rejects.toThrow("damaged");
  await expect(readSpotifyFiles([new File([JSON.stringify([{ endTime: "2024-01-01 10:00", artistName: "a", trackName: "b", msPlayed: 5 }])], "a.json")])).rejects.toThrow("short history");
  const broken = new File([(await archive.arrayBuffer()).slice(0, 200)], "a.zip");
  await expect(readSpotifyFiles([broken])).rejects.toThrow("damaged");
});

test("plays that Glint has aren't added again", async () => {
  const history = read(
    entry("1T10:03:00", "One - Remastered 2011"), // Glint saw it, 2 seconds off
    entry("1T10:06:00", "One - Remastered 2011"), // on repeat, while Glint was closed
    entry("1T11:20:00", "Paused"), // paused for 10 minutes in between
    entry("1T12:01:00", "Moved", 60_000), entry("1T12:03:00", "Moved", 118_000), // one play on two speakers
    entry("1T13:03:00", "Mine"), // Glint played its own file then
    entry("1T14:03:00", "Intro", 180_000, { master_metadata_album_artist_name: "Someone else" })
  );
  const ours = [
    glint("1T10:00:02", "One"),
    glint("1T11:07:00", "Paused"),
    glint("1T12:00:00", "Moved"),
    glint("1T13:00:00", "Mine", 180_000, { source: "Local Files" }),
    glint("1T14:10:00", "Intro"),
  ];
  const { plays, known } = await plan(history, ours);
  expect(known).toBe(4);
  expect(plays.map((p) => [p.name, p.playedAt])).toEqual([["One", at("1T10:03:00")], ["Mine", at("1T13:00:00") + 1], ["Intro", at("1T14:00:00")]]);
  // The same song has the name and length that Glint knows, so it's one song in Stats
  expect(plays[0]).toMatchObject({ trackId: "one::the band", durationMs: 181_000 });
});

test("the same files again add nothing", async () => {
  // Also with a song on repeat, and two plays that began at the same moment
  const history = read(...Array.from({ length: 9 }, (_, i) => entry(`1T10:0${i}:30`, "Loop", 60_000)), entry("1T10:00:30", "Other", 60_000));
  const first = await plan(history);
  expect(first.plays).toHaveLength(10);
  expect(new Set(first.plays.map((p) => p.playedAt)).size).toBe(10);
  const second = await plan(history, first.plays);
  expect([second.plays.length, second.known]).toEqual([0, 10]);
});

test("private sessions are only added when asked, and years are counted", async () => {
  const history = read(entry("1T10:03:00", "One", 180_000, { incognito_mode: true }), entry("2T10:03:00", "Two"));
  expect(await plan(history)).toMatchObject({ hidden: 1, plays: [{ name: "Two" }] });
  const all = await plan(history, [], [], true);
  expect(all.plays).toHaveLength(2);
  expect(playsPerYear(all.plays)).toEqual([{ year: 2024, plays: 2 }]);
  expect(pastImports(all.plays)).toEqual([{ id: 7, plays: 2, first: at("1T10:00:00"), last: at("2T10:00:00") }]);
});

const { stores, globals } = fakeHistory();
const saved = new Map<string, string>();
const real = new Map<string, PropertyDescriptor | undefined>();
let store: typeof import("../src/store/extrasStore").useExtrasStore;
beforeAll(async () => {
  forgetModules();
  const window = Object.assign(new EventTarget(), {
    setTimeout, clearTimeout, setInterval, clearInterval,
    matchMedia: () => ({ matches: false, addEventListener: () => {} }),
    location: { search: "", hash: "", pathname: "/", hostname: "localhost", href: "http://localhost/" },
  });
  const localStorage = { getItem: (k: string) => saved.get(k) ?? null, setItem: (k: string, v: string) => void saved.set(k, v), removeItem: (k: string) => void saved.delete(k) };
  for (const [key, value] of Object.entries({ ...globals, window, localStorage })) {
    real.set(key, Object.getOwnPropertyDescriptor(globalThis, key));
    Object.defineProperty(globalThis, key, { value, configurable: true, writable: true });
  }
  store = (await import("../src/store/extrasStore")).useExtrasStore;
});
afterAll(() => {
  forgetModules();
  for (const [key, old] of real) {
    if (old) Object.defineProperty(globalThis, key, old);
    else delete (globalThis as Record<string, unknown>)[key];
  }
});

test("an import is saved in parts and can be removed as a whole", async () => {
  const own = glint("9T10:00:00", "Mine");
  stores.plays.set(own.playedAt, own);
  await store.getState().loadHistory();
  const many = Array.from({ length: 5000 }, (_, i): ListeningRecord => ({ ...glint("1T00:00:00", `Song ${i % 50}`), playedAt: 1_600_000_000_000 + i * 200_000, importId: 7 }));
  const steps: number[] = [];
  await store.getState().importPlays(many, (n) => steps.push(n));
  expect(steps).toEqual([2000, 4000, 5000]);
  expect([stores.plays.size, store.getState().listeningHistory.length]).toEqual([5001, 5001]);
  expect(store.getState().listeningHistory.at(-1)).toMatchObject({ name: "Mine" });
  await store.getState().removeImport(7);
  expect([[...stores.plays.keys()], store.getState().listeningHistory.length]).toEqual([[own.playedAt], 1]);
  // Glint doesn't take that for a lost history
  expect(Number(saved.get("glint_backup_declined"))).toBeGreaterThan(0);
});
