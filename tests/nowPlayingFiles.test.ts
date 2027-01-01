/** The files with the current song, with the real player store. The app that writes them is a stand-in. */
import { afterAll, beforeAll, beforeEach, expect, test } from "bun:test";
import { songText } from "../src/lib/stream/songText";
import { forgetModules } from "./freshModules";

const song = { title: "Jóga", artist: "Björk", album: "Homogenic" };

test("fills in the song, and leaves out what it doesn't have", () => {
  expect(songText("{artist} - {title}", song)).toBe("Björk - Jóga");
  expect(songText("Now: {title} by {ARTIST}\n{album}", song)).toBe("Now: Jóga by Björk\nHomogenic");
  const bare = { ...song, artist: "Unknown Artist", album: "" };
  expect(songText("{artist} - {title}", bare)).toBe("Jóga");
  expect(songText("{title} - {artist}", bare)).toBe("Jóga");
  expect(songText("{artist} - {title} ({album})", bare)).toBe("Jóga");
  expect(songText("[{artist}] {title}", bare)).toBe("Jóga");
  expect(songText("{artist} | {title} | {album}", { ...song, title: "" })).toBe("Björk | Homogenic");
  expect(songText("♪ {title} by {artist}\nAlbum: {album}", bare)).toBe("♪ Jóga");
  expect(songText("Hello", bare)).toBe("Hello");
  // What a tag says can't add lines or stand for another word
  expect(songText("{title}\n{artist}", { ...song, title: "One\r\n Two\u0000 {artist}" })).toBe("One Two {artist}\nBjörk");
  expect(songText("{title}", { ...song, title: "$& $1" })).toBe("$& $1");
});

type Files = typeof import("../src/lib/stream/nowPlayingFiles");
let files: Files;
let player: typeof import("../src/store/playerStore")["usePlayerStore"];
let asked: [string, Record<string, unknown>][] = [];
let settings = { on: true, folder: "C:\\Songs", template: "{title}", keepLast: false };
let fail = "";
const before = globalThis.window;

beforeAll(async () => {
  forgetModules();
  const window = {
    location: { search: "", href: "http://localhost/" }, addEventListener() {}, removeEventListener() {}, setTimeout, clearTimeout,
    __TAURI_INTERNALS__: {
      invoke: async (command: string, args: Record<string, unknown>) => {
        asked.push([command, args]);
        if (fail && command === "write_now_playing") throw fail;
        if (command === "set_now_playing_files") return { ...settings, ...args };
        return settings;
      },
    },
  };
  Object.assign(globalThis, { window });
  files = await import("../src/lib/stream/nowPlayingFiles");
  player = (await import("../src/store/playerStore")).usePlayerStore;
});
afterAll(() => {
  Object.assign(globalThis, { window: before });
  forgetModules();
});
beforeEach(() => {
  asked = [];
  fail = "";
  files.useNowPlayingFiles.setState({ settings, problem: "", replaces: [] });
  player.setState({ track: null, isPlaying: false });
});

const wait = (ms: number) => new Promise((done) => setTimeout(done, ms));
const play = (title: string) => player.setState({ track: { id: title, title, artist: "A", album: "", coverUrl: `https://x/${title}`, durationMs: 1000 } as never, isPlaying: true });
const written = () => asked.filter(([c]) => c === "write_now_playing").map(([, a]) => [a.text, a.cover]);

test("writes a song once it stays, and empties the files when the music does", async () => {
  play("One");
  const stop = files.writeNowPlayingFiles(async (t) => `cover of ${t.title}`);
  await wait(200);
  play("Two");
  await wait(350);
  play("Three");
  expect(written()).toEqual([]);
  await wait(600);
  expect(written()).toEqual([["Three", "cover of Three"]]);
  // Time passing isn't news, and players stop for a moment between songs
  player.setState({ progressMs: 5000 });
  player.setState({ isPlaying: false });
  await wait(700);
  player.setState({ isPlaying: true });
  await wait(700);
  expect(written()).toHaveLength(1);
  player.setState({ isPlaying: false });
  await wait(2100);
  expect(written().slice(1)).toEqual([[null, null]]);
  stop();
  play("Four");
  await wait(600);
  expect(written()).toHaveLength(2);
}, 10_000);

test("never writes an old song over a newer one, and says what went wrong", async () => {
  fail = "The folder is gone.";
  let finish: (cover: string) => void = () => {};
  play("Slow");
  const stop = files.writeNowPlayingFiles((t) => (t.title === "Slow" ? new Promise((done) => (finish = done)) : Promise.resolve(null)));
  await wait(550);
  play("Fast");
  finish("late");
  await wait(600);
  expect(written()).toEqual([["Fast", null]]);
  expect(files.useNowPlayingFiles.getState().problem).toBe("The folder is gone.");
  fail = "";
  play("Next");
  await wait(600);
  expect(files.useNowPlayingFiles.getState().problem).toBe("");
  stop();
}, 10_000);

test("does nothing while it's off", async () => {
  files.useNowPlayingFiles.setState({ settings: { ...settings, on: false } });
  play("One");
  const stop = files.writeNowPlayingFiles(async () => null);
  await wait(600);
  expect(written()).toEqual([]);
  await files.useNowPlayingFiles.getState().change({ on: true });
  await wait(600);
  expect(written()).toEqual([["One", null]]);
  stop();
});
