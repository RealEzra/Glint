import { expect, test } from "bun:test";
import { readSongNames, readVersion, sameVersion, scriptFits } from "../src/lib/songName";

/** Names as YouTube, browsers and untagged files give them, with the song they really are first. */
const NAMES: [title: string, artist: string, ...names: string[]][] = [
  ["Queen – Bohemian Rhapsody (Official Video Remastered)", "Queen Official", "Queen: Bohemian Rhapsody"],
  ["Bohemian Rhapsody", "Queen Official", "Queen: Bohemian Rhapsody"],
  ["Adele - Hello (Official Music Video)", "Adele", "Adele: Hello"],
  ["Adele - Hello", "Adele - Topic", "Adele: Hello"],
  ["The Weeknd - Blinding Lights (Official Video)", "TheWeekndVEVO", "The Weeknd: Blinding Lights"],
  ["YOASOBI「アイドル」 Official Music Video", "YOASOBI", "YOASOBI: YOASOBI「アイドル」", "YOASOBI: アイドル"],
  ["BTS (방탄소년단) 'Dynamite' Official MV", "HYBE LABELS", "HYBE LABELS: BTS (방탄소년단) 'Dynamite'", "BTS: Dynamite"],
  ["Группа крови", "Группа КИНО", "КИНО: Группа крови"],
  ["Tame Impala - The Less I Know The Better (Official Video)", "tameimpalaVEVO", "Tame Impala: The Less I Know The Better"],
  ["Arctic Monkeys - 505 (Lyrics)", "Vibe Music", "Arctic Monkeys: 505", "505: Arctic Monkeys"],
  ["505 (Lyrics) - Arctic Monkeys", "Zenith Audio", "505: Arctic Monkeys", "Arctic Monkeys: 505"],
  ["Nirvana - The Man Who Sold The World (MTV Unplugged)", "NirvanaVEVO", "Nirvana: The Man Who Sold The World (MTV Unplugged)", "Nirvana: The Man Who Sold The World"],
  ["Numb (Official Music Video) [4K UPGRADE] – Linkin Park", "Linkin Park", "Linkin Park: Numb"],
  ["Luis Fonsi - Despacito ft. Daddy Yankee", "LuisFonsiVEVO", "Luis Fonsi: Despacito"],
  ["Rick Astley - Never Gonna Give You Up (Official Video) (4K Remaster)", "Rick Astley", "Rick Astley: Never Gonna Give You Up"],
  ["Arctic Monkeys - 505", "Unknown Artist", "Arctic Monkeys: 505", "505: Arctic Monkeys"],
  ["01 - Arctic Monkeys - 505", "", "Arctic Monkeys: 505", "505: Arctic Monkeys"],
  ["arctic monkeys // 505 lyrics", "steric", "arctic monkeys: 505", "505: arctic monkeys"],
  ["Blinding Lights by The Weeknd", "Someone", "Someone: Blinding Lights by The Weeknd", "The Weeknd: Blinding Lights"],
  ["Stand by Me (Official Audio)", "Ben E. King", "Ben E. King: Stand by Me", "Me: Stand"],
  ["【MV】Lemon | Official Video", "米津玄師", "米津玄師: Lemon"],
  // The player gives no album, but this still isn't by someone called Love of My Life
  ["Love of My Life - Live at Wembley", "Queen", "Queen: Love of My Life"],
  ["Under Pressure - Remastered 2011", "Queen, David Bowie", "Queen: Under Pressure"],
  // Without an artist, many songs share these
  ["Too Sweet", "Unknown Artist"],
  ["Hello", ""],
];

test("finds the song and artist in the names of videos and files", () => {
  for (const [title, artist, ...names] of NAMES) expect(readSongNames(title, artist).map((n) => `${n.artist}: ${n.title}`)).toEqual(names);
});

test("with an album, only the title is tidied", () => {
  const read = (title: string, artist = "Artist") => readSongNames(title, artist, "Album").map((n) => `${n.artist}: ${n.title}`);
  expect(read("Song - Live")).toEqual(["Artist: Song - Live", "Artist: Song"]);
  expect(read("Heroes - 2017 - Remaster")).toEqual(["Artist: Heroes"]);
  expect(read('Shallow (From "A Star Is Born")')).toEqual(["Artist: Shallow"]);
  expect(read("Song (Explicit)")).toEqual(["Artist: Song"]);
  expect(read("Get Lucky (feat. Pharrell Williams)", "Daft Punk, Pharrell Williams")).toEqual(["Daft Punk: Get Lucky"]);
  expect(read("Artist - Song", "")).toEqual([]);
});

test("knows which names can be the same recording", () => {
  const same = (a: string, b: string) => sameVersion(readVersion(a), readVersion(b));
  for (const other of ["Song (Someone Remix)", "Song (Karaoke Version)", "Song [Instrumental]", "Song (slowed + reverb)", "Song - Nightcore", "Song (10 Minute Version)", "Song (Japanese Ver.)", "Song (Demo)"]) {
    expect(same("Song (Official Video)", other)).toBe(false);
    expect(same(other, other.toUpperCase())).toBe(true);
  }
  expect(same("Song - Radio Edit", "Song")).toBe(true);
  expect(same("Wall, Pt. 2", "Wall (Part II)")).toBe(true);
  expect(same("Wall, Pt. 2", "Wall (Part 1)")).toBe(false);
  expect(readVersion("Song (Live at Wembley)").live).toBe(true);
  expect(readVersion("Song", "MTV Unplugged In New York").live).toBe(true);
  expect(readVersion("Violet", "Live Through This").live).toBe(false);
});

test("lyrics without any of the title's letters are a translation", () => {
  expect(scriptFits("Группа крови", "It's such a warm place")).toBe(false);
  expect(scriptFits("Группа крови", "Тёплое место")).toBe(true);
  expect(scriptFits("アイドル", "Invincible smile")).toBe(false);
  expect(scriptFits("アイドル", "無敵の笑顔 アイドル")).toBe(true);
  expect(scriptFits("APT.", "아파트 아파트")).toBe(true);
  expect(scriptFits("Группа крови", "")).toBe(true);
});
