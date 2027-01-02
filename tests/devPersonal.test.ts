import { describe, expect, test } from "bun:test";
import { frameRate, slowCalls } from "../src/dev/performance";
import { namesIn } from "../src/dev/findNames";
import { cleanEntry, cleanPersonal, namesToHide, withoutPersonal } from "../src/dev/personal";
import type { Entry } from "../src/lib/dev/record";

describe("a snapshot without personal details", () => {
  const names = namesToHide(["Golden Hour", "Golden Hour Horizon", "Up", null, "Solstice Club"]);

  test("hides songs wherever they are, the longest name first", () => {
    expect(names[0]).toBe("Golden Hour Horizon");
    expect(names).not.toContain("Up");
    expect(cleanPersonal("Playing Golden Hour Horizon by Solstice Club", names)).toBe("Playing (hidden) by (hidden)");
  });

  test("hides files, folders and addresses, and keeps what the bug is about", () => {
    expect(cleanPersonal("can't open /Users/jo/Music/Some Album/My song.mp3: gone", [])).not.toMatch(/jo|Album|song/);
    expect(cleanPersonal(String.raw`C:\Users\Jo Smith\Music\x.flac`, [])).not.toMatch(/Jo|Smith/);
    expect(cleanPersonal("at /home/jo/.config/glint", [])).toBe("at /home/(hidden)/.config/glint");
    expect(cleanPersonal("http://192.168.1.30:8123 and nas.local, me@example.org", [])).toBe("http://(address):8123 and (address), (hidden)");
    expect(cleanPersonal("GET https://lrclib.net/api/get?track_name=Secret&artist_name=Me", [])).toBe("GET https://lrclib.net/api/get?track_name=(hidden)&artist_name=(hidden)");
    expect(cleanPersonal("TypeError: undefined is not a function at http://127.0.0.1:4190/assets/index.js:10:2", [])).toBe("TypeError: undefined is not a function at http://127.0.0.1:4190/assets/index.js:10:2");
  });

  test("goes by the name of a value too, and says how many there were", () => {
    const clean = withoutPersonal({ info: { system: { browser: "Chrome", "time zone": "Europe/Berlin" }, glint: { version: "0.8.0", "data folder": "/x/y" } }, state: { Player: { track: { title: "Up", artist: "", durationMs: 5 }, isPlaying: true }, Library: { folders: ["/a", "/b"] } } }, names);
    expect(clean).toEqual({ info: { system: { browser: "Chrome", "time zone": "(hidden)" }, glint: { version: "0.8.0", "data folder": "(hidden)" } }, state: { Player: { track: { title: "(hidden)", artist: "", durationMs: 5 }, isPlaying: true }, Library: { folders: "(2 hidden)" } } });
  });

  test("keeps the log readable, and takes names out of it", () => {
    const line = { at: "x", level: "info", area: "native", text: 'set_discord_status {"title":"Up","on":true} Solstice Club', details: {
      jamUrl: "https://glintmedia.app/jam/ABCD-2345", artist_name: "IU", track_name: "Up", "release-name": "Up", isrcs: ["GBUM71029604"], spotify_id: "https://open.spotify.com/track/4uLU6hMCjMI", volume: 40,
    } };
    expect(cleanEntry(line, names)).toEqual({ at: "x", level: "info", area: "native", text: 'set_discord_status {"title":"(hidden)","on":true} (hidden)', details: {
      jamUrl: "(hidden)", artist_name: "(hidden)", track_name: "(hidden)", "release-name": "(hidden)", isrcs: "(1 hidden)", spotify_id: "https://open.spotify.com/(hidden)", volume: 40,
    } });
    expect(cleanEntry({ text: "Error: undefined is not a function" }, names)).toEqual({ text: "Error: undefined is not a function" });
  });

  test("hides the way into a Jam, what was played, and somebody's own server", () => {
    expect(cleanPersonal("joined https://glintmedia.app/jam/ABCD-2345 with spotify:track:4uLU6hMCjMI", [])).toBe("joined https://glintmedia.app/jam/(hidden) with spotify:track:(hidden)");
    expect(cleanPersonal("GET https://music.family.example:4533/rest/ping", [])).toBe("GET https://(address):4533/rest/ping");
    expect(cleanPersonal("GET https://api.listenbrainz.org/1/submit-listens http://ipc.localhost/x ws://[fe80::1]:80/a", [])).toBe("GET https://api.listenbrainz.org/1/submit-listens http://ipc.localhost/x ws://(address):80/a");
  });

  test("finds the few names that are in a long log quickly", () => {
    const many = Array.from({ length: 50_000 }, (_, i) => `Song number ${i} of the ${i % 7 ? "night" : "day"}`);
    const log = `${Array.from({ length: 30_000 }, (_, i) => `line ${i} says that something was played for a while`).join("\n")} Song number 41 of the night, ${JSON.stringify('The "Best" of')} 夜に駆ける`;
    const start = performance.now();
    expect(namesIn(log, [...many, 'The "Best" of', "夜に駆ける", "Not there"])).toEqual(["Song number 41 of the night", 'The "Best" of', "夜に駆ける"]);
    expect(performance.now() - start).toBeLessThan(2000);
  });
});

describe("performance", () => {
  test("counts frames and the ones that came late", () => {
    const times = Array.from({ length: 61 }, (_, i) => (i * 1000) / 60 + (i > 30 ? 200 : 0));
    expect(frameRate(times)).toEqual({ perSecond: 50, longestMs: 217, late: 1 });
    expect(frameRate([0, 16])).toBeNull();
  });

  test("puts the calls that took the most time together first", () => {
    const entry = (text: string, ms: number | undefined, part: Partial<Entry> = {}): Entry => ({ id: 1, at: 0, level: "debug", area: "native", text, ms, times: 1, ...part });
    const calls = slowCalls([entry("slow", 300), entry("often", 10, { times: 50 }), entry("GET /x?a=1", 5, { area: "network" }), entry("GET /x?a=2", 15, { area: "network", level: "error" }), entry("runs", undefined), entry("page", 9000, { area: "page" })]);
    expect(calls.map((c) => c.name)).toEqual(["often", "slow", "GET /x"]);
    expect(calls[2]).toEqual({ name: "GET /x", area: "network", times: 2, averageMs: 10, longestMs: 15, failed: 1 });
  });
});
