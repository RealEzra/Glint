/** Plain Tauri commands run on the thread that draws the window, so one that waits for the disk makes Glint stand still. */
import { expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";

const source = (file: string) => readFileSync(join(import.meta.dir, "../src-tauri/src", file), "utf8").replaceAll("\r\n", "\n");
const commands = (file: string) => [...source(file).matchAll(/#\[tauri::command(\(async\))?\]\n(?:#\[.*\]\n)*(?:pub(?:\(crate\))? )?(async )?fn (\w+)/g)].map((m) => ({ name: m[3], away: Boolean(m[1] ?? m[2]) }));

test("commands that read or write files stay off the main thread", () => {
  for (const file of ["playlists.rs", "queue.rs"]) {
    expect(commands(file)).toHaveLength(2);
    expect(commands(file).filter((c) => !c.away)).toEqual([]);
  }
  expect(commands("lib.rs").find((c) => c.name === "get_soloist_status")).toEqual({ name: "get_soloist_status", away: true });
  expect(commands("lights/mod.rs").find((c) => c.name === "get_lights")?.away).toBe(true);
});
