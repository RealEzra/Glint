import { describe, expect, test } from "bun:test";
import { GROWS_MS, snowDepth, snowGrown, snowShape } from "@/lib/party/coverSnow";

/** All points of a path, control points too. */
const points = (path: string) => (path.match(/-?\d+\.?\d*/g) ?? []).map(Number).reduce<[number, number][]>((all, n, i) => (i % 2 ? (all[all.length - 1][1] = n) : all.push([n, 0]), all), []);

describe("snow on the cover", () => {
  test("grows quickly at first and is done after a quarter of an hour", () => {
    expect(snowGrown(0)).toBe(0);
    expect(snowGrown(-5)).toBe(0);
    expect(snowGrown(GROWS_MS)).toBe(1);
    expect(snowGrown(GROWS_MS * 3)).toBe(1);
    expect(snowGrown(3.5 * 60_000)).toBeGreaterThan(0.4);
    const steps = Array.from({ length: 20 }, (_, i) => snowGrown((i / 19) * GROWS_MS));
    expect(steps).toEqual([...steps].sort((a, b) => a - b));
  });

  test("stays small on big covers", () => {
    expect(snowDepth(200)).toBeCloseTo(13.2);
    expect(snowDepth(900)).toBe(24);
  });

  for (const [width, radius] of [[480, 32], [180, 12], [300, 0], [120, 60]] as const) {
    for (const luck of [0, 0.37, 0.99]) {
      test(`lies between the corners of a ${width} px cover with ${radius} px corners (${luck})`, () => {
        const shape = snowShape(width, radius, () => luck);
        const depth = snowDepth(width);
        for (const path of [shape.behind, shape.lip, shape.whole]) {
          expect(path).not.toContain("NaN");
          for (const [x, y] of points(path)) {
            expect(x).toBeGreaterThanOrEqual(0);
            expect(x).toBeLessThanOrEqual(width);
            expect(y).toBeGreaterThanOrEqual(-depth - 0.01);
          }
        }
        // Thin at both ends, right on the cover's outline
        const outline = (x: number) => {
          const into = Math.max(0, radius - Math.min(x, width - x));
          return radius - Math.sqrt(radius * radius - into * into);
        };
        for (const [x, y] of [shape.top[0], shape.top[shape.top.length - 1]]) expect(y).toBeCloseTo(outline(x), 1);
        // And clearly there in the middle
        expect(shape.top[28][1]).toBeLessThan(-depth * 0.25);
      });
    }
  }
});
