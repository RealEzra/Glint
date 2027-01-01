import { expect, test } from "bun:test";
import { DOORS, doorsBetween, hearFrom, inPlan, PLAN, placeText, readWalk, roomAt, ROOMS, type Spot, START, stepAlong, strollTo, wayTo } from "../src/lib/local/walk";

const SPEAKER = { speakerX: START.speakerX, speakerY: START.speakerY };
const hear = (x: number, y: number, speaker = SPEAKER) => hearFrom({ x, y, ...speaker });

test("the rooms fill the plan, and each door is in a wall between its rooms", () => {
  expect(ROOMS.reduce((sum, r) => sum + r.width * r.height, 0)).toBe(PLAN.width * PLAN.height);
  for (const { x, y, between, upright } of DOORS) {
    const sides = upright ? [{ x: x - 1, y }, { x: x + 1, y }] : [{ x, y: y - 1 }, { x, y: y + 1 }];
    expect(sides.map(roomAt).sort()).toEqual([...between].sort());
  }
});

test("the way goes through doors, and takes the shorter one", () => {
  expect(doorsBetween({ x: 10, y: 10 }, { x: 30, y: 30 })).toEqual([]);
  expect(doorsBetween({ x: 10, y: 10 }, { x: 60, y: 10 })).toEqual([{ x: 46, y: 20 }]);
  // From the living room into the water, past the bedroom or past the stadium
  expect(doorsBetween({ x: 10, y: 34 }, { x: 40, y: 50 })).toEqual([{ x: 14, y: 38 }, { x: 34, y: 51 }]);
  expect(doorsBetween({ x: 44, y: 20 }, { x: 95, y: 42 })).toEqual([{ x: 46, y: 20 }, { x: 78, y: 38 }]);
});

test("next to the speaker, a song sounds like itself", () => {
  const { level, cutoff, pan, room, hall } = hear(23, 9);
  expect([level, cutoff, hall]).toEqual([1, 20_000, 0]);
  expect(Math.abs(pan)).toBeLessThan(0.01);
  expect(room).toBeLessThan(0.01);
});

test("each room sounds like it should", () => {
  expect(hear(40, 8).pan).toBeLessThan(-0.7);
  expect(hear(6, 8).pan).toBeGreaterThan(0.7);
  const below = { speakerX: 23, speakerY: 34 };
  expect(hear(23, 8, below).behind).toBeGreaterThan(0.9);
  expect(hear(23, 8).behind).toBe(0);
  const next = hear(26, 58);
  expect(next.cutoff).toBeLessThan(1500);
  expect(hear(14, 44).cutoff).toBeGreaterThan(next.cutoff);
  const stadium = hear(90, 10);
  expect(stadium.hall).toBeGreaterThan(0.35);
  expect(stadium.cutoff).toBeGreaterThan(5000);
  expect(hear(80, 56).cutoff).toBeLessThanOrEqual(420);
  // The stage is in the stadium, and so are you
  const stage = { speakerX: 73, speakerY: 6 };
  expect(hear(73, 30, stage).cutoff).toBeGreaterThan(10_000);
  expect(hear(23, 26, stage).hall).toBeGreaterThan(0);
});

test("nothing jumps on the way through a door, and it never gets too loud or silent", () => {
  for (const speaker of [SPEAKER, { speakerX: 73, speakerY: 6 }, { speakerX: 60, speakerY: 55 }]) {
    for (const { x, y, upright } of DOORS) {
      const at = (off: number) => (upright ? hear(x + off, y, speaker) : hear(x, y + off, speaker));
      const [before, after] = [at(-0.05), at(0.05)];
      expect(Math.abs(before.level - after.level)).toBeLessThan(0.03);
      expect(Math.abs(before.pan - after.pan)).toBeLessThan(0.05);
      expect(Math.abs(Math.log2(before.cutoff / after.cutoff))).toBeLessThan(0.2);
      expect(Math.abs(before.hall - after.hall)).toBeLessThan(0.03);
    }
    for (let x = 3; x < 98; x += 2) for (let y = 3; y < 62; y += 2) {
      const { level, cutoff, pan, room, hall } = hear(x, y, speaker);
      expect(level).toBeGreaterThan(0.15);
      expect(level).toBeLessThanOrEqual(1);
      expect(cutoff).toBeGreaterThan(200);
      expect(Math.abs(pan)).toBeLessThanOrEqual(0.85);
      expect(room + hall).toBeLessThan(0.8);
    }
  }
});

test("walks there and stops", () => {
  let at: Spot = { x: 10, y: 10 };
  let way = wayTo(at, { x: 60, y: 10 });
  let steps = 0;
  while (way.length > 0 && steps < 100) {
    const before = at;
    ({ at, way } = stepAlong(at, way, 2));
    expect(Math.hypot(at.x - before.x, at.y - before.y)).toBeLessThan(2.001);
    steps++;
  }
  expect(at).toEqual({ x: 60, y: 10 });
  expect(steps).toBe(28);
});

test("a stroll always goes to another room", () => {
  for (let i = 0; i < 200; i++) {
    const from = inPlan({ x: Math.random() * 100, y: Math.random() * 64 });
    const to = strollTo(from);
    expect(roomAt(to)).not.toBe(roomAt(from));
    expect(inPlan(to)).toEqual(to);
  }
  expect(roomAt(strollTo({ x: 5, y: 5 }, () => 0.9999))).toBe("pool");
});

test("damaged places are left out, and others stay inside", () => {
  for (const bad of [null, undefined, 3, {}, { x: 1, y: 2, speakerX: "3", speakerY: 4 }, { x: NaN, y: 2, speakerX: 3, speakerY: 4 }]) expect(readWalk(bad)).toBeNull();
  expect(readWalk({ x: -50, y: 500, speakerX: 20, speakerY: 10 })).toEqual({ x: 3, y: 61, speakerX: 20, speakerY: 10 });
  expect(placeText(START)).toBe("You and the speaker are in the living room");
  expect(placeText({ ...START, x: 80, y: 50 })).toBe("You're underwater, and the speaker is in the living room");
});
