import { expect, test } from "bun:test";
import { DEFAULT_MACHINE } from "../src/lib/studio/drumMachine";
import { type LoopSet, mergeLoops, MOST_SETS, nextName, readLoopBook, setName, toSet } from "../src/lib/studio/loopBook";
import type { Loop } from "../src/lib/studio/loopStation";
import { USUAL_SOUND } from "../src/lib/studio/ownSound";

const EMPTY: Loop = { state: "empty", start: 0, beats: 0, events: [] };
const note = { sound: { note: 60, voice: "piano", cents: 12, strength: 0.7 }, at: 1.23456, length: 0.5 } as const;
const loops: Loop[] = [
  { state: "playing", start: 8, beats: 4, events: [note, { sound: { drum: "kick" }, at: 0, length: 0 }] },
  { state: "muted", start: 12, beats: 32, events: [{ sound: { drum: "cowbell", strength: 0.4 }, at: 31.5, length: 0, exact: true }] },
  { state: "recording", start: 12, beats: 0, events: [note] },
  EMPTY,
];
const more = { bpm: 127.61234, tidy: false, drums: { ...DEFAULT_MACHINE, swing: 0.3 }, own: { ...USUAL_SOUND, drive: 0.5 }, now: 1000, id: "a" };
const set = toSet("  My\nloops ", loops, more)!;

test("keeps what plays, and it's the same after saving and reading", () => {
  expect(set).toMatchObject({ name: "My loops", bpm: 127.612, tidy: false, own: null, savedAt: 1000 });
  expect(set.loops.map((l) => l && [l.beats, l.muted, l.events.length])).toEqual([[4, false, 2], [32, true, 1], null, null]);
  expect(set.loops[0]!.events[0]).toEqual({ ...note, at: 1.235 });
  expect(set.loops[1]!.events[0]).toEqual({ sound: { drum: "cowbell", strength: 0.4 }, at: 31.5, length: 0, exact: true });
  expect(readLoopBook(JSON.parse(JSON.stringify([set])))).toEqual([set]);
});

test("someone's own sound is only kept when a loop plays it", () => {
  const own = [{ ...loops[0], events: [{ ...note, sound: { ...note.sound, voice: "own" as const } }] }, EMPTY, EMPTY, EMPTY];
  expect(toSet("x", own, more)!.own).toEqual(more.own);
  expect(toSet("x", [EMPTY, EMPTY, EMPTY, EMPTY], more)).toBeNull();
});

test("loops that began at different bars stay where they were to each other", () => {
  const at = (start: number, beats: number): Loop => ({ state: "playing", start, beats, events: [{ ...note, at: 1 }] });
  const kept = toSet("x", [at(12, 8), at(20, 16), at(24, 4), EMPTY], more)!;
  // The one of 16 beats is the longest, and the first one began a whole round before it
  expect(kept.loops.map((l) => l?.events[0].at)).toEqual([1, 1, 1, undefined]);
  expect(toSet("x", [at(16, 8), at(20, 16), EMPTY, EMPTY], more)!.loops[0]!.events[0].at).toBe(5);
});

test("only the damaged set is left out", () => {
  const bad = (patch: object, id: string) => ({ ...set, id, ...patch });
  const loop = (patch: object) => ({ loops: [{ ...set.loops[0], ...patch }, null, null, null] });
  const event = (patch: object) => loop({ events: [{ ...note, ...patch }] });
  const book = readLoopBook([
    bad({ name: " " }, "1"), bad({ bpm: 0 }, "2"), bad({ bpm: "120" }, "3"), bad({ loops: null }, "4"), bad({ loops: [null, null, null, null] }, "5"), bad(loop({ beats: 5 }), "6"), bad(loop({ beats: 64 }), "7"),
    bad(event({ at: -1 }), "8"), bad(event({ length: NaN }), "9"), bad(event({ sound: { drum: "tuba" } }), "10"), bad(event({ sound: { ...note.sound, note: 128 } }), "11"), bad(event({ sound: { ...note.sound, voice: "choir" } }), "12"),
    bad(loop({ events: new Array(1025).fill(note) }), "13"), null, 4, set, set, bad({ name: "Good" }, "b"),
  ]);
  expect(book.map((s) => s.name)).toEqual(["My loops", "Good"]);
  expect(readLoopBook({ sets: [] })).toEqual([]);
});

test("names and room", () => {
  expect(setName("x".repeat(99))).toHaveLength(40);
  const named = (name: string, id: string): LoopSet => ({ ...set, name, id });
  expect(nextName([named("Loops 1", "1"), named("Loops 3", "3")])).toBe("Loops 2");
  const many = Array.from({ length: MOST_SETS + 5 }, (_, i) => named(`L${i}`, `${i}`));
  expect(readLoopBook(many)).toHaveLength(MOST_SETS);
  expect(mergeLoops([named("Ours", "1")], [named("Theirs", "1"), named("New", "2")]).map((s) => s.name)).toEqual(["Ours", "New"]);
});
