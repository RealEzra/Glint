import { describe, expect, test } from "bun:test";
import { readSnapshot, updateSnapshot } from "../src/lib/local/savedQueue";

const song = (title: string) => ({ path: `/m/${title}.mp3`, title, artist: "A", album: "", durationMs: 1000 });
const saved = { songs: ["a", "b", "c"].map(song), history: [0], current: 1, upcoming: [2, 0], shuffle: true, repeat: "context" as const };

describe("the queue from last time", () => {
  test("reads what was saved and refuses damage", () => {
    expect(readSnapshot(JSON.parse(JSON.stringify(saved)))).toEqual(saved);
    expect(readSnapshot({ ...saved, upcoming: [2, 9, "x", -1], repeat: "?" })).toEqual({ ...saved, upcoming: [2], repeat: "off" });
    for (const bad of [null, {}, { ...saved, current: 3 }, { ...saved, songs: [{ path: 1 }] }]) expect(readSnapshot(bad)).toBeNull();
  });

  test("leaves out songs that are gone", () => {
    const without = (...gone: string[]) => updateSnapshot(saved, (t) => (gone.includes(t.title) ? null : t));
    const titles = (s: ReturnType<typeof without>) => s && [s.current, ...s.upcoming].map((i) => s.songs[i].title).join("");
    expect(titles(without())).toBe("bca");
    expect(titles(without("c"))).toBe("ba");
    expect(titles(without("b"))).toBe("ca");
    expect(without("a", "b", "c")).toBeNull();
  });
});
