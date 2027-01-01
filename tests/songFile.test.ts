import { afterEach, expect, test } from "bun:test";
import { canReadSongFiles, chooseLyricsFolder, lyricsFileHint, readSongLyrics, readTrackDetails } from "../src/lib/local/songFile";

const before = (globalThis as any).window;

/** Stands in for the Android app. */
function android(bridge: Record<string, unknown>) {
  const page: any = new EventTarget();
  page.setTimeout = setTimeout;
  page.clearTimeout = clearTimeout;
  page.__GLINT_ANDROID__ = { getMediaSessionJson: () => "{}", ...bridge };
  (globalThis as any).window = page;
  return (event: string, detail: unknown) => page.dispatchEvent(new CustomEvent(event, { detail }));
}

afterEach(() => {
  if (before === undefined) delete (globalThis as any).window;
  else (globalThis as any).window = before;
});

test("reads details and lyrics through Android", async () => {
  const asked: unknown[] = [];
  const send = android({
    requestSongFile: (id: number, path: string, lyrics: boolean) => {
      asked.push([path, lyrics]);
      const result = path === "/broken.mp3" ? null : lyrics ? { file: null, tags: "Words" } : { format: "MP3" };
      queueMicrotask(() => send("glint-song-file", { id, result }));
    },
  });
  expect(canReadSongFiles()).toBe(true);
  expect(await readSongLyrics("/a.mp3")).toEqual({ file: null, tags: "Words" });
  expect((await readTrackDetails("/a.mp3")).format).toBe("MP3");
  expect(readTrackDetails("/broken.mp3")).rejects.toThrow("couldn't read");
  expect(asked).toEqual([["/a.mp3", true], ["/a.mp3", false], ["/broken.mp3", false]]);
});

test("choosing a lyrics folder can be cancelled or fail", async () => {
  let result = "chosen";
  const send = android({ chooseLyricsFolder: () => queueMicrotask(() => send("glint-lyrics-folder", { result })) });
  expect(await chooseLyricsFolder()).toBe(true);
  result = "cancelled";
  expect(await chooseLyricsFolder()).toBe(false);
  result = "error";
  expect(chooseLyricsFolder()).rejects.toThrow("Choose one on this phone");
});

test("the hint fits what this phone allows", () => {
  const folder = (needed: boolean, name: string) => android({ getLyricsFolderJson: () => JSON.stringify({ needed, folder: name }) });
  folder(true, "");
  expect(lyricsFileHint()).toContain("Library > Manage");
  folder(true, "Music");
  expect(lyricsFileHint()).toEndWith("next to the song, in Music.");
  folder(false, "");
  expect(lyricsFileHint()).toEndWith("next to the song.");
});
