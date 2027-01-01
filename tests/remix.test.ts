import { expect, test } from "bun:test";
import { NO_EFFECTS } from "../src/lib/local/effects";
import { jumped, mergeRemixes, nextName, pictureOf, readRemixes, type Remix, type RemixMove, RemixReader, RemixRecording } from "../src/lib/studio/remix";

const CUT = { start: 8, each: 0.5, beats: 1 } as const;
const start = (cut: typeof CUT | null = CUT) => new RemixRecording(10_000, { effects: NO_EFFECTS, held: null, cut });

test("a recording begins with how everything stood", () => {
  const recording = new RemixRecording(10_000.4, { effects: { ...NO_EFFECTS, echo: 0.5 }, held: "underwater", cut: CUT });
  expect(recording.moved).toBe(false);
  const { fromMs, toMs, moves } = recording.finish(12_000);
  expect([fromMs, toMs]).toEqual([10_000, 12_000]);
  expect(moves[0]).toMatchObject({ at: 10_000, fx: { echo: 0.5, filter: 0 } });
  expect(moves[0]).not.toHaveProperty("fx.compressor");
  expect(moves.slice(1)).toEqual([{ at: 10_000, cut: CUT }, { at: 10_000, hold: "underwater" }]);
});

test("turning a knob doesn't write down every little step", () => {
  const recording = start(null);
  let effects = NO_EFFECTS;
  // A second of turning, with a change each 8 milliseconds
  for (let i = 1; i <= 125; i++) recording.setEffects(10_000 + i * 8, (effects = { ...effects, filter: -i / 125 }));
  const { moves } = recording.finish(12_000);
  expect(moves.length).toBeLessThan(28);
  expect(moves[0]).toMatchObject({ fx: { filter: 0 } });
  expect(moves[moves.length - 1]).toMatchObject({ fx: { filter: -1 } });
  // Only what changed
  expect(Object.keys((moves[5] as { fx: object }).fx)).toEqual(["filter"]);
});

test("cutting pads or changing the compressor alone isn't a remix", () => {
  const recording = start();
  recording.add({ at: 10_500, cut: CUT });
  recording.setEffects(10_600, { ...NO_EFFECTS, compressor: { ...NO_EFFECTS.compressor, on: true } });
  expect(recording.moved).toBe(false);
  recording.add({ at: 10_700, pad: 2 });
  expect(recording.moved).toBe(true);
});

test("a pad that waits for the beat is in the right place, also at the very end", () => {
  const recording = start();
  recording.add({ at: 11_250.3, pad: 1 });
  recording.add({ at: 11_200, hold: "stutter" });
  const { toMs, moves } = recording.finish(11_210);
  expect(moves.map((m) => m.at)).toEqual([10_000, 10_000, 11_200, 11_250.3]);
  expect(toMs).toBe(11_252);
});

test("a stopped tape is remembered by the clock, because the song stands still", () => {
  const recording = start();
  recording.add({ at: 11_000, hold: "tape-stop" }, 5000);
  recording.add({ at: 11_400, hold: null }, 8000);
  recording.add({ at: 12_000, hold: "echo-out" }, 9000);
  recording.add({ at: 12_400, hold: null }, 9400);
  expect(recording.finish(13_000).moves.slice(2)).toEqual([
    { at: 11_000, hold: "tape-stop", forMs: 3000 }, { at: 11_400, hold: null }, { at: 12_000, hold: "echo-out" }, { at: 12_400, hold: null },
  ]);
});

const MOVES: RemixMove[] = [
  { at: 1000, fx: { filter: 0, echo: 0.2 } }, { at: 1000, cut: CUT }, { at: 2000, fx: { filter: 0.5 } }, { at: 2050, pad: 3, repeat: true },
  { at: 2500, up: 3 }, { at: 3000, hold: "stutter" }, { at: 3500, hold: null },
];
const TAKE = { fromMs: 1000, toMs: 5000, moves: MOVES };

test("moves come when the song gets there, and pads a little early", () => {
  const reader = new RemixReader(TAKE);
  expect(reader.jump(0)).toBeNull();
  expect(reader.due(500, 90)).toEqual([]);
  expect(reader.due(1000, 90)).toEqual([MOVES[0], MOVES[1]]);
  expect(reader.due(1970, 90)).toEqual([MOVES[3]]);
  expect(reader.due(2005, 90)).toEqual([MOVES[2]]);
  expect(reader.due(3600, 90)).toEqual([MOVES[5], MOVES[6], MOVES[4]]);
  expect(reader.due(9000, 90)).toEqual([]);
});

test("nothing is lost or done twice, however often it looks", () => {
  for (const step of [1, 7, 10, 33, 400]) {
    const reader = new RemixReader(TAKE);
    reader.jump(0);
    const done: RemixMove[] = [];
    for (let ms = 0; ms <= 5000; ms += step) done.push(...reader.due(ms, 90));
    expect(done).toHaveLength(MOVES.length);
    expect(new Set(done).size).toBe(MOVES.length);
  }
});

test("after jumping, everything stands as it did there", () => {
  const reader = new RemixReader(TAKE);
  expect(reader.jump(3200)).toEqual({ fx: { filter: 0.5, echo: 0.2 }, hold: "stutter", cut: CUT });
  expect(reader.due(3500, 90)).toEqual([MOVES[6]]);
  expect(reader.jump(1500)).toEqual({ fx: { filter: 0, echo: 0.2 }, hold: null, cut: CUT });
  expect(reader.due(2100, 90)).toEqual([MOVES[2], MOVES[3]]);
});

test("notices when the song goes somewhere else", () => {
  expect(jumped(10_000, 10_010, 10, 1)).toBe(false);
  // Paused, or a busy moment
  expect(jumped(10_000, 10_000, 5000, 1)).toBe(false);
  expect(jumped(10_000, 12_000, 2000, 1)).toBe(false);
  expect(jumped(10_000, 14_000, 2000, 2)).toBe(false);
  expect(jumped(10_000, 9000, 10, 1)).toBe(true);
  expect(jumped(10_000, 15_000, 10, 1)).toBe(true);
});

test("remixes get the next free number", () => {
  expect(nextName([])).toBe("Remix 1");
  expect(nextName(["Remix 2", "The good one"])).toBe("Remix 3");
});

test("the picture shows pads, held effects and the filter", () => {
  const { pads, holds, filter } = pictureOf(TAKE);
  expect(pads).toEqual([{ from: 1050 / 4000, to: 1500 / 4000 }]);
  expect(holds).toEqual([{ from: 0.5, to: 0.625 }]);
  expect(filter).toEqual([{ at: 0, value: 0 }, { at: 0.25, value: 0.5 }]);
});

const REMIX: Remix = { id: "a", name: "Mine", createdAt: 5, path: "C:/a.mp3", title: "A", artist: "B", album: "C", durationMs: 200_000, ...TAKE };

test("saved remixes come back the same, and damage is left out", () => {
  expect(readRemixes(JSON.parse(JSON.stringify([REMIX])))).toEqual([REMIX]);
  expect(readRemixes("nope")).toEqual([]);
  expect(readRemixes([null, 3, { id: "x" }, { ...REMIX, moves: [] }, { ...REMIX, toMs: 0 }])).toEqual([]);
  const [odd] = readRemixes([{ ...REMIX, name: 4, moves: [
    { at: 1000, fx: { filter: 9, tempo: 0, echo: "loud", other: 1 } }, { at: 1100, hold: "explode" }, { at: 1200, pad: 8 }, { at: 1300, pad: 1.5 },
    { at: 1400, cut: { start: 1, each: 500, beats: 1 } }, { at: "2", up: 1 }, { at: 900, up: 1 },
  ] }]);
  expect(odd.name).toBe("Remix");
  expect(odd.moves).toEqual([{ at: 900, up: 1 }, { at: 1000, fx: { filter: 1, tempo: 0.25 } }]);
});

test("a backup adds remixes and changes none", () => {
  const other = { ...REMIX, id: "b", createdAt: 9 };
  expect(mergeRemixes([REMIX], [{ ...REMIX, name: "Old" }, other])).toEqual([other, REMIX]);
  const same = [REMIX];
  expect(mergeRemixes(same, [REMIX])).toBe(same);
});

test("a walk around the music is part of a remix", () => {
  const recording = start();
  const walk = { x: 50, y: 20, speakerX: 23, speakerY: 7 };
  recording.setEffects(10_500, { ...NO_EFFECTS, walk });
  recording.setEffects(11_000, NO_EFFECTS);
  const take = recording.finish(12_000);
  const [saved] = readRemixes(JSON.parse(JSON.stringify([{ id: "a", path: "/a.flac", ...take }])));
  expect(saved.moves.flatMap((m) => ("fx" in m && m.at > 10_000 ? [m.fx] : []))).toEqual([{ walk }, { walk: null }]);
});
