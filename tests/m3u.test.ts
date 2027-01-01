import { expect, test } from "bun:test";
import { decodeM3u, type M3uEntry, M3uMatcher, m3uFileName, parseM3u, writeM3u } from "../src/lib/local/m3u";
import type { LocalTrack } from "../src/lib/local/types";

const song = (path: string, title: string, artist = "Artist", durationMs = 200_000): LocalTrack => ({ path, title, artist, album: "", durationMs });
const line = (path: string, label = "", seconds = 0): M3uEntry => ({ path, label, durationMs: seconds * 1000 });

test("reads simple and extended files", () => {
  expect(parseM3u("a.mp3\r\n\r\n# a comment\r\nb.mp3", "Road Trip.m3u")).toEqual({ name: "Road Trip", entries: [line("a.mp3"), line("b.mp3")] });
  expect(
    parseM3u('\uFEFF#EXTM3U\n#PLAYLIST: Best, of all \n#EXTINF:123 logo="a, b" x="1",A, B - Song\nC:\\a.mp3\n#EXTINF:-1,Radio\nhttp://x/y\nz.mp3', "x.M3U8")
  ).toEqual({ name: "Best, of all", entries: [line("C:\\a.mp3", "A, B - Song", 123), line("http://x/y", "Radio"), line("z.mp3")] });
  expect(parseM3u("", ".m3u").name).toBe("Playlist");
});

test("reads older encodings", () => {
  expect(decodeM3u(new TextEncoder().encode("Björk 次.mp3"))).toBe("Björk 次.mp3");
  expect(decodeM3u(new Uint8Array([0x42, 0x6a, 0xf6, 0x72, 0x6b]))).toBe("Björk");
  expect(parseM3u(decodeM3u(new Uint8Array([0xff, 0xfe, 0x61, 0, 0x0a, 0, 0x62, 0])), "x").entries.map((e) => e.path)).toEqual(["a", "b"]);
});

test("finds songs by path, however it's written", () => {
  const hash = song("C:\\Music\\Björk\\100% #1.mp3", "One");
  const other = song("C:\\Music\\Other\\Two words.mp3", "Two");
  const nas = song("\\\\nas\\music\\Three.mp3", "Three");
  const m = new M3uMatcher([hash, other, nas]);
  for (const path of ["C:\\Music\\Björk\\100% #1.mp3", "c:/music/bjo\u0308rk/100% #1.MP3", "Björk\\100% #1.mp3", "..\\Björk/100% #1.mp3", "file:///C:/Music/Bj%C3%B6rk/100%25%20%231.mp3", "/home/me/Björk/100% #1.mp3"]) {
    expect([path, m.find(line(path))]).toEqual([path, hash]);
  }
  expect(m.find(line("Other/Two%20words.mp3"))).toBe(other);
  expect(m.find(line("file://nas/music/Three.mp3"))).toBe(nas);
  expect(m.find(line("https://example.com/Other/Two words.mp3"))).toBeNull();
});

test("doesn't guess between songs with the same file name", () => {
  const a = song("/m/A/01.mp3", "First A", "A");
  const b = song("/m/B/01.mp3", "First B", "B", 100_000);
  const m = new M3uMatcher([a, b]);
  expect(m.find(line("/old/B/01.mp3"))).toBe(b);
  expect(m.find(line("/old/B/01.mp3", "", 300))).toBeNull();
  expect(m.find(line("01.mp3"))).toBeNull();
  expect(m.find(line("01.mp3", "", 100))).toBe(b);
  expect(m.find(line("/old/C/01.mp3"))).toBeNull();
  expect(m.find(line("/old/C/01.mp3", "A - First A", 200))).toBe(a);
  expect(new M3uMatcher([a]).find(line("/old/C/01.mp3"))).toBeNull();
});

test("doesn't take another artist's song with the same file name", () => {
  const adele = song("/m/Adele/25/Hello.mp3", "Hello", "Adele");
  const disc = song("/m/Mix/CD1/02 Hello.mp3", "Hello", "Adele");
  const m = new M3uMatcher([adele, disc]);
  for (const path of ["Hello.mp3", "/old/25/Hello.mp3", "/old/CD1/02 Hello.mp3"]) {
    expect([path, m.find(line(path, "Lionel Richie - Hello", 200))]).toEqual([path, null]);
    expect(m.find(line(path, "Lionel Richie – Hello"))).toBeNull();
  }
  // A folder for a disc says nothing about the album
  const numbers = new M3uMatcher([song("/m/Mix/CD1/01.mp3", "One")]);
  expect(numbers.find(line("/old/Other/CD1/01.mp3"))).toBeNull();
  expect(numbers.find(line("/old/Mix/CD1/01.mp3"))?.title).toBe("One");
  // The right one is found even when the wrong one is in a folder that fits better
  const lionel = song("/m/L/Hello.mp3", "Hello (Remastered)", "Lionel Richie", 201_000);
  expect(new M3uMatcher([adele, lionel]).find(line("/old/25/Hello.mp3", "Lionel Richie - Hello", 200))).toBe(lionel);
});

test("still finds songs whose label is written differently", () => {
  const found = (path: string, title: string, artist: string, label: string) =>
    new M3uMatcher([song(`/m/${path}`, title, artist)]).find(line(`/old/${path}`, label, 200)) !== null;
  expect(found("Hells Bells.mp3", "Hells Bells", "ACDC", "AC/DC - Hells Bells")).toBe(true);
  expect(found("a.mp3", "Get Lucky", "Daft Punk", "Daft Punk feat. Pharrell - Get Lucky")).toBe(true);
  expect(found("a.mp3", "Get Lucky", "Daft Punk feat. Pharrell", "Daft Punk - Get Lucky")).toBe(true);
  expect(found("a.mp3", "Hello", "Adele", "Hello")).toBe(true);
  expect(found("a.mp3", "Hello (Live)", "Adele", "Hello")).toBe(true);
  expect(found("a.mp3", "Hello", "Unknown Artist", "Adele - Hello")).toBe(true);
  expect(found("Pink/So What.mp3", "So What", "P!nk", "Pink - So What")).toBe(true);
  expect(found("Чайковский/Щелкунчик/1.mp3", "March", "Чайковский", "Tchaikovsky - March")).toBe(true);
  // Players write the file's name when a file has no tags
  expect(found("X/track 7.mp3", "Halo", "Beyoncé", "track 7")).toBe(true);
  expect(found("Halo.mp3", "Halo", "Beyoncé", "Depeche Mode - Halo")).toBe(false);
});

test("finds renamed or converted songs by artist and title", () => {
  const live = song("/m/x.flac", "Song", "A - B", 300_000);
  const studio = song("/m/y.flac", "Song", "A - B", 200_000);
  const m = new M3uMatcher([live, studio]);
  expect(m.find(line("gone.mp3", "a - b - SONG", 201))).toBe(studio);
  expect(m.find(line("gone.mp3", "A - B - Song", 100))).toBeNull();
  expect(m.find(line("gone.mp3", "A - B - Song"))).toBe(live);
});

test("exported playlists come back the same", () => {
  const tracks = [song("C:\\M\\a, b.mp3", "One - Two", "A"), song("C:\\M\\次.mp3", "Line\nbreak", "B", 1500)];
  const text = writeM3u("Mix\n1", tracks);
  expect(text).toBe("#EXTM3U\n#PLAYLIST:Mix 1\n#EXTINF:200,A - One - Two\nC:\\M\\a, b.mp3\n#EXTINF:2,B - Line break\nC:\\M\\次.mp3\n");
  const read = parseM3u(text, "x.m3u8");
  const m = new M3uMatcher(tracks);
  expect(read.name).toBe("Mix 1");
  expect(read.entries.map((e) => m.find(e))).toEqual(tracks);
});

test("makes safe file names", () => {
  expect(m3uFileName("AC/DC: best?")).toBe("AC DC best.m3u8");
  expect(m3uFileName("..")).toBe("playlist.m3u8");
});
