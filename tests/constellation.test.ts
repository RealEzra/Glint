import { expect, test } from "bun:test";
import { addConstellation, type Constellation, constellationName, constellationOf, extrasOf, isInside, isLoop, readConstellations } from "../src/lib/foryou/constellation";
import { ROUTES, type Point, type Star } from "../src/lib/foryou/starMap";

const ring = (part = 1, r = 0.2): Point[] => Array.from({ length: 30 }, (_, i) => ({ x: 0.5 + Math.cos((i / 29) * part * Math.PI * 2) * r, y: 0.5 + Math.sin((i / 29) * part * Math.PI * 2) * r }));
const star = (i: number, x: number, y: number, plays = 1) => ({ x, y, song: { plays, track: { path: `/${i}.mp3`, title: `Velvet Morning ${i}` } } }) as unknown as Star;

test("only a line that ends where it began is a loop", () => {
  expect(isLoop(ring(), 1)).toBe(true);
  expect(isLoop(ring(0.93), 1.7)).toBe(true);
  expect(isLoop(ring(0.6), 1)).toBe(false);
  expect(isLoop(ring(1, 0.02), 1)).toBe(false);
  // There and back again
  const way = Array.from({ length: 30 }, (_, i) => ({ x: 0.2 + 0.04 * Math.min(i, 29 - i), y: 0.5 }));
  expect(isLoop(way, 1)).toBe(false);
  for (const { line } of ROUTES) expect(isLoop(line, 1.7)).toBe(false);
});

test("the name is made from two songs", () => {
  expect(constellationName(["Velvet Morning (2011 Remaster)", "The Way to the Harbor - Live"])).toBe("The Velvet Harbor");
  expect(constellationName(["On and On", "22", "don't look back"])).toBe("The Don't");
  expect(constellationName(["99", "1979"])).toBe("The Quiet Ones");
  expect(constellationName(["夜に駆ける", "Blue"])).toBe("The 夜に駆ける Blue");
});

test("one with the favorite song inside has ears or a tail", () => {
  const along = [0, 1, 2, 3, 4, 5].map((i) => star(i, 0.5 + Math.cos(i) * 0.2, 0.5 + Math.sin(i) * 0.2));
  expect(constellationOf(ring(), along, [...along, star(9, 0.9, 0.9, 50)])!.has).toBe(null);
  expect(["ears", "tail"]).toContain(constellationOf(ring(), along, [...along, star(9, 0.5, 0.5, 50)])!.has!);
  expect(constellationOf(ring(), along.slice(0, 3), along)).toBe(null);
  expect(constellationOf(ring(), Array.from({ length: 30 }, (_, i) => star(i, 0.5, 0.5)), along)!.paths.length).toBe(10);
  expect([isInside({ x: 0.5, y: 0.5 }, ring()), isInside({ x: 0.9, y: 0.5 }, ring())]).toEqual([true, false]);
});

test("the same stars aren't joined twice, and broken data is an empty sky", () => {
  const one: Constellation = { name: "A", paths: ["1", "2", "3", "4"], has: null };
  expect(addConstellation([one], { name: "B", paths: ["2", "3", "4", "9"], has: null })).toEqual([one]);
  expect(addConstellation([one], { name: "B", paths: ["4", "7", "8", "9"], has: null }).length).toBe(2);
  let sky: Constellation[] = [];
  for (let i = 0; i < 20; i++) sky = addConstellation(sky, { name: `N${i}`, paths: [`${i}`], has: null });
  expect([sky.length, sky[11].name]).toEqual([12, "N19"]);
  expect(readConstellations()).toEqual([]);
});

test("ears and tail stay on the map", () => {
  const stars: [number, number][] = [[60, 50], [300, 60], [340, 200], [80, 190]];
  for (const has of ["ears", "tail"] as const) {
    const spots = extrasOf(has, stars, 360).flat();
    expect(spots.length).toBeGreaterThan(4);
    for (const [x, y] of spots) expect(x > 0 && x < 360 && y > 0).toBe(true);
  }
  expect(extrasOf(null, stars, 360)).toEqual([]);
});
