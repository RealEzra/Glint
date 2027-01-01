import { afterEach, expect, test } from "bun:test";
import { fetchLyrics } from "../src/lib/lyrics/lrclib";

const realFetch = globalThis.fetch;
afterEach(() => {
  globalThis.fetch = realFetch;
});

const song = { id: 7, trackName: "Song", artistName: "Artist", instrumental: false, plainLyrics: "Words", syncedLyrics: null };

/** Answers the exact lookup, then the search. A number is an error status. */
function lrclib(exact: unknown, search: unknown) {
  globalThis.fetch = (async (url: string) => {
    const answer = url.includes("/api/get?") ? exact : search;
    return typeof answer === "number" ? new Response("", { status: answer }) : Response.json(answer);
  }) as unknown as typeof fetch;
  return fetchLyrics({ trackName: "Song", artistName: "Artist" });
}

test("a song LRCLIB doesn't have gets no lyrics", async () => {
  expect(await lrclib(404, [])).toBeNull();
  expect(await lrclib(404, [{ ...song, artistName: "Someone else" }])).toBeNull();
  expect(await lrclib(404, 404)).toBeNull();
});

test("an outage isn't mistaken for a song without lyrics", async () => {
  for (const status of [429, 500, 503]) {
    await expect(lrclib(404, status)).rejects.toThrow(String(status));
    await expect(lrclib(status, [])).rejects.toThrow(String(status));
  }
});

test("the search can still answer while the exact lookup fails", async () => {
  expect((await lrclib(503, [song]))?.id).toBe(7);
  expect((await lrclib(song, 500))?.id).toBe(7);
});

interface Entry { title: string; artist: string; album?: string; sec: number; synced?: string; plain?: string; instrumental?: boolean }

/** Works like LRCLIB: exact names within 2 seconds, or a search for all the words of both names. */
function catalog(entries: Entry[]) {
  const asked: string[] = [];
  const all = entries.map((e, i) => ({
    id: i + 1, trackName: e.title, artistName: e.artist, albumName: e.album ?? "", duration: e.sec, instrumental: Boolean(e.instrumental),
    plainLyrics: e.plain ?? null, syncedLyrics: e.synced ? `[00:01.00]${e.synced}` : null,
  }));
  const words = (text: string) => text.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? [];
  const has = (text: string, asked: string) => words(asked).every((w) => words(text).includes(w));
  globalThis.fetch = (async (address: string) => {
    const url = new URL(address);
    const get = (name: string) => url.searchParams.get(name) ?? "";
    asked.push(`${url.pathname.split("/").pop()} ${get("artist_name")}: ${get("track_name")}`);
    if (url.pathname.endsWith("/search")) return Response.json(all.filter((e) => has(e.trackName, get("track_name")) && has(e.artistName, get("artist_name"))));
    const exact = all.find((e) =>
      e.trackName.toLowerCase() === get("track_name").toLowerCase() && e.artistName.toLowerCase() === get("artist_name").toLowerCase() &&
      (!get("album_name") || e.albumName === get("album_name")) && (!get("duration") || Math.abs(e.duration - Number(get("duration"))) <= 2));
    return exact ? Response.json(exact) : new Response("", { status: 404 });
  }) as unknown as typeof fetch;
  return asked;
}
const find = async (trackName: string, artistName: string, sec: number, albumName?: string) => {
  const lyrics = await fetchLyrics({ trackName, artistName, albumName, durationMs: sec * 1000 });
  return lyrics && (lyrics.syncedLines.length > 0 ? `synced: ${lyrics.syncedLines[0].text}` : `words: ${lyrics.plainLyrics}`);
};

test("finds songs by the names videos and untagged files have", async () => {
  catalog([
    { title: "Blinding Lights", artist: "The Weeknd", sec: 263, synced: "right" },
    { title: "505", artist: "Arctic Monkeys", sec: 254, synced: "right" },
    { title: "Dynamite", artist: "BTS", sec: 224, synced: "right" },
    { title: "アイドル", artist: "YOASOBI", sec: 226, synced: "アイドル" },
    { title: "Numb", artist: "Linkin Park", sec: 187, synced: "right" },
  ]);
  expect(await find("The Weeknd - Blinding Lights (Official Video)", "TheWeekndVEVO", 263)).toBe("synced: right");
  expect(await find("Arctic Monkeys - 505 (Lyrics)", "Vibe Music", 254)).toBe("synced: right");
  expect(await find("505 - Arctic Monkeys", "Vibe Music", 254)).toBe("synced: right");
  expect(await find("Arctic Monkeys - 505", "", 254)).toBe("synced: right");
  expect(await find("BTS (방탄소년단) 'Dynamite' Official MV", "HYBE LABELS", 224)).toBe("synced: right");
  expect(await find("YOASOBI「アイドル」 Official Music Video", "YOASOBI", 226)).toBe("synced: アイドル");
  expect(await find("Numb (Official Music Video) [4K UPGRADE] – Linkin Park", "Linkin Park", 187)).toBe("synced: right");
});

test("takes the version with the nearest length", async () => {
  catalog([
    { title: "Song", artist: "Artist", album: "A", sec: 212, synced: "far" },
    { title: "Song", artist: "Artist", album: "B", sec: 204, synced: "near" },
    { title: "Song", artist: "Artist", album: "C", sec: 200, plain: "no times" },
  ]);
  expect(await find("Song - Remastered 2011", "Artist", 201, "D")).toBe("synced: near");
});

test("live versions and other recordings don't get the studio song's times", async () => {
  catalog([
    { title: "Song", artist: "Artist", album: "Studio", sec: 200, synced: "studio" },
    { title: "Song", artist: "Artist", album: "Live at Wembley", sec: 230, synced: "wembley" },
  ]);
  expect(await find("Artist - Song (Live at the Arena)", "Artist", 201)).toBe("words: studio");
  expect(await find("Song - Live", "Artist", 201, "Tour Album")).toBe("words: studio");
  expect(await find("Song (2011 Remaster)", "Artist", 201, "Live in Paris")).toBe("words: studio");
  expect(await find("Song (Live at Wembley)", "Artist", 230)).toBe("synced: wembley");
  // And the other way around
  expect(await find("Artist - Song", "Someone", 229)).toBe("words: wembley");
  for (const other of ["Song (Karaoke Version)", "Song (Nightcore)", "Song (slowed + reverb)", "Song (Someone Remix)", "Song (Instrumental)", "Song (Korean Version)"]) {
    expect(await find(`Artist - ${other}`, "Someone", 200)).toBeNull();
  }
});

test("a video with another length gets the words without times", async () => {
  catalog([{ title: "Hello", artist: "Adele", sec: 296, synced: "it's me" }]);
  expect(await find("Adele - Hello (Official Video)", "AdeleVEVO", 303)).toBe("words: it's me");
  expect(await find("Adele - Hello (Official Video)", "AdeleVEVO", 367)).toBeNull();
  // Spotify's crossfade shortens songs, which keep their times
  expect(await find("Hello", "Adele", 290, "25")).toBe("synced: it's me");
});

test("words in another language give way to the real ones", async () => {
  const translation = { title: "Группа крови", artist: "Группа КИНО", sec: 285, plain: "It's such a warm place" };
  catalog([translation, { title: "Группа крови", artist: "Кино", sec: 284, synced: "Тёплое место" }]);
  expect(await find("Группа крови", "Группа КИНО", 285)).toBe("synced: Тёплое место");
  catalog([translation]);
  expect(await find("Группа крови", "Группа КИНО", 285)).toBe("words: It's such a warm place");
});

test("a song's name alone isn't enough, and another artist's song never counts", async () => {
  const asked = catalog([{ title: "Hello", artist: "Lionel Richie", sec: 250, synced: "is it me" }, { title: "(One)", artist: "Artist", sec: 250, synced: "one" }]);
  expect(await find("Hello", "", 250)).toBeNull();
  expect(asked).toEqual([]);
  expect(await find("Adele - Hello", "AdeleVEVO", 250)).toBeNull();
  expect(await find("(Two)", "Artist", 250)).toBeNull();
});

test("songs LRCLIB has take one request, and unknown ones only a few", async () => {
  const asked = catalog([{ title: "Song", artist: "Artist", album: "Album", sec: 200, synced: "right" }]);
  expect(await find("Song", "Artist", 200, "Album")).toBe("synced: right");
  expect(asked).toEqual(["get Artist: Song"]);
  asked.length = 0;
  expect(await find("Other", "Artist", 200, "Album")).toBeNull();
  expect(asked).toEqual(["get Artist: Other", "search Artist: Other"]);
  asked.length = 0;
  expect(await find("Unknown - Name (Video)", "Uploader", 200)).toBeNull();
  expect(asked.length).toBeLessThanOrEqual(4);
});
