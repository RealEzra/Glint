import { expect, test } from "bun:test";
import { getLyricsAvailability } from "../src/lib/lyrics/lyricsState";

const lyrics = (over = {}) => ({
  id: 1,
  trackName: "",
  artistName: "",
  instrumental: false,
  syncedLines: [{ timeMs: 0, text: "hi" }],
  plainLyrics: null,
  ...over,
});

test("single-line lyrics tell waiting, missing, and instrumental apart", () => {
  const state = (isLoading: boolean, l: ReturnType<typeof lyrics> | null | undefined) =>
    getLyricsAvailability({ hasTrack: true, isLoading, lyrics: l });
  expect(state(true, undefined)).toBe("loading");
  expect(state(false, null)).toBe("missing");
  expect(state(false, lyrics({ syncedLines: [] }))).toBe("missing");
  expect(state(false, lyrics({ instrumental: true, syncedLines: [] }))).toBe("instrumental");
  expect(state(false, lyrics())).toBe("synced");
  expect(getLyricsAvailability({ hasTrack: false, isLoading: false, lyrics: null })).toBe("idle");
});
