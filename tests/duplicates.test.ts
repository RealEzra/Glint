import { afterAll, beforeAll, expect, test } from "bun:test";
import { backupContents, type BackupData, createBackup, mergePlaylists, parseBackup } from "../src/lib/backup/backup";
import { SharedLibrary } from "../src/lib/companion/sharedLibrary";
import { isGroup } from "../src/lib/companion/protocol";
import { findCopies, splitPath } from "../src/lib/local/duplicates";
import { everyTrack, splitHidden } from "../src/lib/local/hiddenCopies";
import { type PlaylistFile, toRef, TrackFinder } from "../src/lib/local/playlists";
import type { LocalTrack } from "../src/lib/local/types";
import { fakeApp } from "./fakeApp";

const song = (path: string, title: string, x: Partial<LocalTrack> = {}): LocalTrack => ({ path, title, artist: "Ada", album: "One", durationMs: 200_000, ...x });
const paths = async (tracks: LocalTrack[]) => (await findCopies(tracks))!.map((g) => g.copies.map((t) => t.path));

test("finds the same recording under other names, the largest file first", async () => {
  const tracks = [
    song("/a.mp3", "Night Drive (2011 Remaster)", { size: 8 }),
    song("/a.flac", "Night Drive", { size: 30, artist: "Ada & Bo", durationMs: 203_000 }),
    song("/b.mp3", "Night Drive (Live)"),
    song("/c.mp3", "Night Drive", { artist: "Somebody Else" }),
    song("/d.mp3", "Night Drive", { durationMs: 300_000 }),
    song("/e.mp3", "Dawn"),
    song("/f.mp3", "dawn (feat. Bo)", { size: 5 }),
  ];
  const expected = [["/f.mp3", "/e.mp3"], ["/a.flac", "/a.mp3"]];
  expect(await paths(tracks)).toEqual(expected);
  expect(await paths([...tracks].reverse())).toEqual(expected);
});

test("songs without an artist need the same length, and files without a length still count", async () => {
  const unknown = { artist: "Unknown artist" };
  expect(await paths([song("/1", "Track 1", unknown), song("/2", "Track 1", { ...unknown, durationMs: 203_000 })])).toEqual([]);
  expect(await paths([song("/1", "Track 1", unknown), song("/2", "Track 1", { ...unknown, durationMs: 200_400 })])).toEqual([["/1", "/2"]]);
  expect(await paths([song("/1", "One"), song("/2", "One", { durationMs: 0 })])).toEqual([["/1", "/2"]]);
  expect(await paths([song("/1", ""), song("/2", "")])).toEqual([]);
});

test("50,000 songs are compared quickly, and it can be stopped", async () => {
  const many = Array.from({ length: 50_000 }, (_, i) => song(`/${i}.mp3`, `Song ${i % 25_000}${i % 3 ? "" : " (Remastered 2009)"}`, { artist: `Artist ${(i % 25_000) % 700}` }));
  const start = performance.now();
  expect(await findCopies(many)).toHaveLength(25_000);
  expect(performance.now() - start).toBeLessThan(4000); // about 0.2 s on its own
  // One title for everything would take minutes if each song was compared with each
  const same = many.map((t, i) => ({ ...t, title: "Intro", artist: `Artist ${i}` }));
  expect(await findCopies(same)).toEqual([]);
  const stop = new AbortController();
  stop.abort();
  expect(await findCopies(many, stop.signal)).toBeNull();
});

test("a hidden copy leaves the library, and saved entries still find it", () => {
  const all = [song("/a.mp3", "A"), song("/a.flac", "A"), song("/b.mp3", "B")];
  const library = splitHidden(all, [toRef(all[0])]);
  expect(library.tracks.map((t) => t.path)).toEqual(["/a.flac", "/b.mp3"]);
  const finder = new TrackFinder(everyTrack(library));
  expect(finder.find(toRef(all[0]))?.path).toBe("/a.mp3");
  // Known only by its name, it's the copy that the library shows
  expect(finder.findSong("A", "Ada", 200_000)?.path).toBe("/a.flac");
  expect(finder.find({ ...toRef(all[0]), path: "/gone.mp3" })?.path).toBe("/a.flac");
  expect(everyTrack(library)).toBe(everyTrack(library)); // or every page would draw again and again
  // Another copy with the same names never counts as the hidden one
  expect(splitHidden(all, [{ ...toRef(all[0]), path: "/moved.mp3" }])).toEqual({ tracks: all, hiddenTracks: [] });
});

test("phones find hidden copies in playlists, and not in the library", () => {
  const all = [song("/a.mp3", "A (Remaster)"), song("/a.flac", "A")];
  const library = new SharedLibrary(() => ({ ...splitHidden(all, [toRef(all[0])]), favorites: [toRef(all[0])], playlists: [], history: [], loading: false }));
  const page = { offset: 0, limit: 10 };
  expect(library.browse({ type: "browse", list: "songs", ...page }).items).toHaveLength(1);
  const [favorites] = library.browse({ type: "browse", list: "playlists", ...page }).items;
  if (!isGroup(favorites)) throw new Error("not a group");
  const [copy] = library.browse({ type: "browse", list: "playlists", group: favorites.id, ...page }).items;
  expect(library.enqueue({ type: "enqueue", id: copy.id }).track.path).toBe("/a.mp3");
});

test("backups hold hidden copies, by path", () => {
  const hidden = [toRef(song("/a.mp3", "A")), toRef(song("/b.mp3", "B"))];
  const data: BackupData = { settings: null, notes: {}, songLyrics: {}, pinned: [], plays: [], playlists: { favorites: [], playlists: [], hidden } };
  expect(parseBackup(createBackup(data, "0.8.0"), "0.8.0").playlists).toEqual(data.playlists);
  expect(backupContents(data)).toEqual(["2 hidden copies"]);
  const here: PlaylistFile = { favorites: [], playlists: [], hidden: [toRef(song("/a.flac", "A")), hidden[1]] };
  const merged = mergePlaylists(here, data.playlists);
  expect(merged.hidden).toEqual([...here.hidden!, hidden[0]]);
  expect(mergePlaylists(merged, data.playlists)).toEqual(merged);
  expect(mergePlaylists(here, { favorites: [], playlists: [] }).hidden).toEqual(here.hidden);
});

test("a path is split into its folder and file", () => {
  expect(splitPath("D:\\Music\\A.mp3")).toEqual(["D:\\Music\\", "A.mp3"]);
  expect(splitPath("/music/A.mp3")).toEqual(["/music/", "A.mp3"]);
});

// The real store, with a computer that answers from here
const FILES = [song("/a.mp3", "A"), song("/a.flac", "A"), song("/b.mp3", "B")];
let disk: PlaylistFile;
let undo: () => void;
beforeAll(() => {
  undo = fakeApp(async (command, args: { data: PlaylistFile }) => {
    if (command === "load_playlists") return structuredClone(disk);
    if (command === "save_playlists") return void (disk = structuredClone(args.data));
    if (command.startsWith("library_")) return { folders: ["/"], tracks: structuredClone(FILES) };
  });
});
afterAll(() => undo());

test("the library loads, saves and restores hidden copies", async () => {
  const gone = toRef(song("/usb/gone.mp3", "Gone"));
  disk = { favorites: [toRef(FILES[0])], playlists: [], hidden: [toRef(FILES[0]), gone] };
  const { useLibraryStore } = await import("../src/store/libraryStore");
  const now = () => useLibraryStore.getState();
  const shown = () => now().tracks.map((t) => t.path).sort();
  const saved = () => disk.hidden!.map((r) => r.path);
  const settle = () => now().addPlaylists({ favorites: [], playlists: [] }); // waits for every save before it
  await now().init();
  expect(shown()).toEqual(["/a.flac", "/b.mp3"]);
  expect(now().hiddenTracks.map((t) => t.path)).toEqual(["/a.mp3"]);

  // Any other edit writes them back
  now().createPlaylist("Mix", [FILES[2]]);
  await settle();
  expect(saved()).toEqual(["/a.mp3", gone.path]);
  expect((await now().readPlaylists()).hidden).toEqual(disk.hidden);

  // A favorite whose file is hidden isn't one whose file is gone, so its other copy can be added too
  expect(now().addToPlaylist(null, [FILES[1]])).toBe(1);

  now().showCopies(["/a.mp3"]);
  expect(shown()).toEqual(["/a.flac", "/a.mp3", "/b.mp3"]);
  now().hideCopies([FILES[1]]);
  now().hideCopies([FILES[1]]);
  await settle();
  expect(shown()).toEqual(["/a.mp3", "/b.mp3"]);
  expect(saved()).toEqual([gone.path, "/a.flac"]);
  await now().refresh();
  expect(shown()).toEqual(["/a.mp3", "/b.mp3"]);

  await now().addPlaylists({ favorites: [], playlists: [], hidden: [toRef(FILES[2])] });
  expect(shown()).toEqual(["/a.mp3"]);
  expect(saved()).toEqual([gone.path, "/a.flac", "/b.mp3"]);
});
