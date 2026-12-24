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
