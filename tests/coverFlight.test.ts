import { describe, expect, test } from "bun:test";
import { flightStep, readRadius } from "../src/lib/coverFlight";

describe("cover flight", () => {
  test("scales the large cover down onto the small one, with corners that look right", () => {
    const bar = { x: 16, y: 730, width: 48, height: 48, radius: 8 };
    expect(flightStep(bar, 480)).toEqual({ transform: "translate(16.00px, 730.00px) scale(0.10000)", borderRadius: "80.00px" });
  });

  test("the large cover stays as it is", () => {
    const large = { x: 40, y: 70, width: 480, height: 480, radius: 24 };
    expect(flightStep(large, 480)).toEqual({ transform: "translate(40.00px, 70.00px) scale(1.00000)", borderRadius: "24.00px" });
  });

  test("round covers stay round, however their corners are written", () => {
    expect(readRadius("28%", 100)).toBeCloseTo(28);
    expect(readRadius("50%", 48)).toBe(24);
    expect(readRadius("3.35544e+07px", 48)).toBe(24);
    expect(readRadius("8px", 48)).toBe(8);
    expect(readRadius("", 48)).toBe(0);
  });
});
