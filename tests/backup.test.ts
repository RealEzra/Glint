import { expect, test } from "bun:test";
import { type BackupData, backupContents, createBackup, mergeNotes, mergePinned, mergePlaylists, parseBackup } from "../src/lib/backup/backup";
import type { ListeningRecord } from "../src/lib/history/types";
import type { TrackRef } from "../src/lib/local/playlists";

const ref = (path: string, title = path): TrackRef => ({ path, title, artist: "A", album: "B", durationMs: 200_000 });
const play = (playedAt: number, trackId = "t1") => ({ trackId, name: "Song", artist: "A", durationMs: 1000, listenedMs: 900, playedAt, albumArt: `data:image/jpeg;base64,${trackId}` });

const data: BackupData = {
  settings: { theme: "light", soloistApiKey: "secret-key" },
  notes: { t1: { note: "Hello", bookmarks: [{ id: "b1", timeMs: 5000, label: "Solo" }] } },
  songLyrics: {
    "song|a": [
      { durationMs: 1000, offsetMs: -300, lyrics: null },
      { durationMs: 9000, offsetMs: 0, lyrics: { source: "lrclib", id: 7, text: "[00:01.00]Hi", instrumental: false } },
    ],
    "other|a": [{ durationMs: 1000, offsetMs: 0, lyrics: { source: "none" } }],
  },
  pinned: [{ uri: "spotify:album:abcdefghijk", kind: "album", title: "Album", coverUrl: null, spotifyUrl: "https://open.spotify.com/album/abcdefghijk", addedAt: 5 }],
  plays: [play(1), play(2), play(3, "t2")],
  playlists: { favorites: [ref("a")], playlists: [{ id: "p1", name: "Mix", createdAt: 1, tracks: [ref("a"), ref("b")] }] },
};

test("everything comes back, except the Soloist key", () => {
  const raw = createBackup(data, "0.4.0", 1234);
  expect(raw).not.toContain("secret-key");
  expect(raw.split("base64,t1").length - 1).toBe(1); // one cover for both plays
  expect(parseBackup(raw, "0.4.0")).toEqual({ ...data, settings: { theme: "light" }, createdAt: 1234 });
  expect(parseBackup(`\uFEFF${raw}`, "0.5.0").plays).toHaveLength(3);
});

test("a play keeps every detail about the song", () => {
  // Required, so a field that's added to plays later fails here until backups keep it too
  const full: Required<ListeningRecord> = {
    trackId: "t1", name: "Song", artist: "A", album: "Album", albumArtist: "B", albumArt: "https://example.com/a.jpg", source: "Spotify", genre: "Jazz",
    year: 1998, bpm: 92.5, key: "F minor", format: "FLAC", durationMs: 1000, listenedMs: 900, playedAt: 5, importId: 9,
  };
  expect(parseBackup(createBackup({ ...data, plays: [full] }, "0.6.0"), "0.6.0").plays).toEqual([full]);
});

test("details of a play that make no sense are left out", () => {
  const odd = { trackId: "t", name: "n", artist: "a", durationMs: 1, playedAt: 1, album: 5, source: " ", genre: {}, year: 12, bpm: -4, key: null, format: [] };
  const raw = JSON.stringify({ app: "glint", format: 1, plays: [odd, { ...odd, playedAt: 2, trackId: "u", year: 3000, bpm: "120" }], covers: { t: "javascript:alert(1)", u: "http://example.com/a.jpg" } });
  expect(parseBackup(raw, "0.6.0").plays).toEqual([
    { trackId: "t", name: "n", artist: "a", durationMs: 1, playedAt: 1, albumArt: undefined },
    { trackId: "u", name: "n", artist: "a", durationMs: 1, playedAt: 2, albumArt: undefined },
  ]);
});

test("a key that was added to the file by hand is ignored", () => {
  const raw = JSON.stringify({ app: "glint", format: 1, settings: { soloistApiKey: "x", theme: "dark" } });
  expect(parseBackup(raw, "0.4.0").settings).toEqual({ theme: "dark" });
});

test("other files and newer backups are refused", () => {
  for (const raw of ["", "{", createBackup(data, "0.4.0").slice(0, -20)]) expect(() => parseBackup(raw, "0.4.0")).toThrow("damaged");
  for (const raw of ["[]", "null", "{}", '{"app":"other","format":1}']) expect(() => parseBackup(raw, "0.4.0")).toThrow("isn't a Glint backup");
  expect(() => parseBackup(createBackup(data, "0.10.0"), "0.9.0")).toThrow("newer version");
  expect(() => parseBackup('{"app":"glint","format":2}', "0.4.0")).toThrow("newer version");
});

test("damaged entries are left out, and numbers suit the playlist file", () => {
  const backup = parseBackup(
    JSON.stringify({
      app: "glint",
      format: 1,
      settings: [],
      notes: { bad: 5, empty: { note: "", bookmarks: [] }, ok: { note: "x", bookmarks: [null, { timeMs: 1 }] } },
      songLyrics: { a: [{ offsetMs: "1" }, { offsetMs: 9e9 }, { lyrics: { source: "own" } }], b: 5 },
      pinned: [{ uri: "spotify:album:x", kind: "album", spotifyUrl: "https://evil.example/" }],
      plays: [null, { playedAt: "1", trackId: "t", name: "n" }, { playedAt: 7, trackId: "constructor", name: "n" }],
      playlists: { favorites: [{ path: "a", durationMs: -1.5 }, { title: "no path" }], playlists: [{ id: "p", tracks: "?" }] },
    }),
    "0.4.0"
  );
  expect(backup.settings).toBeNull();
  expect(backup.notes).toEqual({ ok: { note: "x", bookmarks: [] } });
  expect(backup.songLyrics).toEqual({ a: [{ durationMs: 0, offsetMs: 60_000, lyrics: null }] });
  expect(backup.pinned).toEqual([]);
  expect(backup.plays).toEqual([{ trackId: "constructor", name: "n", artist: "", durationMs: 0, playedAt: 7, albumArt: undefined }]);
  expect(backup.playlists).toEqual({
    favorites: [{ path: "a", title: "", artist: "", album: "", durationMs: 0 }],
    playlists: [{ id: "p", name: "Playlist", createdAt: 0, tracks: [] }],
  });
});

test("restoring adds without deleting, and a second time changes nothing", () => {
  const notes = { t1: { note: "Mine", bookmarks: [{ id: "b2", timeMs: 1000, label: "Intro" }] }, t9: { note: "Kept", bookmarks: [] } };
  const merged = mergeNotes(notes, data.notes);
  expect(merged.t1.note).toBe("Mine\n\nHello");
  expect(merged.t1.bookmarks.map((b) => b.id)).toEqual(["b2", "b1"]);
  expect(merged.t9.note).toBe("Kept");
  expect(mergeNotes(merged, data.notes)).toEqual(merged);
  expect(mergeNotes({}, data.notes)).toEqual(data.notes);
  expect(mergePinned(data.pinned, data.pinned)).toEqual(data.pinned);

  const current = {
    favorites: [ref("/phone/a.mp3", "a")],
    playlists: [{ id: "p1", name: "Renamed", createdAt: 1, tracks: [ref("c")] }, { id: "p2", name: "Mine", createdAt: 2, tracks: [] }],
  };
  const lists = mergePlaylists(current, data.playlists);
  expect(lists.favorites).toEqual(current.favorites); // the same song at another path
  expect(lists.playlists.map((p) => [p.name, p.tracks.map((t) => t.path)])).toEqual([["Renamed", ["c", "a", "b"]], ["Mine", []]]);
  expect(mergePlaylists(lists, data.playlists)).toEqual(lists);
});

test("lists what a backup holds", () => {
  expect(backupContents(data)).toEqual(["1 playlist", "1 favorite", "1 song with notes or bookmarks", "3 songs with changed lyrics", "1 pinned Spotify link", "3 plays"]);
  const two = { t1: data.notes.t1, t2: data.notes.t1 };
  expect(backupContents({ ...data, notes: two })[2]).toBe("2 songs with notes or bookmarks");
});
