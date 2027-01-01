import { afterEach, expect, test } from "bun:test";
import { ASK_AGAIN_MS, type ComputerLyrics, COMPUTER_WAIT_MS, isSameSong, LyricsFollower, type TimedLine } from "../src/lib/lyrics/computerLyrics";

const realFetch = globalThis.fetch;
const realNow = Date.now;
afterEach(() => {
  globalThis.fetch = realFetch;
  Date.now = realNow;
});

const line = (text: string, timeMs = 1000): TimedLine[] => [{ timeMs, text }];
const from = (title: string, lines: TimedLine[], extra: Partial<ComputerLyrics> = {}): ComputerLyrics => ({
  title, artist: "Someone", final: lines.length > 0, hidden: false, offsetMs: 0, ...extra,
  lyrics: { id: 0, trackName: "", artistName: "", instrumental: false, syncedLines: lines, plainLyrics: null },
});

/** A follower with a made-up computer. */
function setup() {
  const it = { computer: null as ComputerLyrics | null | "gone", asked: 0, online: [] as string[], shown: [] as string[], now: 0 };
  Date.now = () => it.now;
  globalThis.fetch = (async () => {
    it.asked++;
    if (it.computer === "gone") throw new TypeError("offline");
    return new Response(JSON.stringify(it.computer));
  }) as unknown as typeof fetch;
  const follower = new LyricsFollower<{ title: string; artist: string }>(
    async (t) => { it.online.push(t.title); return line(`Online ${t.title}`); },
    (lines) => it.shown.push(lines.map((l) => `${l.timeMs} ${l.text}`).join())
  );
  const play = (title: string, version?: number) => follower.update({ title, artist: "Someone, Else" }, "", version);
  return { it, play };
}

test("knows the same song from different apps", () => {
  expect(isSameSong({ title: "Déjà Vu!", artist: "A, B" }, { title: "déjà vu", artist: "A" })).toBe(true);
  expect(isSameSong({ title: "One", artist: "A" }, { title: "One", artist: "B" })).toBe(false);
  expect(isSameSong({ title: "!!!", artist: "A" }, { title: "???", artist: "A" })).toBe(false);
});

test("the computer's lyrics win, follow changes, and never reach LRCLIB", async () => {
  const { it, play } = setup();
  it.computer = from("A", line("File"), { offsetMs: 200 });
  await play("A", 1);
  await play("A", 1);
  expect(it.asked).toBe(1);
  it.computer = from("A", line("Picked"));
  await play("A", 2);
  it.computer = from("A", [], { final: true, hidden: true });
  await play("A", 3);
  expect(it.shown).toEqual(["800 File", "1000 Picked", ""]);
  expect(it.online).toEqual([]);
});

test("waits for the computer to catch up with a new song, but not forever", async () => {
  const { it, play } = setup();
  it.computer = from("A", line("Old"));
  await play("A", 1);
  await play("B", 1);
  expect(it.online).toEqual([]);
  it.now = COMPUTER_WAIT_MS;
  await play("B", 1);
  await play("B", 1);
  expect(it.shown).toEqual(["1000 Old", "", "1000 Online B"]);
  expect(it.online).toEqual(["B"]);
});

test("uses LRCLIB with the song's timing when the computer has no synced lyrics", async () => {
  const { it, play } = setup();
  it.computer = from("A", [], { offsetMs: -500 });
  await play("A", 1);
  expect(it.shown).toEqual(["1500 Online A"]);
});

test("asks LRCLIB right away when the computer can't be reached", async () => {
  const { it, play } = setup();
  it.computer = "gone";
  await play("A");
  expect(it.shown).toEqual(["1000 Online A"]);
});

test("asks LRCLIB again a minute after it didn't answer", async () => {
  const { it } = setup();
  it.computer = "gone";
  let down = true;
  let asked = 0;
  const follower = new LyricsFollower(
    async () => {
      asked++;
      if (down) throw new Error("LRCLIB answered with an error (503).");
      return line("Online");
    },
    (lines) => it.shown.push(lines.map((l) => l.text).join())
  );
  const play = (title: string) => follower.update({ title, artist: "Someone" }, "");
  await play("A");
  await play("A");
  expect(asked).toBe(1);
  down = false;
  it.now = ASK_AGAIN_MS - 1;
  await play("A");
  expect([asked, it.shown.length]).toEqual([1, 0]);
  it.now = ASK_AGAIN_MS;
  await play("A");
  await play("A");
  expect(asked).toBe(2);
  expect(it.shown).toEqual(["Online"]);
});

test("asks LRCLIB once more when the song's length becomes known", async () => {
  const { it } = setup();
  it.computer = "gone";
  const lengths: number[] = [];
  const follower = new LyricsFollower(async (t: { title: string; artist: string; durationMs: number }) => { lengths.push(t.durationMs); return []; }, () => {});
  for (const durationMs of [0, 0, 200_000, 200_000, 201_000]) await follower.update({ title: "A", artist: "Someone", durationMs }, "");
  expect(lengths).toEqual([0, 200_000]);
});
