import { expect, test } from "bun:test";
import { deflateRawSync } from "node:zlib";
import { jamAppLink, readAppLink, tapeAppLink } from "../src/lib/appLink";
import { type Mixtape, newTape } from "../src/lib/tape/mixtape";
import { dataInTapeLink, MAX_LINK, readTapeData, tapeLink } from "../src/lib/tape/tapeLink";

const song = (i: number, more = {}) => ({ path: `C:\\Users\\someone\\Music\\${i}.flac`, title: `夜の海 ${i}`, artist: "Müller & Söhne", album: i % 2 ? "" : "Blau", durationMs: 200_000 + i, ...more });
const tape: Mixtape = { ...newTape(5, "mine"), label: "Für dich “♥”", note: "Play it loud", color: "#3fa34d", minutes: 60, sides: [[song(1), song(2, { fromMs: 4000, toMs: 90_000 })], [song(3, { toMs: 50_000 })]], heard: 9 };
const packed = (value: unknown, text = JSON.stringify(value)) => `1${deflateRawSync(text).toString("base64url")}`;
const read = (data: string) => readTapeData(data, 7, "new");

test("a tape comes out of its link as it went in, without paths", async () => {
  const link = (await tapeLink(tape))!;
  expect(link).toMatch(/^https:\/\/glintmedia\.app\/tape#1[\w-]+$/);
  const { heard: _, ...rest } = tape;
  expect(await read(dataInTapeLink(link)!)).toEqual({ ...rest, id: "new", createdAt: 7, sides: [tape.sides[0].map((s) => ({ ...s, path: "" })), tape.sides[1].map((s) => ({ ...s, path: "" }))] });
  expect(Buffer.from(link.split("#1")[1], "base64url").toString("latin1")).not.toContain("someone");
});

test("a full tape fits, and one that's far too long has no link", async () => {
  const many = (n: number) => Array.from({ length: n }, (_, i) => song(i, { title: `Song number ${i} ${(i * 7919).toString(36)}` }));
  expect((await tapeLink({ ...tape, sides: [many(15), many(15)] }))!.length).toBeLessThan(1500);
  const noise = () => Array.from({ length: 60 }, (_, i) => song(i, { title: Array.from({ length: 200 }, () => Math.random().toString(36)[3]).join("") }));
  expect(await tapeLink({ ...tape, sides: [noise(), noise()] })).toBeNull();
});

test("broken and harmful links say what's wrong", async () => {
  const good = (await tapeLink(tape))!.split("#")[1];
  for (const bad of [good.slice(0, -9), "1abc", packed(null, "{"), packed({ a: 1 }), packed(7), packed(null, `"${"a".repeat(50_000_000)}"`)]) await expect(read(bad)).rejects.toThrow("isn't complete");
  await expect(read(`2${good.slice(1)}`)).rejects.toThrow("newer version");
  await expect(read(packed(["x", "", 0, 90, [], [[""], "a", null]]))).rejects.toThrow("no songs");
  // What makes no sense is left out
  expect(await read(packed([{ x: 1 }, 3, 99, 7, [["A"], ["B", 5, null, -1, "x", 1e99]], "no"]))).toMatchObject({ label: "", note: "", minutes: 90, sides: [[{ title: "A", path: "", durationMs: 0 }, { title: "B", artist: "", durationMs: 0 }], []] });
  for (const link of ["", "#", "#x1", "#1a b", `#1${"a".repeat(MAX_LINK)}`, "1abc"]) expect(dataInTapeLink(link)).toBeNull();
});

test("only two kinds of links open anything in Glint", async () => {
  expect(readAppLink(jamAppLink("ABCD2345"))).toEqual({ to: "jam", code: "ABCD2345", account: null });
  expect(readAppLink("glint://jam/abcd-2345/?x=1#y")).toEqual({ to: "jam", code: "ABCD2345", account: null });
  expect(readAppLink(tapeAppLink("1abc-_"))).toEqual({ to: "tape", data: "1abc-_" });
  expect(readAppLink("glint://tape/#1abc")).toEqual({ to: "tape", data: "1abc" });
  for (const other of [null, 7, "", "glint://", "glint://jam/", "glint://jam/ABCD-234", "glint://jam/../settings", "glint://settings", "glint://tape", "glint://tape#", "glint://tape?x#1abc", "https://glintmedia.app/jam/ABCD-2345", "x glint://jam/ABCD-2345"]) expect(readAppLink(other)).toBeNull();
});
