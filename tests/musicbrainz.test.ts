import { expect, test } from "bun:test";
import { type Answer, findCredits, politely, rankRecordings, readCredits, searchFor } from "../src/lib/credits/musicbrainz";
import { plainTitle } from "../src/lib/songName";

const song = { title: "Get Lucky", artist: "Daft Punk", album: "Random Access Memories", durationMs: 369_000.4, fromFile: true };
const best = (found: Parameters<typeof rankRecordings>[0], of: Parameters<typeof rankRecordings>[1]) => rankRecordings(found, of)[0] ?? null;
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
  // Browsers often don't know the length, so then it has to be on the album
  expect(searchFor({ ...song, durationMs: 0 })).toBe('+recording:"Get Lucky" +artist:"Daft Punk" +release:"Random Access Memories"');
  // Too little to be sure
  for (const part of [{ title: " " }, { artist: "" }, { artist: "Unknown artist" }, { durationMs: 0, album: "" }, { artist: "", isrc: "nonsense" }]) {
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
  expect(best(found, song)).toBe("album");
  expect(best(found, { ...song, album: "Mixtape" })).toBe("hits");
  expect(best(found, { ...song, title: "GET LUCKY (feat. Pharrell Williams)", album: "random access memories" })).toBe("album");
  expect(best(found, { ...song, title: "Wrong name", album: "", isrc: "USQX91300108" })).toBe("album");
  expect(best(found, { ...song, title: "Get Lucky (Someone Remix)" })).toBeNull();
  expect(best([{ id: "remix", title: "The Days (NOTION remix)" }], { ...song, title: "The Days - NOTION Remix" })).toBe("remix");
  expect(best([], song)).toBeNull();
  expect(best([{ id: "curly", title: "Don’t Stop" }], { ...song, title: "Don't Stop" })).toBe("curly");
  expect(best([{ id: "x", title: "???" }], { ...song, title: "!!!" })).toBeNull();
});

test("lists credits by role, writers first", () => {
  const by = (type: string, name: string, attributes: string[] = []) => ({ type, attributes, artist: { name } });
  const result = readCredits({
    id: "b1a9",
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
  expect(await findCredits(song, ask)).toEqual({ url: "https://musicbrainz.org/recording/abc", credits: [] });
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
      async (ms) => void (ms === 1100 && log.push("wait"))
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

test("lengths and notes tell versions apart", () => {
  const eminem = { title: "Lose Yourself", artist: "Eminem", album: "Curtain Call", durationMs: 326_500 };
  const found = [
    { id: "long", title: "Lose Yourself", length: 342_500, releases: on(1, "Curtain Call") },
    { id: "karaoke", title: "Lose Yourself", length: 326_000, disambiguation: "karaoke version", releases: on(90) },
    { id: "right", title: "Lose Yourself", length: 326_000, releases: on(50) },
    { id: "unknown", title: "Lose Yourself", length: null, releases: on(70) },
  ];
  expect(rankRecordings(found, eminem)).toEqual(["right", "long", "unknown"]);
  // The code is surer than any note
  expect(best([...found, { id: "coded", title: "x", disambiguation: "live", isrcs: ["USIR10211559"] }], { ...eminem, isrc: "USIR10211559" })).toBe("coded");
  expect(best([{ id: "club", title: "Lose Yourself", disambiguation: "original mix" }], eminem)).toBe("club");

  const live = [{ id: "studio", title: "Song", length: 200_000, releases: on(90) }, { id: "concert", title: "Song", length: 201_000, disambiguation: "live, 1986: Wembley", releases: on(1) }];
  const concert = { title: "Song (Live)", artist: "Artist", album: "", durationMs: 200_000 };
  expect(rankRecordings(live, concert)).toEqual(["concert"]);
  expect(rankRecordings(live, { ...concert, title: "Song" })).toEqual(["studio"]);
  // Without a length, only the album can tell
  expect(rankRecordings(found, { ...eminem, durationMs: 0 })).toEqual(["long"]);
});

/** A MusicBrainz with these answers. Recordings that aren't listed have no credits. */
function musicBrainz(search: (query: string) => object[], credited: Record<string, string>) {
  const asked: string[] = [];
  const ask = async (path: string) => {
    asked.push(path.startsWith("?") ? new URLSearchParams(path).get("query")! : path.slice(1, path.indexOf("?")));
    if (path.startsWith("?")) return { recordings: search(new URLSearchParams(path).get("query")!) };
    const id = path.slice(1, path.indexOf("?"));
    return { id, relations: credited[id] ? [{ type: "producer", artist: { name: credited[id] } }] : [] };
  };
  return { ask, asked };
}

test("tries the next recordings when the best one has no credits", async () => {
  const found = ["a", "b", "c", "d"].map((id, i) => ({ id, title: "Get Lucky", length: 369_000, releases: on(9 - i) }));
  const second = musicBrainz(() => found, { b: "Ada" });
  expect((await findCredits(song, second.ask))?.credits).toEqual([{ role: "Producer", names: ["Ada"] }]);
  expect(second.asked.slice(1)).toEqual(["a", "b"]);
  const last = musicBrainz(() => found, { d: "Ada" });
  expect(await findCredits(song, last.ask)).toEqual({ url: "https://musicbrainz.org/recording/a", credits: [] });
  expect(last.asked.slice(1)).toEqual(["a", "b", "c"]);
});

test("uses the ID from the file first, and searches when it's gone", async () => {
  const id = "833f00e1-781f-4edd-90e4-e52712618862";
  const known = musicBrainz(() => [], { [id]: "Ada" });
  expect((await findCredits({ ...song, musicBrainzId: id }, known.ask))?.credits).toHaveLength(1);
  expect(known.asked).toEqual([id]);

  const gone = musicBrainz(() => [{ id: "new", title: "Get Lucky" }], { new: "Bo" });
  const ask = politely(async (path) => (path.startsWith(`/${id}`) ? { status: 404, body: "" } : { status: 200, body: JSON.stringify(await gone.ask(path)) }), async () => {});
  expect((await findCredits({ ...song, musicBrainzId: id }, ask))?.url).toEndWith("/new");
  const odd = musicBrainz(() => [], {});
  await findCredits({ ...song, musicBrainzId: "../artist" }, odd.ask);
  expect(odd.asked.every((q) => q.startsWith("+recording"))).toBe(true);
});

test("finds songs by the names videos have", async () => {
  const right = { id: "numb", title: "Numb", length: 187_000 };
  const { ask, asked } = musicBrainz((query) => (query.startsWith('+recording:"Numb" +artist:"Linkin Park"') ? [right] : []), { numb: "Ada" });
  const video = { title: "Numb (Official Music Video) [4K UPGRADE] – Linkin Park", artist: "Linkin Park", album: "", durationMs: 187_000 };
  expect((await findCredits(video, ask))?.credits).toHaveLength(1);
  expect(asked).toHaveLength(2);
  // A concert isn't the studio recording, even when a video calls it only that
  const concert = musicBrainz(() => [right, { id: "live", title: "Numb", disambiguation: "live, 2003: Texas" }], { numb: "Ada", live: "Bo" });
  expect((await findCredits({ ...video, title: "Linkin Park - Numb (Live in Texas)" }, concert.ask))?.credits[0].names).toEqual(["Bo"]);
});

test("waits longer each time it's busy, and drops what nobody needs anymore", async () => {
  const waits: number[] = [];
  const answers: Answer[] = [{ status: 503, body: "" }, { status: 503, body: "", retryAfter: 5 }, { status: 503, body: "", retryAfter: 900 }, { status: 200, body: "1" }];
  const ask = politely(async () => answers.shift()!, async (ms) => void waits.push(ms));
  expect(await ask("a")).toBe(1);
  expect(waits.filter((ms) => ms !== 1100)).toEqual([1000, 5000, 15_000]);

  const sent: string[] = [];
  const slow = politely(async (path) => (sent.push(path), { status: 200, body: "1" }), async () => {});
  const closed = new AbortController();
  const [first, second, third] = [slow("a"), slow("b", closed.signal), slow("c")];
  closed.abort();
  expect(second).rejects.toThrow();
  expect(await Promise.all([first, third])).toEqual([1, 1]);
  expect(sent).toEqual(["a", "c"]);
});
