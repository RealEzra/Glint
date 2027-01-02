import { expect, test } from "bun:test";
import { planHour, type RadioIdeas, radioIdeas, startTimes, swapRadioSong } from "../src/lib/foryou/radioHour";
import { type DjSong, djSong, rankEnergy } from "../src/lib/foryou/smartDj";
import type { ListeningRecord } from "../src/lib/history/types";
import type { LocalTrack } from "../src/lib/local/types";

const DAY = 86_400_000;
const NOW = new Date(2027, 0, 2, 20).getTime();
const track = (i: number, more: Partial<LocalTrack> = {}): LocalTrack => ({ path: `/${i}`, title: `Song ${i}`, artist: `Artist ${i % 20}`, album: `Album ${i % 20}`, durationMs: 200_000 + i * 100, trackNumber: Math.floor(i / 20), ...more });
const TRACKS = [
  ...Array.from({ length: 60 }, (_, i) => track(i, { genre: i % 3 ? "Rock" : "Ambient" })),
  ...Array.from({ length: 4 }, (_, i) => track(100 + i, { artist: "Nobody Yet", album: "Dusty" })),
  track(200, { artist: "Someone New", album: "", addedAt: (NOW - 5 * DAY) / 1000 }),
  track(201, { artist: "Artist 1", album: "" }),
];
const play = (t: LocalTrack, playedAt: number): ListeningRecord => ({ trackId: t.path, name: t.title, artist: t.artist, album: t.album, durationMs: t.durationMs, playedAt });
const HISTORY = TRACKS.slice(0, 60).flatMap((t, i) => Array.from({ length: 12 }, (_, k) => play(t, NOW - DAY * (k < 2 && i < 10 ? 365 + k : k < 6 && i >= 50 ? 2 + k : 90 + i * 7 + k * 9))));
const library = (history: ListeningRecord[]): DjSong[] => rankEnergy(TRACKS.map((t) => djSong(t, { favorite: false, plays: history.filter((p) => p.trackId === t.path).length, last: 0 })));
const find = (p: { name: string }) => TRACKS.find((t) => t.title === p.name) ?? null;
const ideas = () => radioIdeas(library(HISTORY), HISTORY, NOW, find);

test("knows what was on a year ago this week, what's new, and what was never heard", () => {
  const all = ideas();
  const week = all.get("week")!;
  expect(week[0]).toMatchObject({ title: "A year ago this week", text: "You played it twice that week." });
  expect(week.filter((i) => i.text.includes("twice")).length).toBe(10);
  expect(all.get("lately")?.[0].title).toBe("On repeat right now");
  expect(all.get("album")?.map((i) => i.song.track.album)).toEqual(["Dusty"]);
  expect(all.get("new")?.map((i) => i.song.track.path)).toEqual(["/200"]);
  expect(all.get("unheard")?.map((i) => i.song.track.path)).toContain("/201");
});

test("the hour is about an hour, has no song twice, and ends calm", () => {
  for (let seed = 1; seed < 40; seed++) {
    const hour = planHour(ideas(), seed)!;
    const long = startTimes(hour).at(-1)! + hour.at(-1)!.song.track.durationMs;
    expect(long).toBeGreaterThan(54 * 60_000);
    expect(long).toBeLessThan(62 * 60_000);
    expect(new Set(hour.map((i) => i.song.name)).size).toBe(hour.length);
    expect(hour[0].kind).toBe("often");
    expect(hour.slice(-2).map((i) => i.kind)).toEqual(["calm", "calm"]);
    expect(hour.at(-1)!.title).toBe("The last song");
    const body = hour.slice(0, -2);
    body.forEach((i, at) => expect(body.slice(Math.max(0, at - 3), at).some((o) => o.song.artist === i.song.artist)).toBe(false));
  }
  expect(planHour(ideas(), 1)!.map((i) => i.song.name)).not.toEqual(planHour(ideas(), 2)!.map((i) => i.song.name));
});

test("without a history there's no show", () => {
  expect(planHour(radioIdeas(library([]), [], NOW, find), 1)).toBeNull();
  expect(planHour(new Map() as RadioIdeas, 1)).toBeNull();
});

test("a song can be swapped for another with its own reason, and the last one stays calm", () => {
  const all = ideas();
  const hour = planHour(all, 3)!;
  const other = swapRadioSong(hour, 1, all, 5)!;
  expect(other[1].song.name).not.toBe(hour[1].song.name);
  expect(other[1].kind).toBe(hour[1].kind);
  expect(other.filter((_, i) => i !== 1)).toEqual(hour.filter((_, i) => i !== 1));
  const end = swapRadioSong(hour, hour.length - 1, all, 5)!.at(-1)!;
  expect([end.kind, end.title]).toEqual(["calm", "The last song"]);
  // The only album that was never played gives its place to something else
  const album = hour.findIndex((i) => i.kind === "album");
  expect(swapRadioSong(hour, album, all, 5)![album].kind).not.toBe("album");
});
