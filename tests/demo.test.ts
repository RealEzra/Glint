import { expect, test } from "bun:test";
import { readdirSync } from "node:fs";
import { buildDemoHistory, demoSessions } from "../src/lib/demo/demoHistory";
import { DEMO_LIBRARY, DEMO_TRANSLATIONS, demoCover, getDemoLibraryLyrics, SERVER_ALBUMS, songsOf } from "../src/lib/demo/demoLibrary";
import { demoDevice, demoLights, nextPreview } from "../src/lib/demo/demoLights";
import { askDemoServer, DEMO_SERVER, demoDetails } from "../src/lib/demo/demoServer";
import { canAskPlays } from "../src/lib/foryou/quizRounds";
import { canRomanize } from "../src/lib/lyrics/romanize";

const NOW = new Date(2026, 11, 27, 15).getTime();

test("the demo's songs each have their own path and a cover", () => {
  const all = [...DEMO_LIBRARY, ...SERVER_ALBUMS.flatMap(songsOf)];
  expect(new Set(all.map((t) => t.path)).size).toBe(all.length);
  for (const track of all) expect(demoCover(track)).toStartWith("data:image/svg+xml");
});

test("the demo's history is months long, in the past, and never two songs at once", () => {
  const plays = buildDemoHistory(NOW);
  expect(plays.length).toBeGreaterThan(300);
  expect(new Set(plays.map((p) => p.name)).size).toBeGreaterThan(20);
  expect(NOW - plays.at(-1)!.playedAt).toBeGreaterThan(90 * 86_400_000);
  plays.forEach((p, i) => {
    expect(p.playedAt + p.listenedMs!).toBeLessThanOrEqual(NOW);
    if (i > 0) expect(p.playedAt + p.listenedMs!).toBeLessThanOrEqual(plays[i - 1].playedAt);
  });
  const [stream] = demoSessions(NOW);
  expect(plays.filter((p) => p.playedAt >= stream.startedAt && p.playedAt <= stream.endedAt!).length).toBeGreaterThan(5);
});

test("the demo has enough plays to ask what was played more, and a new library doesn't", () => {
  const counts = new Map<string, number>();
  for (const { name, artist } of buildDemoHistory(NOW)) counts.set(`${name}|${artist}`, (counts.get(`${name}|${artist}`) ?? 0) + 1);
  expect(canAskPlays(DEMO_LIBRARY, (t) => counts.get(`${t.title}|${t.artist}`) ?? 0)).toBe(true);
  expect(canAskPlays(DEMO_LIBRARY, () => 2)).toBe(false);
  expect(canAskPlays(DEMO_LIBRARY, () => 0)).toBe(false);
});

test("the demo's music server answers for everything it lists", () => {
  const albums = (askDemoServer("getAlbumList2", { type: "newest", size: "50", offset: "0" }) as any).albumList2.album;
  expect(albums).toHaveLength(SERVER_ALBUMS.length);
  for (const { id, songCount } of albums) {
    const { song } = (askDemoServer("getAlbum", { id }) as any).album;
    expect(song).toHaveLength(songCount);
    for (const s of song) expect((askDemoServer("getSong", { id: s.id }) as any).song.title).toBe(s.title);
  }
  for (const { artist } of (askDemoServer("getArtists", {}) as any).artists.index) {
    for (const { id, albumCount } of artist) expect((askDemoServer("getArtist", { id }) as any).artist.album).toHaveLength(albumCount);
  }
  for (const { id, songCount } of (askDemoServer("getPlaylists", {}) as any).playlists.playlist) {
    expect((askDemoServer("getPlaylist", { id }) as any).playlist.entry).toHaveLength(songCount);
  }
  expect((askDemoServer("search3", { query: "nocturne rain", songCount: "10", songOffset: "0" }) as any).searchResult3.song.map((s: any) => s.title)).toEqual(["Nocturne for Rain"]);
  expect(DEMO_SERVER.key).toMatch(/^[0-9a-f]+$/);
});

test("every demo song has details, and the same ones each time", () => {
  for (const { path } of DEMO_LIBRARY) expect(demoDetails(path)).toEqual(demoDetails(path));
  expect(() => demoDetails("demo/nothing")).toThrow();
});

test("each Japanese line in the demo has Latin letters to show and a translation", () => {
  const lines = getDemoLibraryLyrics("夜の海", "青いラジオ")!.syncedLines;
  expect(lines.length).toBeGreaterThan(3);
  for (const { text } of lines) {
    expect(canRomanize(text)).toBe(true);
    expect(DEMO_TRANSLATIONS[text]).toBeTruthy();
  }
});

test("the lights preview eases toward its colors without flashing", () => {
  const settings = { colors: [[255, 0, 0], [0, 0, 255]] as [number, number, number][], mode: "beat" as const, brightness: 1 };
  let shown = nextPreview([], { ...settings, bands: Array(16).fill(0), seconds: 0 });
  for (let i = 1; i < 60; i++) {
    const next = nextPreview(shown, { ...settings, bands: Array(16).fill(i % 2), seconds: i / 15 });
    next.forEach((color, at) => color.forEach((c, k) => {
      expect(c >= 0 && c <= 255).toBe(true);
      expect(Math.abs(c - shown[at][k])).toBeLessThan(62);
    }));
    shown = next;
  }
  expect(shown.flat().some((c) => c > 60)).toBe(true);
  expect(new Set([...demoLights().devices, demoDevice("wled")].map((d) => d.id)).size).toBe(4);
});

test("the demo stands in for every command the pages ask through it", async () => {
  const asked = new Set<string>();
  for (const path of readdirSync(new URL("../src", import.meta.url), { recursive: true }) as string[]) {
    if (!/\.tsx?$/.test(path) || path.includes("demo/")) continue;
    const text = await Bun.file(new URL(`../src/${path}`, import.meta.url)).text();
    if (!text.includes('from "@/lib/native"')) continue;
    for (const [, name] of text.matchAll(/\binvoke(?:<[^(]*>)?\(\s*"(\w+)"/g)) asked.add(name);
  }
  expect(asked.size).toBeGreaterThan(12);
  const desktop = await Bun.file(new URL("../src/lib/demo/demoDesktop.ts", import.meta.url)).text();
  expect([...asked].filter((name) => !desktop.includes(`${name}:`))).toEqual([]);
});
