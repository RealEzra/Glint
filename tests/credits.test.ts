import { afterEach, expect, test } from "bun:test";
import { type Ask, askService, type CreditedSong, findCopies, findCredits, readableName, readCredits, type Recording } from "../src/lib/credits/creditsFm";
import { fillGroups, groupFileCredits, groupPeople } from "../src/lib/credits/people";
import { findBpm, pickBpm, readFeatures } from "../src/lib/credits/reccoBeats";

const realFetch = globalThis.fetch;
afterEach(() => void (globalThis.fetch = realFetch));

const song: CreditedSong = { title: "Bohemian Rhapsody", artist: "Queen", album: "A Night at the Opera" };
const sure = (name: string, role: string, attributes?: string[]) => ({ name, role, attributes, verified: true });
const unsure = (name: string, role: string) => ({ name, role, verified: false });
const freddie = [{ name: "FREDDIE MERCURY", role: "ComposerLyricist" }];
const copy = (isrc: string, more: Partial<Recording> = {}): Recording => ({ isrc, artist_names: ["Queen"], songwriters: freddie, performers: [], ...more });
const original = [sure("Brian May", "guitar"), sure("Brian May", "producer"), sure("Freddie Mercury", "lead vocals", ["lead vocals", "vocals", "piano"]), sure("Roger Taylor", "drums (drum set)"), unsure("Mack", "producer"), sure("Mike Stone", "engineer"), unsure("Gary Lyons", "engineer"), unsure("Bob Ludwig", "mastering engineer"), unsure("John Harris", "crew")];
const lines = (found: { groups: { title: string; people: { name: string; roles: string[] }[] }[] } | null) =>
  found?.groups.map((g) => `${g.title}: ${g.people.map((p) => p.name + (p.roles.length ? ` (${p.roles.join(", ")})` : "")).join("; ")}`);

/** Answers searches by their words, and looks copies up. */
function service(songs: Record<string, { title: string; artists: string[]; isrc: string }[]>, copies: Recording[], batch: "ok" | "busy" = "ok") {
  const asked: string[] = [];
  const ask: Ask = async (path, body) => {
    asked.push(path.startsWith("/search") ? new URLSearchParams(path.split("?")[1]).get("q")! : body ? `batch ${(body as { isrcs: string[] }).isrcs.join()}` : path);
    if (path.startsWith("/search")) return { recordings: { items: (songs[asked.at(-1)!] ?? []).map((s) => ({ ...s, artist_names: s.artists })) } };
    if (!body) return copies.find((c) => path.endsWith(c.isrc)) ?? null;
    if (batch === "busy") return askService("credits.fm", "", {});
    return { isrcs: Object.fromEntries((body as { isrcs: string[] }).isrcs.map((isrc) => [isrc, copies.find((c) => c.isrc === isrc) ?? null])) };
  };
  return { ask, asked };
}

test("sorts everyone into groups with what they did", () => {
  expect(lines(readCredits([copy("GBUM71029604", { performers: original })]))).toEqual([
    "Performed by: Queen (Main artist); Brian May (Guitar); Freddie Mercury (Lead vocals, Piano); Roger Taylor (Drums)",
    "Written by: Freddie Mercury",
    "Produced by: Brian May",
    // Mastering is only known from one place, but the engineer isn't
    "Recording and mixing: Mike Stone (Engineer); Bob Ludwig (Mastering engineer)",
  ]);
});

test("goes by the list that most copies share, not by a DVD's longer one", () => {
  const dvd = copy("GBCEE0500364", { performers: [...original, ...["Simon", "Rhys", "Keith", "Greg"].map((n) => sure(n, "producer"))] });
  const all = [dvd, copy("GBCEE9800022", { performers: original }), copy("GBUM71029604", { performers: original })];
  expect(lines(readCredits(all))?.[2]).toBe("Produced by: Brian May");
  // Unless the file is from that DVD
  expect(lines(readCredits(all, "GBCEE0500364"))?.[2]).toContain("Simon");
});

test("believes the writers most copies name", () => {
  const right = [{ name: "ABEL TESFAYE" }, { name: "MARTIN MAX SANDBERG" }];
  const copies = [copy("A", { songwriters: [{ name: "MARIO WINANS" }], performers: original }), copy("B", { songwriters: right }), copy("C", { songwriters: [...right].reverse() })];
  expect(lines(readCredits(copies))).toContain("Written by: Abel Tesfaye; Martin Max Sandberg");
});

test("says nothing when only the artist is known", () => {
  expect(readCredits([])).toBeNull();
  expect(readCredits([copy("A", { songwriters: [], performers: [{ name: "Queen", role: "performer" }] })])).toBeNull();
});

test("makes names in capitals readable", () => {
  expect(["ABEL TESFAYE", "MARSHALL B. MATHERS III", "JEAN-LUC O'CONNOR", "SARAH MCLACHLAN", "SZA", "AYASE AYASE", "Max Martin", "BEYONCÉ KNOWLES"].map(readableName)).toEqual([
    "Abel Tesfaye", "Marshall B. Mathers III", "Jean-Luc O'Connor", "Sarah McLachlan", "SZA", "Ayase", "Max Martin", "Beyoncé Knowles",
  ]);
});

test("asks once for a song and once for all of its copies", async () => {
  const items = [{ title: "Bohemian Rhapsody (Remastered 2011)", artists: ["Queen"], isrc: "GBUM71029604" }, { title: "Bohemian Rhapsody", artists: ["Some Cover Band"], isrc: "XX" }, { title: "Bohemian Rhapsody (Live)", artists: ["Queen"], isrc: "YY" }];
  const { ask, asked } = service({ "Bohemian Rhapsody Queen": items }, [copy("GBUM71029604", { performers: original })]);
  expect((await findCredits(song, ask))?.groups).toHaveLength(4);
  expect(asked).toEqual(["Bohemian Rhapsody Queen", "batch GBUM71029604"]);
});

test("needs no search when the file's own code says it all", async () => {
  const { ask, asked } = service({}, [copy("GBUM71029604", { performers: original })]);
  expect((await findCredits({ ...song, isrc: "gb-um7-10-29604" }, ask))?.groups).toHaveLength(4);
  expect(asked).toEqual(["batch GBUM71029604"]);
});

test("asks one by one when a batch isn't allowed right now", async () => {
  globalThis.fetch = (async () => new Response("{}", { status: 429, headers: { "Retry-After": "30" } })) as unknown as typeof fetch;
  const { ask, asked } = service({ "Bohemian Rhapsody Queen": [{ title: "Bohemian Rhapsody", artists: ["Queen"], isrc: "GBUM71029604" }] }, [copy("GBUM71029604", { performers: original })], "busy");
  expect((await findCredits(song, ask))?.groups).toHaveLength(4);
  expect(asked.at(-1)).toBe("/isrc/GBUM71029604");
});

test("finds songs by several artists, and those that videos name", async () => {
  const found = async (s: Partial<CreditedSong>, query: string, title: string, artists: string[]) => {
    const { ask } = service({ [query]: [{ title, artists, isrc: "A" }] }, []);
    return (await findCopies({ title: "", artist: "", album: "", ...s }, ask))?.isrcs[0];
  };
  expect(await found({ title: "Under Pressure", artist: "Queen & David Bowie", album: "Hot Space" }, "Under Pressure Queen & David Bowie", "Under Pressure", ["Queen", "David Bowie"])).toBe("A");
  expect(await found({ title: "September", artist: "Earth, Wind & Fire", album: "Best Of" }, "September Earth, Wind & Fire", "September", ["Earth, Wind & Fire"])).toBe("A");
  expect(await found({ title: "Queen - Bohemian Rhapsody (Official Video)", artist: "Queen Official" }, "Bohemian Rhapsody Queen", "Bohemian Rhapsody", ["Queen"])).toBe("A");
  expect(await found({ title: "The Boxer", artist: "Simon & Garfunkel", album: "Best" }, "The Boxer Simon & Garfunkel", "The Boxer", ["Someone Else"])).toBeUndefined();
});

test("a live version only shares its writers with the original", async () => {
  const { ask } = service({ "Song Queen": [{ title: "Song", artists: ["Queen"], isrc: "A" }] }, [copy("A", { performers: original })]);
  expect(lines(await findCredits({ title: "Song (Live at Wembley)", artist: "Queen", album: "Live" }, ask))).toEqual(["Performed by: Queen (Main artist)", "Written by: Freddie Mercury"]);
});

test("asks again when a service is busy, and says so when it stays busy", async () => {
  const waits: number[] = [];
  const wait = async (ms: number) => void waits.push(ms);
  let calls = 0;
  globalThis.fetch = (async () => (++calls < 3 ? new Response("", { status: 503 }) : Response.json({ ok: true }))) as unknown as typeof fetch;
  expect(await askService("X", "https://x.example", { wait })).toEqual({ ok: true });
  expect(waits).toEqual([2000, 4000]);
  globalThis.fetch = (async () => new Response("", { status: 429, headers: { "Retry-After": "2" } })) as unknown as typeof fetch;
  await expect(askService("X", "https://x.example", { wait })).rejects.toThrow("Too many lookups");
  globalThis.fetch = (async () => new Response("", { status: 404 })) as unknown as typeof fetch;
  expect(await askService("X", "https://x.example")).toBeNull();
});

test("stops asking when nobody waits for the answer anymore", async () => {
  globalThis.fetch = (async () => Response.json({})) as unknown as typeof fetch;
  await expect(askService("X", "https://x.example", { signal: AbortSignal.abort() })).rejects.toThrow();
});

test("reads music files in the same groups, and only fills in groups that are missing", () => {
  const own = groupFileCredits([{ role: "Composer", names: ["Ada"] }, { role: "Producer", names: ["Bo", "Cy"] }, { role: "Mix engineer", names: ["Di"] }, { role: "Remixer", names: ["Ed"] }, { role: "Guitar", names: ["Flo"] }]);
  expect(lines({ groups: own })).toEqual(["Performed by: Flo (Guitar)", "Written by: Ada (Composer)", "Produced by: Bo; Cy; Ed (Remixer)", "Recording and mixing: Di (Mix engineer)"]);
  const online = groupPeople([{ name: "Max", role: "producer" }]);
  expect(lines({ groups: fillGroups(online, own) })).toEqual(["Performed by: Flo (Guitar)", "Written by: Ada (Composer)", "Produced by: Max", "Recording and mixing: Di (Mix engineer)"]);
});

test("reads BPM and key, and believes the file's code or most copies", () => {
  expect(readFeatures({ tempo: 143.6, key: 0, mode: 0 })).toEqual({ bpm: 144, key: "C minor" });
  expect(readFeatures({ tempo: 0, key: -1, mode: 1 })).toEqual({ bpm: null, key: null });
  const copies = [{ isrc: "A", tempo: 72, key: 1, mode: 1 }, { isrc: "B", tempo: 144, key: 3, mode: 1 }, { isrc: "C", tempo: 144.2, key: 3, mode: 1 }];
  expect(pickBpm(copies)).toEqual({ bpm: 144, key: "Eb major" });
  expect(pickBpm(copies, "A")?.bpm).toBe(72);
  expect(pickBpm([{ isrc: "A", tempo: 0, key: -1 }])).toBeNull();
});

test("looks up BPM with the file's code, and searches only without one", async () => {
  const items = { "Bohemian Rhapsody Queen": [{ title: "Bohemian Rhapsody", artists: ["Queen"], isrc: "GBUM71029604" }], "Song Queen": [{ title: "Song", artists: ["Queen"], isrc: "A" }] };
  const { ask, asked } = service(items, []);
  const features = async (isrcs: string[]) => isrcs.map((isrc) => ({ isrc, tempo: 144, key: 10, mode: 1 }));
  expect(await findBpm({ ...song, isrc: "GBUM71029604" }, ask, features)).toEqual({ bpm: 144, key: "Bb major" });
  expect(asked).toEqual([]);
  expect((await findBpm(song, ask, features))?.bpm).toBe(144);
  // Live versions have their own speed
  expect(await findBpm({ title: "Song (Live at Wembley)", artist: "Queen", album: "Live" }, ask, features)).toBeNull();
});
