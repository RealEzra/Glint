import { describe, expect, test } from "bun:test";
import { buildFolders, isFilePath, type LibraryFolder } from "../src/lib/local/folders";
import type { LocalTrack } from "../src/lib/local/types";

const song = (path: string): LocalTrack => ({ path, title: path.split(/[\\/]/).pop()!, artist: "", album: "", durationMs: 1000 });
const draw = (folders: LibraryFolder[]): string => folders.map((f) => `${f.name}(${[draw(f.folders), ...f.songs.map((t) => t.title)].filter(Boolean).join(" ")})`).join(" ");
const names = (f?: LibraryFolder) => f?.tracks.map((t) => t.title).join(" ");

describe("folders", () => {
  test("follow the disk below the library folder, in the order of the file names", () => {
    const { top, byKey } = buildFolders(
      ["10 c.mp3", "2 b.mp3", "Live\\1 x.mp3", "live\\CD 10\\1.mp3", "Live\\CD 2\\1.mp3"].map((p) => song(`D:\\Music\\${p}`)).concat(song("D:\\Music\\Élan\\e.mp3")),
      ["D:\\Music\\"]
    );
    expect(draw(top)).toBe("Music(Élan(e.mp3) Live(CD 2(1.mp3) CD 10(1.mp3) 1 x.mp3) 2 b.mp3 10 c.mp3)");
    // What plays is what's shown
    expect(names(top[0])).toBe("e.mp3 1.mp3 1.mp3 1 x.mp3 2 b.mp3 10 c.mp3");
    const cd = byKey.get("d:\\music\\live\\cd 2")!;
    expect(cd.parents.map((p) => p.name)).toEqual(["Music", "Live"]);
  });

  test("don't list a song twice when one library folder is inside another", () => {
    const { top } = buildFolders([song("/m/rock/a.mp3"), song("/m/b.mp3"), song("/m2/c.mp3")], ["/m/rock", "/m", "/m2/", "/empty"]);
    expect(draw(top)).toBe("m(rock(a.mp3) b.mp3) m2(c.mp3)");
  });

  test("keep songs that were added without a library folder", () => {
    const { top } = buildFolders([song("/home/a/x/1.mp3"), song("/home/a/2.mp3"), song("/home/b/3.mp3"), song("/m/4.mp3")], ["/m"]);
    expect(draw(top)).toBe("a(x(1.mp3) 2.mp3) b(3.mp3) m(4.mp3)");
  });

  test("work at the top of a disk and on a network", () => {
    expect(draw(buildFolders([song("E:\\a\\1.mp3"), song("E:\\2.mp3")], ["E:\\"]).top)).toBe("E:(a(1.mp3) 2.mp3)");
    expect(draw(buildFolders([song("/a/1.mp3"), song("/2.mp3")], ["/"]).top)).toBe("/(a(1.mp3) 2.mp3)");
    expect(draw(buildFolders([song("\\\\nas\\music\\a\\1.mp3")], ["\\\\nas\\music"]).top)).toBe("music(a(1.mp3))");
  });

  test("tell upper and lower case apart only where the disk does", () => {
    expect(draw(buildFolders([song("/m/A/1.mp3"), song("/m/a/2.mp3")], ["/m"]).top)).toBe("m(A(1.mp3) a(2.mp3))");
    expect(draw(buildFolders([song("/m/a\\b/1.mp3")], ["/m"]).top)).toBe("m(a\\b(1.mp3))");
  });

  test("leave out songs without a real path", () => {
    expect(["demo/x/1.flac", "content://media/1", "server:abc"].some(isFilePath)).toBe(false);
    expect(buildFolders([song("demo/x/1.flac")], []).top).toEqual([]);
  });

  test("are quick for a large library", () => {
    const tracks = Array.from({ length: 60_000 }, (_, i) => song(`D:\\Music\\Artist ${i % 3000}\\Album ${i % 9}\\${i}.mp3`));
    const start = performance.now();
    const { top } = buildFolders(tracks, ["D:\\Music"]);
    expect(top[0].tracks.length).toBe(60_000);
    expect(performance.now() - start).toBeLessThan(3000);
  });
});
