import { describe, expect, test } from "bun:test";
import { frameRate, slowCalls } from "../src/dev/performance";
import { cleanPersonal, namesToHide, withoutPersonal } from "../src/dev/personal";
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
