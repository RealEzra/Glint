import { expect, test } from "bun:test";
import { splitPlays } from "../src/lib/history/countedApps";
import { firstSongOf, firstSongWords } from "../src/lib/history/firstSong";
import type { ListeningRecord } from "../src/lib/history/types";

const play = (name: string, at: Date, x: Partial<ListeningRecord> = {}): ListeningRecord => ({
  trackId: name, name, artist: "Artist", durationMs: 180_000, playedAt: at.getTime(), ...x,
});
const eve = play("Countdown", new Date(2026, 11, 31, 23, 58));
const first = play("Hello", new Date(2027, 0, 1, 0, 3));
const later = play("Later", new Date(2027, 0, 1, 14));
const nameOf = (history: ListeningRecord[], year = 2027) => firstSongOf(history, year)?.name ?? null;

test("finds the first song after midnight", () => {
  expect(nameOf([eve, first, later])).toBe("Hello");
  // An import can be added behind newer plays
  expect(nameOf([later, eve, first])).toBe("Hello");
  // A song that still runs at midnight belongs to the year it began in
  expect(nameOf([eve, play("Midnight", new Date(2027, 0, 1)), first])).toBe("Midnight");
  expect(nameOf([play("Old", new Date(2026, 11, 31, 23, 59, 59, 999)), first])).toBe("Hello");
});

test("says nothing when the history starts later, or has a hole around New Year", () => {
  // Installed in June, or only on January 1
  expect(nameOf([play("June", new Date(2027, 5, 3)), play("July", new Date(2027, 6, 3))])).toBeNull();
  expect(nameOf([first, later])).toBeNull();
  // Not used for a while, before or after
  expect(nameOf([play("Autumn", new Date(2026, 9, 3)), first])).toBeNull();
  expect(nameOf([eve, play("Spring", new Date(2027, 2, 3))])).toBeNull();
  expect(nameOf([eve])).toBeNull();
  expect(nameOf([])).toBeNull();
  // The edges of both weeks
  expect(nameOf([play("A", new Date(2026, 11, 25)), play("B", new Date(2027, 0, 7, 23, 59))])).toBe("B");
  expect(nameOf([play("A", new Date(2026, 11, 24, 23, 59)), play("B", new Date(2027, 0, 1))])).toBeNull();
  expect(nameOf([play("A", new Date(2026, 11, 31)), play("B", new Date(2027, 0, 8))])).toBeNull();
});

test("an import only counts when it covers New Year itself", () => {
  const imported = { importId: 7, source: "Spotify" };
  const old = play("Import's last", new Date(2026, 11, 30), imported);
  // The file ended in December, and Glint came in January
  expect(nameOf([old, play("With Glint", new Date(2027, 0, 3))])).toBeNull();
  expect(nameOf([old, play("From the file", new Date(2027, 0, 2), imported)])).toBe("From the file");
  // Two files with days missing in between
  expect(nameOf([old, play("Other file", new Date(2027, 0, 2), { importId: 8 })])).toBeNull();
  // Glint ran the whole time, and the file knows nothing earlier
  expect(nameOf([old, eve, first, play("File", new Date(2027, 0, 2), imported)])).toBe("Hello");
});

test("removed plays and apps that don't count aren't the first song", () => {
  expect(nameOf([eve, later])).toBe("Later");
  const video = play("Video", new Date(2027, 0, 1, 0, 1), { source: "Browser" });
  const { counted } = splitPlays([eve, video, first], ["Browser"]);
  expect(nameOf(counted)).toBe("Hello");
  // After everything was cleared, it starts again
  expect(nameOf([later])).toBeNull();
});

test("goes by the clock on the wall, everywhere", async () => {
  // The same moments are still 2026 in New York, and long 2027 in Auckland
  const script = `
    const { firstSongOf } = await import("./src/lib/history/firstSong.ts");
    const at = (name, iso) => ({ trackId: name, name, artist: "", durationMs: 1, playedAt: Date.parse(iso) });
    const history = [at("noon", "2026-12-31T10:59:00Z"), at("evening", "2026-12-31T12:00:00Z"), at("utc", "2027-01-01T00:00:00Z"), at("late", "2027-01-01T05:00:00Z")];
    console.log(firstSongOf(history, 2027)?.name);`;
  const inZone = async (TZ: string) => (await new Response(Bun.spawn([process.execPath, "-e", script], { cwd: `${import.meta.dir}/..`, env: { ...process.env, TZ } }).stdout).text()).trim();
  expect(await Promise.all(["Pacific/Auckland", "UTC", "America/New_York"].map(inZone))).toEqual(["evening", "utc", "late"]);
});

test("says it in one sentence", () => {
  expect(firstSongWords(2027, first)).toBe("Your first song of 2027 was “Hello” by Artist.");
  expect(firstSongWords(2027, { ...first, artist: " " })).toBe("Your first song of 2027 was “Hello”.");
});
