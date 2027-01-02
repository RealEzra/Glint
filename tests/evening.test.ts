import { expect, test } from "bun:test";
import { bendRest, curveAt, drawOver, firstBedtime, hoursOf, minutesUntil, POINTS, SHAPES, timeAfter } from "../src/lib/foryou/evening";
import { type DjSong, djSong, planMinutes, planQueue, rankEnergy, steerRequest } from "../src/lib/foryou/smartDj";

const at = (h: number, m = 0) => new Date(2027, 0, 2, h, m);
const flat = Array.from({ length: POINTS }, () => 0.5);
const songs = rankEnergy(Array.from({ length: 400 }, (_, i) => djSong(
  { path: `/${i}`, title: `Song ${i}`, artist: `Artist ${i % 70}`, album: "", durationMs: 200_000, bpm: 60 + ((i * 37) % 120), genre: ["Ambient", "Folk", "Pop", "House", "Techno"][i % 5] },
  { bpm: 60 + ((i * 37) % 120), favorite: false, plays: 0, last: 0 }
)));
const mean = (list: DjSong[]) => list.reduce((sum, s) => sum + s.energy, 0) / list.length;

test("the line goes through its points and never past them", () => {
  const curve = [0, 1, 0.2];
  expect([0, 0.5, 1].map((p) => Number(curveAt(curve, p).toFixed(6)))).toEqual([0, 1, 0.2]);
  for (let p = 0; p <= 1; p += 0.01) expect(curveAt(curve, p)).toBeWithin(0, 1.0001);
  for (const { curve } of SHAPES) expect(curve.every((h) => h >= 0 && h <= 1)).toBe(true);
});

test("drawing changes what's under the pointer, in both directions, and nothing that's over", () => {
  const drawn = drawOver(flat, { x: 0.25, y: 0 }, { x: 0.75, y: 1 });
  expect(drawn.slice(0, 3)).toEqual([0.5, 0.5, 0.5]);
  expect([drawn[3], drawn[6], drawn[9]]).toEqual([0, 0.5, 1]);
  expect(drawOver(flat, { x: 0.75, y: 1 }, { x: 0.25, y: 0 })).toEqual(drawn);
  // A click moves the nearest point only
  expect(drawOver(flat, { x: 0.49, y: 0.9 }, { x: 0.49, y: 0.9 }).filter((h) => h !== 0.5)).toEqual([0.9]);
  expect(drawOver(flat, { x: 0, y: 0 }, { x: 1, y: 0 }, 0.5).slice(0, 7)).toEqual([0.5, 0.5, 0.5, 0.5, 0.5, 0.5, 0]);
});

test("bedtime is later today or tomorrow, and never just now", () => {
  expect(minutesUntil(at(20), "23:30")).toBe(210);
  expect(minutesUntil(at(23), "00:30")).toBe(90);
  expect(minutesUntil(at(23), "23:10")).toBe(720);
  expect(minutesUntil(at(23), "soon")).toBeNull();
  expect(timeAfter(at(23, 10), 120)).toBe("01:15");
  expect(firstBedtime(at(20), null)).toBe("23:00");
  expect(firstBedtime(at(20), "00:15")).toBe("00:15");
  expect(firstBedtime(at(9), "23:00")).toBe("11:00");
  expect(hoursOf(at(20, 30).getTime(), 120).map((h) => [new Date(h.at).getHours(), h.part])).toEqual([[21, 0.25], [22, 0.75]]);
});

test("songs follow the line, and fill the time until the end", () => {
  const curve = SHAPES[0].curve;
  const request = { arc: "steady" as const, minutes: 180, curve, seed: 4, now: 0 };
  const plan = planQueue(songs, request);
  expect(planMinutes(plan)).toBeWithin(180, 184);
  const third = Math.floor(plan.length / 3);
  expect(mean(plan.slice(third, third * 2))).toBeGreaterThan(mean(plan.slice(0, third)) + 0.15);
  expect(mean(plan.slice(-5))).toBeLessThan(0.3);
  plan.forEach((s, i) => expect(Math.abs(s.energy - curveAt(curve, (i * 200) / 60 / 180))).toBeLessThan(0.35));
  // From the middle on, only the rest is planned
  const rest = planQueue(songs, { ...request, at: 120 }, plan.slice(0, 2));
  expect(planMinutes(rest)).toBeWithin(60, 64);
  expect(rest.some((s) => plan.slice(0, 2).includes(s))).toBe(false);
});

test("calmer, livelier and more like this only bend what's still to come", () => {
  expect(bendRest(flat, 0.5, 0.2, 0).slice(4, 8)).toEqual([0.5, 0.5, 0.7, 0.7]);
  const request = { arc: "steady" as const, minutes: 100, curve: flat, seed: 1, now: 0 };
  expect(steerRequest(request, songs[0], 50, "calmer").curve!.at(-1)).toBeCloseTo(0.3);
  expect(steerRequest(request, { ...songs[0], energy: 0.9 }, 50, "same").curve).toEqual([...flat.slice(0, 6), ...Array.from({ length: 7 }, () => 0.9)]);
});
