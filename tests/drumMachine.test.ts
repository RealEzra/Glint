import { expect, test } from "bun:test";
import { asLoop, BEATS, DEFAULT_MACHINE, emptyPattern, hitsBetween, isEmpty, type Machine, type MachineHit, placeAt, readMachine, sameHits } from "../src/lib/studio/drumMachine";
import { eventsBetween, LoopStation } from "../src/lib/studio/loopStation";
import { readStudio } from "../src/lib/studio/tools";

const only = (row: number[], more: Partial<Machine> = {}): Machine => {
  const steps = Array.from({ length: 16 }, (_, i) => (row.includes(i) ? 1 : 0) as 0 | 1);
  return { ...DEFAULT_MACHINE, patterns: [{ ...emptyPattern(), kick: steps }, { ...emptyPattern(), snare: steps }, emptyPattern(), emptyPattern()], ...more };
};
const at = (hits: MachineHit[]) => hits.map((h) => Math.round(h.at * 1000) / 1000);

test("damaged settings become something that plays", () => {
  expect(readMachine(null)).toEqual(DEFAULT_MACHINE);
  expect(readMachine("x")).toEqual(DEFAULT_MACHINE);
  const odd = readMachine({ patterns: [{ kick: [2, 5, "x", 1], tuba: [1] }, null, 7], shown: 9, order: [0, 1, 7, ...new Array(20).fill(2)], swing: 4, muted: ["hat", "tuba"], levels: { kick: 0.3, hat: -1 }, from: 2.5 });
  expect(odd.patterns).toHaveLength(4);
  expect(odd.patterns[0].kick.slice(0, 4)).toEqual([2, 0, 0, 1]);
  expect(odd.patterns[0].cowbell).toHaveLength(16);
  expect(odd.patterns.slice(1).every(isEmpty)).toBe(true);
  expect(odd).toMatchObject({ shown: 0, swing: 0, muted: ["hat"], from: 0 });
  expect(odd.order).toHaveLength(8);
  expect(odd.levels).toMatchObject({ kick: 0.3, hat: DEFAULT_MACHINE.levels.hat });
  const saved = { ...DEFAULT_MACHINE, order: [0, 2], swing: 0.5, from: 3 };
  expect(readStudio(JSON.stringify({ keysDrums: saved })).keysDrums).toEqual(saved);
});

test("every beat that comes with Glint has sixteen steps and is its own", () => {
  for (const { pattern } of BEATS) for (const row of Object.values(pattern)) expect(row).toHaveLength(16);
  for (const a of BEATS) expect(BEATS.filter((b) => sameHits(a.pattern, b.pattern))).toEqual([a]);
});

test("each step plays exactly once, however often and unevenly someone looks", () => {
  for (const swing of [0, 0.5, 1]) {
    const machine = { ...DEFAULT_MACHINE, swing, order: [0, 1], patterns: [BEATS[0].pattern, BEATS[2].pattern, emptyPattern(), emptyPattern()] };
    const pieces: MachineHit[] = [];
    let from = 4;
    for (let i = 0; from < 36; i++) {
      const to = Math.min(36, from + 0.01 + ((i * 37) % 23) / 40);
      pieces.push(...hitsBetween(machine, 4, from, to));
      from = to;
    }
    expect(pieces).toEqual(hitsBetween(machine, 4, 4, 36));
    expect(pieces.length).toBeGreaterThan(100);
  }
});

test("swing only moves every second step, up to a triplet", () => {
  expect(at(hitsBetween(only([0, 1, 2, 3]), 0, 0, 1))).toEqual([0, 0.25, 0.5, 0.75]);
  expect(at(hitsBetween(only([0, 1, 2, 3], { swing: 1 }), 0, 0, 1))).toEqual([0, 0.333, 0.5, 0.833]);
});

test("patterns take turns and begin again", () => {
  const machine = only([0], { order: [0, 0, 1] });
  expect(hitsBetween(machine, 0, 0, 24).map((h) => h.drum)).toEqual(["kick", "kick", "snare", "kick", "kick", "snare"]);
  expect(placeAt(machine, 0, 9.3)).toEqual({ pattern: 1, step: 5, turn: 2 });
  // Without an order, the one that's shown repeats
  expect(hitsBetween(only([0], { shown: 1 }), 0, 0, 8).map((h) => h.drum)).toEqual(["snare", "snare"]);
});

test("the bar can move, and nothing plays before the start", () => {
  expect(at(hitsBetween(only([0], { from: 1 }), 8, 0, 20))).toEqual([9, 13, 17]);
});

test("muted and turned down drums", () => {
  expect(hitsBetween(only([0], { muted: ["kick"] }), 0, 0, 8)).toEqual([]);
  const levels = { ...DEFAULT_MACHINE.levels, kick: 0.5 };
  expect(hitsBetween(only([0], { levels }), 0, 0, 4)[0].strength).toBeCloseTo(0.35);
  expect(hitsBetween(only([0], { levels: { ...levels, kick: 0 } }), 0, 0, 4)).toEqual([]);
});

test("as a loop it plays at the same beats, also when loops are tidied up", () => {
  const machine = { ...DEFAULT_MACHINE, swing: 0.6, from: 1, order: [0, 1, 0], patterns: [BEATS[1].pattern, BEATS[4].pattern, emptyPattern(), emptyPattern()] };
  const { beats, events } = asLoop(machine);
  expect(beats).toBe(12);
  const loop = { state: "playing" as const, start: 4, beats, events };
  const sort = (list: number[]) => list.map((n) => Math.round(n * 1000) / 1000).sort((a, b) => a - b);
  expect(sort(eventsBetween(loop, 4, 40, true).map((e) => e.at))).toEqual(sort(hitsBetween(machine, 4, 4, 40).map((h) => h.at)));
});

test("a loop that's put in takes the first empty place", () => {
  const station = new LoopStation();
  const { beats, events } = asLoop(only([0]));
  for (const i of [0, 1, 2, 3]) expect(station.put(0, beats, events, 0)).toBe(i);
  expect(station.put(0, beats, events, 0)).toBeNull();
});
