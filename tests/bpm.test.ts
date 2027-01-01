import { afterEach, expect, test } from "bun:test";
import { findBpm, pickBpm } from "../src/lib/credits/getSongBpm";
import { answerBpm, type BpmEnv, readResults } from "../worker/bpm";

const metallica = {
  id: "o2r0L", title: "Master of Puppets", uri: "https://getsongbpm.com/song/master-of-puppets/o2r0L", tempo: "220", key_of: "Em",
  artist: { name: "Metallica" }, album: { title: "Master of Puppets" },
};
const result = { title: "Master of Puppets", artist: "Metallica", album: "Master of Puppets", bpm: 220, key: "Em", url: metallica.uri };

const realFetch = globalThis.fetch;
afterEach(() => void (globalThis.fetch = realFetch));
function answer(reply: (url: string, init?: RequestInit) => Response | Promise<Response>) {
  const calls: { url: string; init?: RequestInit }[] = [];
  globalThis.fetch = (async (url: string, init?: RequestInit) => {
    calls.push({ url: String(url), init });
    return reply(String(url), init);
  }) as unknown as typeof fetch;
  return calls;
}

function worker(env: BpmEnv = { GETSONGBPM_KEY: "the-key" }) {
  const saved = new Map<string, Response>();
  const cache = {
    match: async (r: Request) => saved.get(r.url)?.clone(),
    put: async (r: Request, res: Response) => void saved.set(r.url, res),
  } as unknown as Cache;
  const ask = (query: string, init?: RequestInit) => answerBpm(new Request(`https://glintmedia.app/api/bpm${query}`, init), env, cache, () => {});
  return { ask, saved };
}

test("reads GetSongBPM's answers and skips what it can't use", () => {
  expect(readResults({ search: [metallica, { ...metallica, tempo: "", key_of: "" }, { ...metallica, uri: "https://evil.example" }, null] })).toEqual([result]);
  expect(readResults({ search: [{ ...metallica, tempo: null, album: undefined }] })[0]).toMatchObject({ bpm: null, key: "Em", album: "" });
  expect(readResults({ search: { error: "no result" } })).toEqual([]);
  expect(readResults(null)).toEqual([]);
});

test("asks once, remembers the answer and never shows the key", async () => {
  const calls = answer(() => Response.json({ search: [metallica] }));
  const w = worker();
  const first = await w.ask("?title=Master%20of%20Puppets&artist=Metallica", { headers: { Origin: "http://tauri.localhost" } });
  expect(first.headers.get("Access-Control-Allow-Origin")).toBe("http://tauri.localhost");
  expect(await first.json()).toEqual({ results: [result] });
  expect(await (await w.ask("?title=master of  puppets&artist=METALLICA")).json()).toEqual({ results: [result] });
  expect(calls).toHaveLength(1);
  expect(calls[0].url).toEndWith("lookup=song:master%20of%20puppets%20artist:metallica");
  expect(calls[0].url).not.toContain("the-key");
  expect(new Headers(calls[0].init!.headers).get("X-API-KEY")).toBe("the-key");
});

test("turns away other websites, bad requests and people who ask too much", async () => {
  const calls = answer(() => Response.json({ search: [] }));
  const w = worker({ GETSONGBPM_KEY: "k", BPM_LIMIT: { limit: async () => ({ success: false }) } });
  expect((await w.ask("?title=a&artist=b", { headers: { Origin: "https://other.example" } })).status).toBe(403);
  expect((await w.ask("?title=a")).status).toBe(400);
  expect((await w.ask(`?title=${"a".repeat(201)}&artist=b`)).status).toBe(400);
  expect((await w.ask("?title=a&artist=b", { method: "POST" })).status).toBe(405);
  expect((await w.ask("?title=a&artist=b")).status).toBe(429);
  expect((await worker({}).ask("?title=a&artist=b")).status).toBe(503);
  expect(calls).toHaveLength(0);
});

test("problems aren't remembered, but missing songs are", async () => {
  const w = worker();
  answer(() => new Response("key the-key is wrong", { status: 401 }));
  const failed = await w.ask("?title=a&artist=b");
  expect(failed.status).toBe(502);
  expect(await failed.text()).not.toContain("the-key");
  answer(() => Promise.reject(new Error("offline")));
  expect((await w.ask("?title=a&artist=b")).status).toBe(502);
  expect(w.saved.size).toBe(0);
  answer(() => new Response("{}", { status: 404 }));
  expect(await (await w.ask("?title=a&artist=b")).json()).toEqual({ results: [] });
  expect(w.saved.size).toBe(1);
});

test("only takes the same song by the same artist", () => {
  const live = { ...result, title: "Master of Puppets (Live)", bpm: 210 };
  const cover = { ...result, artist: "Trivium", bpm: 200 };
  const single = { ...result, album: "Hits", bpm: 219 };
  const song = { title: "Master of Puppets - Remastered", artist: "Metallica", album: "Master of Puppets" };
  expect(pickBpm([live, cover, single, result], song)).toBe(result);
  expect(pickBpm([single, result], { ...song, album: "" })).toBe(single);
  expect(pickBpm([live, cover], song)).toBeNull();
  expect(pickBpm([{ ...result, artist: "Earth, Wind & Fire" }], { ...song, artist: "Earth, Wind & Fire" })).not.toBeNull();
});

test("searches without accents and curly quotes, and still matches the real name", async () => {
  const halo = { ...result, title: "Don't Say Déjà Vu", artist: "Beyoncé" };
  const calls = answer(() => Response.json({ results: [halo] }));
  expect(await findBpm({ title: "Don’t Say Déjà Vu", artist: "Beyoncé", album: "" })).toEqual(halo);
  const asked = new URL(calls[0].url).searchParams;
  expect([asked.get("title"), asked.get("artist")]).toEqual(["Don't Say Deja Vu", "Beyonce"]);
  answer(() => Response.json({ results: [] }));
  // These marks change the letter, so they stay
  expect(await findBpm({ title: "が", artist: "が", album: "" })).toBeNull();
});

test("tries the first artist when the whole name finds nothing", async () => {
  const calls = answer((url) => Response.json({ results: new URL(url).searchParams.get("artist") === "Metallica" ? [result] : [] }));
  const song = { title: "Master of Puppets", artist: "Metallica, Someone", album: "" };
  expect(await findBpm(song)).toEqual(result);
  expect(calls).toHaveLength(2);
  expect(await findBpm({ ...song, artist: "Unknown Artist" })).toBeNull();
  expect(calls).toHaveLength(2);
  answer(() => new Response("", { status: 429 }));
  expect(findBpm(song)).rejects.toThrow("Wait a minute");
});

test("reads the names of videos, and asks for the first artist of several", async () => {
  const known = [["Blinding Lights", "The Weeknd"], ["505", "Arctic Monkeys"], ["Under Pressure", "Queen"], ["Little Lion Man", "Mumford"], ["Sunflower", "Post Malone"]];
  const calls = answer((url) => {
    const [title, artist] = ["title", "artist"].map((name) => new URL(url).searchParams.get(name)!.toLowerCase());
    const hit = known.find((k) => k[0].toLowerCase() === title && k[1].toLowerCase() === artist);
    return Response.json({ results: hit ? [{ ...result, title: hit[0], artist: hit[1] === "Mumford" ? "Mumford & Sons" : hit[1] }] : [] });
  });
  const find = async (title: string, artist: string, album = "") => (await findBpm({ title, artist, album }))?.title ?? null;
  expect(await find("The Weeknd - Blinding Lights (Official Video)", "TheWeekndVEVO")).toBe("Blinding Lights");
  expect(await find("Arctic Monkeys - 505", "Unknown Artist")).toBe("505");
  expect(await find("Under Pressure - Remastered 2011", "Queen & David Bowie", "Hot Space")).toBe("Under Pressure");
  expect(await find("Little Lion Man", "Mumford & Sons", "Sigh No More")).toBe("Little Lion Man");
  expect(await find("Sunflower - Spider-Man: Into the Spider-Verse", "Post Malone, Swae Lee", "Hollywood's Bleeding")).toBe("Sunflower");
  // Another version may have another speed
  expect(await find("Blinding Lights (Someone Remix)", "The Weeknd", "Remixes")).toBeNull();
  expect(await find("Blinding Lights - Live", "The Weeknd", "Tour")).toBeNull();
  expect(await find("The Weeknd - Blinding Lights (slowed + reverb)", "Someone")).toBeNull();
  calls.length = 0;
  expect(await find("Nobody & Someone - Nothing (Video)", "An uploader & Friends")).toBeNull();
  expect(calls.length).toBeLessThanOrEqual(4);
});
