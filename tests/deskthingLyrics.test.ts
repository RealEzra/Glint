import { afterEach, expect, test } from "bun:test";
import { existsSync, readFileSync } from "node:fs";
import { dirname, relative, resolve } from "node:path";
import { findOnlineLyrics } from "../deskthing-app/src/onlineLyrics";

const realFetch = globalThis.fetch;
const realNow = Date.now;
afterEach(() => {
  globalThis.fetch = realFetch;
  Date.now = realNow;
});

/** Answers the exact lookup, then the search. A number is an error status. */
function lrclib(exact: unknown, search: unknown) {
  const it = { asked: 0 };
  globalThis.fetch = (async (url: string) => {
    it.asked++;
    const answer = url.includes("/api/get?") ? exact : search;
    return typeof answer === "number" ? new Response("", { status: answer }) : Response.json(answer);
  }) as unknown as typeof fetch;
  return it;
}
const entry = (trackName: string, artistName: string, duration: number, syncedLyrics: string) => ({
  id: 1, trackName, artistName, duration, instrumental: false, plainLyrics: null, syncedLyrics,
});
const song = (title: string, artist = "Someone") => ({ title, artist, album: "", durationMs: 200_000 });

test("the Car Thing reads every kind of timing", async () => {
  lrclib(entry("Times", "Someone", 200, "[offset:+500]\n[00:10.00][01:05.50]Chorus\n[00:20.25]<00:20.25>Word <00:20.80>by word"), []);
  const lines = await findOnlineLyrics(song("Times", "Someone, Else"));
  expect(lines.map((l) => `${l.timeMs} ${l.text}`)).toEqual(["9500 Chorus", "19750 Word by word", "65000 Chorus"]);
});

test("the Car Thing never shows another song's lyrics", async () => {
  lrclib(404, [
    entry("Right", "Another band", 200, "[00:01.00]wrong artist"),
    entry("Something else", "Someone", 200, "[00:01.00]wrong song"),
    entry("Right (Live)", "Someone", 200, "[00:01.00]wrong version"),
    entry("Right", "Someone", 201, "[00:01.00]right"),
  ]);
  expect((await findOnlineLyrics(song("Right"))).map((l) => l.text)).toEqual(["right"]);
});

test("the Car Thing remembers answers, but not errors", async () => {
  for (const status of [429, 503]) {
    lrclib(status, status);
    await expect(findOnlineLyrics(song("Busy"))).rejects.toThrow(String(status));
  }
  const it = lrclib(entry("Busy", "Someone", 200, "[00:01.00]Found"), []);
  for (let i = 0; i < 3; i++) expect((await findOnlineLyrics(song("Busy"))).length).toBe(1);
  expect(it.asked).toBe(1);

  // Songs without lyrics are looked for again after a day
  const none = lrclib(404, []);
  expect(await findOnlineLyrics(song("Missing"))).toEqual([]);
  const asked = none.asked;
  await findOnlineLyrics(song("Missing"));
  expect(none.asked).toBe(asked);
  Date.now = () => realNow() + 25 * 60 * 60 * 1000;
  await findOnlineLyrics(song("Missing"));
  expect(none.asked).toBe(asked * 2);
});

test("the Car Thing app only uses files of Glint that it can build with", () => {
  // It's built without Glint's own packages, and doesn't know what "@/" means
  const src = resolve(import.meta.dir, "../src");
  const seen = new Set<string>();
  const wrong: string[] = [];
  const visit = (file: string) => {
    if (seen.has(file)) return;
    seen.add(file);
    const code = readFileSync(file, "utf8");
    // Leaves out imports of only types, like the build does
    for (const { path } of new Bun.Transpiler({ loader: file.endsWith("x") ? "tsx" : "ts" }).scanImports(code)) {
      if (!path.startsWith(".")) {
        // React is the Car Thing app's own, which its vite.config.ts sees to
        if (file.startsWith(src) && !/^react(\/|$)/.test(path)) wrong.push(`${relative(src, file)}: ${path}`);
        continue;
      }
      const found = [".ts", ".tsx"].map((ending) => resolve(dirname(file), path) + ending).find(existsSync);
      if (found) visit(found);
    }
  };
  for (const start of ["src/App.tsx", "server/index.ts"]) visit(resolve(import.meta.dir, "../deskthing-app", start));
  expect(wrong).toEqual([]);
  expect(readFileSync(resolve(import.meta.dir, "../deskthing-app/vite.config.ts"), "utf8")).toContain('dedupe: ["react"');
  expect([...seen].some((file) => file.endsWith("lrclib.ts"))).toBe(true);
});
