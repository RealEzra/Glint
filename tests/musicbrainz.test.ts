import { expect, test } from "bun:test";
import { type Answer, findCredits, pickRecording, plainTitle, politely, readCredits, searchFor } from "../src/lib/credits/musicbrainz";

const song = { title: "Get Lucky", artist: "Daft Punk", album: "Random Access Memories", durationMs: 369_000.4, fromFile: true };
const on = (count: number, album = "Hits") => Array.from({ length: count }, () => ({ title: album }));

test("titles lose what players add, but keep what makes a version different", () => {
  for (const title of [
    "Song - Remastered 2011", "Song - 2011 Remaster", "Song (2015 Remastered Version)", "Song (feat. Someone & Co.)", "Song [ft. X] - Radio Edit", "Song feat. Someone",
  ]) expect(plainTitle(title)).toBe("Song");
  for (const title of ["Song (Live)", "Song - Someone Remix", "Song (Acoustic)", "Remastered", "Stereo Love", "Defeat"]) expect(plainTitle(title)).toBe(title);
});

test("searches by name, artist and length, and by code when there is one", () => {
  expect(searchFor(song)).toBe('+recording:"Get Lucky" +artist:"Daft Punk" +dur:[365000 TO 373000] release:"Random Access Memories"');
  expect(searchFor({ ...song, title: 'Say "Hi"\\', artist: "Earth, Wind & Fire", album: "" })).toBe(
    '+recording:"Say \\"Hi\\"\\\\" +artist:("Earth, Wind & Fire" OR "Earth") +dur:[365000 TO 373000]'
  );
  expect(searchFor({ ...song, isrc: "us-qx9-13-00108" })).toStartWith("isrc:USQX91300108 OR (+recording");
  expect(searchFor({ ...song, artist: "Unknown Artist", isrc: "USQX91300108" })).toBe("isrc:USQX91300108");
  // Spotify says 364 seconds when it fades the last 5
  expect(searchFor({ ...song, durationMs: 364_000, fromFile: false })).toContain("+dur:[360000 TO 380000]");
  expect(searchFor({ ...song, title: "The Days - NOTION Remix" })).toStartWith('+recording:"The Days NOTION Remix" ');
  // Too little to be sure
  for (const part of [{ title: " " }, { artist: "" }, { artist: "Unknown artist" }, { durationMs: 0 }, { artist: "", isrc: "nonsense" }]) {
    expect(searchFor({ ...song, ...part })).toBeNull();
  }
});

test("picks the real recording from its many versions", () => {
  const album = song.album;
  const found = [
    { id: "reel", title: "Get Lucky", releases: on(1, album) },
    { id: "drumless", title: "Get Lucky (Drumless Edition)", releases: on(90, album) },
    { id: "album", title: "Get Lucky", releases: on(40, album), isrcs: ["USQX91300108"] },
    { id: "hits", title: "Get Lucky", releases: on(200) },
    { id: "video", title: "Get Lucky", releases: on(300, album), video: true },
  ];
  expect(pickRecording(found, song)).toBe("album");
  expect(pickRecording(found, { ...song, album: "Mixtape" })).toBe("hits");
  expect(pickRecording(found, { ...song, title: "GET LUCKY (feat. Pharrell Williams)", album: "random access memories" })).toBe("album");
  expect(pickRecording(found, { ...song, title: "Wrong name", album: "", isrc: "USQX91300108" })).toBe("album");
  expect(pickRecording(found, { ...song, title: "Get Lucky (Someone Remix)" })).toBeNull();
  expect(pickRecording([{ id: "remix", title: "The Days (NOTION remix)" }], { ...song, title: "The Days - NOTION Remix" })).toBe("remix");
  expect(pickRecording([], song)).toBeNull();
  expect(pickRecording([{ id: "curly", title: "Don’t Stop" }], { ...song, title: "Don't Stop" })).toBe("curly");
  expect(pickRecording([{ id: "x", title: "???" }], { ...song, title: "!!!" })).toBeNull();
});

test("lists credits by role, writers first", () => {
  const by = (type: string, name: string, attributes: string[] = []) => ({ type, attributes, artist: { name } });
  const result = readCredits({
    id: "b1a9",
    "first-release-date": "1975-11-21",
    relations: [
      by("engineer", "Kris", ["additional"]),
      by("instrument", "Roger Taylor", ["drums (drum set)"]),
      by("instrument", "Paul Jackson, Jr.", ["guitar", "guest"]),
      by("instrument", "Brian May", ["guitar"]),
      by("producer", "Queen"),
      by("producer", "Someone", ["co"]),
      by("vocal", "Freddie Mercury", ["lead vocals", "other vocals"]),
      by("vocal", "Brian May", ["other vocals"]),
      by("phonographic copyright", "A label"),
      by("constructor", "Nobody"),
      { type: "samples from", attributes: [] },
      { type: "mix", artist: { name: "Sting" }, "target-credit": "G. Sumner" },
      { type: "performance", work: { relations: [by("composer", "Freddie Mercury"), { type: "based on" }] } },
    ],
  });
  expect(result).toEqual({
    url: "https://musicbrainz.org/recording/b1a9",
    firstReleased: "1975-11-21",
    credits: [
      { role: "Composer", names: ["Freddie Mercury"] },
      { role: "Producer", names: ["Queen"] },
      { role: "Co-producer", names: ["Someone"] },
      { role: "Lead vocals", names: ["Freddie Mercury"] },
      { role: "Vocals", names: ["Freddie Mercury", "Brian May"] },
      { role: "Drums", names: ["Roger Taylor"] },
      { role: "Guitar", names: ["Paul Jackson, Jr.", "Brian May"] },
      { role: "Mix engineer", names: ["G. Sumner"] },
      { role: "Additional engineer", names: ["Kris"] },
    ],
  });
});

test("asks for nothing more than it needs", async () => {
  const asked: string[] = [];
  const ask = async (path: string) => {
    asked.push(path);
    return path.startsWith("?") ? { recordings: [{ id: "abc", title: "Get Lucky" }] } : { id: "abc" };
  };
  expect(await findCredits(song, ask)).toEqual({ url: "https://musicbrainz.org/recording/abc", firstReleased: null, credits: [] });
  expect(new URLSearchParams(asked[0]).get("query")).toBe(searchFor(song));
  expect(asked[1]).toStartWith("/abc?");
  expect(await findCredits({ ...song, title: "Other" }, ask)).toBeNull();
  expect(asked).toHaveLength(3);
  expect(await findCredits({ ...song, artist: "" }, ask)).toBeNull();
  expect(asked).toHaveLength(3);
});

test("waits between requests and tries again while MusicBrainz is busy", async () => {
  const log: string[] = [];
  const run = (answers: (Answer | Error)[]) =>
    politely(
      async (path) => {
        log.push(path);
        const answer = answers.shift()!;
        if (answer instanceof Error) throw answer;
        return answer;
      },
      async () => void log.push("wait")
    );
  const busy = { status: 503, body: "" };
  const ok = { status: 200, body: "1" };
  const ask = run([busy, ok, ok]);
  expect(await Promise.all([ask("a"), ask("b")])).toEqual([1, 1]);
  expect(log.slice(0, 5)).toEqual(["a", "wait", "b", "wait", "a"]);

  expect(run([busy, busy, busy, busy, busy, ok])("c")).rejects.toThrow("busy right now");
  expect(run([{ status: 400, body: "" }])("d")).rejects.toThrow("400");
  const after = run([new Error("offline"), ok]);
  expect(after("e")).rejects.toThrow("offline");
  expect(await after("f")).toBe(1);
});
