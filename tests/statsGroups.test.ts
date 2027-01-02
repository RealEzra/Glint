import { expect, test } from "bun:test";
import { findMemories } from "../src/lib/foryou/memories";
import { recapWeek } from "../src/lib/foryou/weekRecap";
import { statsFor, summarizeArtist, textToDay } from "../src/lib/history/statsRange";
import type { ListeningRecord } from "../src/lib/history/types";
import { reviewYear } from "../src/lib/history/yearReview";

const today = textToDay("2026-12-23")!;
let minute = 0;
const play = (name: string, artist: string, album?: string, x: Partial<ListeningRecord> = {}): ListeningRecord => ({
  trackId: `${name}|${artist}`, name, artist, ...(album && { album }), durationMs: 180_000, playedAt: new Date(2026, 11, 15, 12, minute++).getTime(), ...x,
});
const albums = (history: ListeningRecord[]) => statsFor(history, { kind: "all" }, today).topAlbums.map((a) => [a.name, a.artist, a.plays]);

const gorillaz = [
  play("Cracker Island", "Gorillaz feat. Thundercat", "Cracker Island"),
  play("Oil", "Gorillaz (feat. Stevie Nicks)", "Cracker Island"),
  play("New Gold", "Gorillaz, Tame Impala", "Cracker Island"),
  play("Tarantula", "gorillaz", "Cracker Island"),
  play("Single", "Someone", "Single"), play("Single", "Someone", "Single"),
];

test("an album stays one album when its songs have guests", () => {
  const stats = statsFor(gorillaz, { kind: "all" }, today);
  expect(albums(gorillaz)).toEqual([["Cracker Island", "Gorillaz", 4], ["Single", "Someone", 2]]);
  expect(stats.uniqueAlbums).toBe(2);
  expect(stats.topArtists.map((a) => [a.name, a.plays])).toEqual([["Gorillaz", 4], ["Someone", 2]]);
  expect(summarizeArtist(gorillaz, "Gorillaz")).toMatchObject({ artist: "Gorillaz", totalPlays: 4, uniqueTracks: 4 });
  expect(reviewYear(gorillaz, 2026)).toMatchObject({ artists: 2, topArtists: [{ name: "Gorillaz", plays: 4 }, { name: "Someone", plays: 2 }] });
  expect(recapWeek(gorillaz, textToDay("2026-12-14")!)?.topArtist).toMatchObject({ name: "Gorillaz", plays: 4 });
});

test("a comma can be part of a name", () => {
  const history = [play("September", "Earth, Wind & Fire", "I Am"), play("Fantasy", "Earth, Wind & Fire", "All 'N All"), play("Earfquake", "Tyler, The Creator", "Igor")];
  expect(statsFor(history, { kind: "all" }, today).topArtists.map((a) => a.name)).toEqual(["Earth, Wind & Fire", "Tyler, The Creator"]);
});

test("a compilation is one album, but everyone's greatest hits aren't", () => {
  const artists = ["ABBA", "Queen", "Eagles", "Blondie", "Cher"];
  expect(albums(artists.map((a, i) => play(`Song ${i}`, a, "Now 42")))).toEqual([["Now 42", "Various Artists", 5]]);
  expect(albums(artists.map((a, i) => play(`Song ${i}`, a, "Greatest Hits")))).toHaveLength(5);
  // Three artists could each have an album with that name
  expect(albums(artists.slice(0, 3).map((a, i) => play(`Song ${i}`, a, "Blue")))).toHaveLength(3);
  // And so could ones who have several songs on it
  expect(albums(artists.slice(0, 4).flatMap((a) => [play("One", a, "Home"), play("Two", a, "Home")]))).toHaveLength(4);
});

test("what a play or the library says about the album counts first", () => {
  const history = [
    play("A", "Ann", "Drive", { albumArtist: "Various Artists" }),
    play("B", "Bo", "Drive"),
    play("C", "Ced", "Trip", { albumArtist: "Dee" }),
    play("D", "Dee", "Trip"),
  ];
  expect(albums(history)).toEqual([["Drive", "Various Artists", 2], ["Trip", "Dee", 2]]);
  const loose = [play("E", "Eve", "Duets"), play("F", "Flo", "Duets")];
  const trackLookup = () => ({ album: "Duets", albumArtist: "Gil" });
  expect(statsFor(loose, { kind: "all" }, today, { trackLookup }).topAlbums).toMatchObject([{ name: "Duets", artist: "Gil", plays: 2 }]);
  expect(statsFor(loose, { kind: "all" }, today, { trackLookup: () => ({ album: "Other", albumArtist: "Gil" }) }).topAlbums).toHaveLength(2);
});

test("how an artist began counts all their songs, and says when Glint wasn't there yet", () => {
  const at = (days: number, x: Partial<ListeningRecord> = {}) => ({ playedAt: new Date(2026, 11, 23 - days, 12).getTime(), ...x });
  const history = (more: Partial<ListeningRecord>) => [
    play("Older", "Else", undefined, at(300)),
    play("Start", "Mo feat. Jo", undefined, at(200, more)),
    ...Array.from({ length: 10 }, (_, i) => play("Next", "Mo", undefined, at(100 + i))),
  ];
  const began = (more: Partial<ListeningRecord>) => findMemories(history(more), today).flat().find((m) => m.kind === "first");
  expect(began({})).toMatchObject({ title: "How Mo began", song: { name: "Start" } });
  expect(began({})?.text).toContain("you played in Glint");
  expect(began({ importId: 5 })?.text).not.toContain("in Glint");
});
