import { afterEach, describe, expect, test } from "bun:test";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { entryText, filterEntries } from "../src/dev/logFilter";
import { type Entry, Recorder } from "../src/lib/dev/record";
import { isSecretName, redact, redactAnswer, hideInText } from "../src/lib/dev/redact";
import { callRule, clearRules, setRule } from "../src/lib/dev/rules";
import { beginSimulation, endAllSimulations, endSimulation, fakesMusic, mayReach, simulations } from "../src/lib/dev/simulating";

const src = fileURLToPath(new URL("../src", import.meta.url));
const files = (folder: string): string[] => readdirSync(folder).flatMap((name) => (statSync(join(folder, name)).isDirectory() ? files(join(folder, name)) : /\.tsx?$/.test(name) ? [join(folder, name)] : []));
const code = files(src).map((path) => ({ path: path.slice(src.length + 1).replaceAll("\\", "/"), text: readFileSync(path, "utf8") }));

describe("a release", () => {
  test("only loads the dev tools when they're on", () => {
    for (const { path, text } of code) {
      if (path.startsWith("dev/")) continue;
      const fixed = [...text.matchAll(/^(?:import|export)\s[^;]*?from\s+"(@\/dev\/[^"]+)"/gm)].map((m) => m[1]);
      expect({ path, fixed }).toEqual({ path, fixed: [] });
      // Loaded later, and only from the places that ask first
      if (/import\("@\/dev\//.test(text)) expect(["App.tsx", "components/dev/DevHost.tsx"]).toContain(path);
    }
    const host = code.find((c) => c.path === "components/dev/DevHost.tsx")!.text;
    expect(host).toMatch(/return devEnabled\(\) \?/);
  });

  test("talks to the app in one place, so the logs have everything", () => {
    const direct = code.filter((c) => /from "@tauri-apps\/api\/(core|event)"/.test(c.text)).map((c) => c.path);
    expect(direct.sort()).toEqual(["dev/channel.ts", "lib/ipc.ts"]);
  });
});

describe("secrets", () => {
  test("are hidden by their name", () => {
    for (const name of ["password", "userPassword", "token", "access_token", "apiKey", "streamKey", "Authorization", "salt", "pin", "hue-application-key", "clientkey", "applicationKey", "pairingCode"]) expect(isSecretName(name)).toBe(true);
    for (const name of ["key", "author", "title", "keyName", "pinned", "passes", "tokenless"]) expect(isSecretName(name)).toBe(false);
    expect(redact({ typed: { address: "http://nas", password: "hunter2", user: "jo" } })).toEqual({ typed: { address: "http://nas", password: "•••", user: "jo" } });
    // An empty one says something about the bug
    expect(redact({ token: null, password: "" })).toEqual({ token: null, password: "" });
  });

  test("are hidden in text", () => {
    const secrets = [
      "Authorization: Token 1234-abcd-5678", "Bearer abcdefghijk", "http://jo:hunter2@nas.local/rest", "http://192.168.1.4:4190/#pair=QWERTY12",
      "https://nas/rest/stream?u=jo&t=26719a1196d2a940705a59634eb18eab&s=c19b2d&id=4", '{"password":"hunter2"}',
    ];
    for (const text of secrets) expect(hideInText(text)).not.toMatch(/1234-abcd|abcdefghijk|hunter2|QWERTY12|26719a|c19b2d/);
    expect(hideInText(secrets[4])).toContain("id=4");
    const more = ["https://x/?access_token=SECRET1", "https://x/?auth=SECRET1", "https://x/#access_token=SECRET1", '{"userToken":"SECRET1"}', "accessToken: SECRET1", "http://192.168.1.9/api/SECRET1abcdefghijklmnop/lights", "http://192.168.1.9:16021/api/v1/SECRET1abcdefghijklmnop/state"];
    for (const text of more) expect(hideInText(text)).not.toContain("SECRET1");
    for (const text of ["http://127.0.0.1:4190/api/set-song-requests", "the author: someone", "/api/state"]) expect(hideInText(text)).toBe(text);
  });

  test("addresses and headers stay useful", () => {
    expect(redact(new URL("https://lrclib.net/api/get?token=abc&id=4"))).toBe("https://lrclib.net/api/get?token=•••&id=4");
    expect(redact(new Headers({ "Content-Type": "text/plain", Authorization: "x y" }))).toEqual({ "content-type": "text/plain", authorization: "•••" });
  });

  test("Soloist's key is hidden however it's written", () => {
    for (const text of ["soloist --api-key spak_madeup123 --ws x", "--api-key=madeup123 --ws x", '--api-key "madeup123" --ws x', "error: spak_madeup123 isn't valid"]) {
      expect(hideInText(text)).not.toContain("madeup");
      if (text.includes("--ws")) expect(hideInText(text)).toContain("--ws x");
    }
  });

  test("are hidden in answers that are one themselves", () => {
    expect(redactAnswer("create_pairing_link", "http://x/#pair=a")).toBe("•••");
    expect(redactAnswer("reset_stream_key", { on: true, key: "abc" })).toEqual({ on: true, key: "•••" });
    expect(redactAnswer("get_lights", { key: "abc" })).toEqual({ key: "abc" });
  });

  test("and huge things stay small", () => {
    expect(JSON.stringify(redact({ cover: `data:image/png;base64,${"A".repeat(1e6)}`, lines: Array.from({ length: 5000 }, (_, i) => i), text: "x".repeat(5000) })).length).toBeLessThan(1500);
    const loop: Record<string, unknown> = {};
    loop.self = loop;
    expect(redact(loop)).toEqual({ self: "(itself)" });
    // The same thing twice isn't a loop
    const song = { title: "A" };
    expect(redact([song, song])).toEqual([song, song]);
  });
});

describe("the recorder", () => {
  test("counts what comes too often", () => {
    let now = 1000;
    const recorder = new Recorder(() => now);
    for (let i = 0; i < 60; i++) recorder.add({ level: "debug", area: "event", text: "frame" });
    expect(recorder.entries.map((e) => e.times)).toEqual([1, 1, 1, 1, 56]);
    now = 2000;
    recorder.add({ level: "debug", area: "event", text: "frame" });
    expect(recorder.entries).toHaveLength(6);
  });

  test("keeps the newest", () => {
    let now = 0;
    const recorder = new Recorder(() => (now += 1000));
    for (let i = 0; i < 12_000; i++) recorder.add({ level: "info", area: "page", text: `${i}` });
    expect(recorder.entries.length).toBeLessThanOrEqual(5500);
    expect(recorder.entries.at(-1)?.text).toBe("11999");
  });

  test("knows what took long, what failed and what never ended", () => {
    const recorder = new Recorder();
    const first = recorder.begin({ area: "native", text: "a", details: { sent: 1 } });
    recorder.begin({ area: "native", text: "b" });
    first({ failed: true, details: { problem: "no" } });
    expect(recorder.entries[0]).toMatchObject({ level: "error", running: false, details: { sent: 1, problem: "no" } });
    expect(recorder.entries[0].ms).toBeGreaterThanOrEqual(0);
    expect(recorder.entries[1].running).toBe(true);
  });

  test("shows a failure even when it was only counted", () => {
    const recorder = new Recorder(() => 1000);
    const ends = Array.from({ length: 10 }, () => recorder.begin({ area: "native", text: "a" }));
    ends[9]({ failed: true });
    expect(recorder.entries.at(-1)).toMatchObject({ level: "error", text: "a" });
  });
});

describe("the log's filter", () => {
  const entry = (part: Partial<Entry>): Entry => ({ id: 1, at: 0, level: "info", area: "page", text: "", times: 1, ...part });
  const all = [entry({ text: "Hello" }), entry({ level: "error", area: "native", text: "save_queue", details: { problem: "disk full" } }), entry({ level: "warn", area: "network", text: "GET lrclib" })];

  test("looks at level, area and every word", () => {
    expect(filterEntries(all, { level: "debug", hidden: [], text: "" })).toBe(all);
    expect(filterEntries(all, { level: "warn", hidden: [], text: "" })).toHaveLength(2);
    expect(filterEntries(all, { level: "debug", hidden: ["native"], text: "" })).toHaveLength(2);
    expect(filterEntries(all, { level: "debug", hidden: [], text: "FULL save" })).toEqual([all[1]]);
  });

  test("is written as plain text", () => {
    expect(entryText(entry({ ...all[1], ms: 1234, from: "mini" }))).toMatch(/ERROR \[mini native\] save_queue \(1\.23 s\)\n {4}\{"problem":"disk full"\}$/);
  });
});

describe("simulations", () => {
  afterEach(endAllSimulations);

  test("keep made-up songs in Glint", () => {
    expect([mayReach("scrobbles"), mayReach("discord"), mayReach("lights")]).toEqual([true, true, true]);
    let during: boolean | undefined;
    beginSimulation({ id: "song", name: "A song", music: true, stop: () => (during = mayReach("discord")) });
    expect([fakesMusic(), mayReach("scrobbles"), mayReach("discord"), mayReach("lights")]).toEqual([true, false, false, false]);
    endSimulation("song");
    // Still made up while it's put back
    expect(during).toBe(false);
    expect(fakesMusic()).toBe(false);
  });

  test("leave real songs alone when only the date is made up", () => {
    beginSimulation({ id: "date", name: "Halloween", stop: () => {} });
    expect(mayReach("scrobbles")).toBe(true);
  });

  test("all end, even when one of them can't", () => {
    const ended: string[] = [];
    const usual = console.error;
    console.error = () => {};
    beginSimulation({ id: "a", name: "a", stop: () => ended.push("a") });
    beginSimulation({ id: "b", name: "b", stop: () => { throw new Error("no"); } });
    endAllSimulations();
    console.error = usual;
    expect(ended).toEqual(["a"]);
    expect(simulations()).toEqual([]);
  });
});

describe("rules for the app's answers", () => {
  afterEach(clearRules);
  const real = async () => "real";

  test("change only what they're for", async () => {
    setRule("server", /^ask_music_server$/, { fail: "down" });
    setRule("lyrics", /lyrics/, { answer: () => null });
    expect(await callRule("load_queue", real)).toBe("real");
    expect(await callRule("get_local_lyrics", real)).toBeNull();
    expect(callRule("ask_music_server", real)).rejects.toBe("down");
    setRule("server", null);
    expect(await callRule("ask_music_server", real)).toBe("real");
  });
});
