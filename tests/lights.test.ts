import { expect, test } from "bun:test";
import { shownState, togglePart, usedParts, type LightPart } from "../src/lib/lights/lights";
import { lightColors, WHITES } from "../src/lib/lights/palette";

const pixels = (...colors: [number, number, number, number][]) =>
  colors.flatMap(([r, g, b, count]) => Array.from({ length: count }, () => [r, g, b, 255]).flat());

test("picks different, clear colors from a cover", () => {
  const [a, b, c] = lightColors(pixels([120, 20, 20, 300], [20, 40, 110, 150], [30, 30, 30, 100], [118, 24, 20, 50]));
  expect(a).toMatch(/^#ff[0-4]/);
  expect(b).toMatch(/ff$/);
  expect(c).toBe(a);
});

test("a cover with one color also gets its neighbors", () => {
  expect(lightColors(pixels([200, 0, 0, 576]))).toEqual(["#ff0000", "#ff9500", "#ff0095"]);
  expect(lightColors(pixels([0, 0, 200, 576]))).toEqual(["#0000ff", "#9500ff", "#0095ff"]);
});

test("covers without color give white light", () => {
  expect(lightColors(pixels([200, 200, 200, 300], [10, 10, 10, 276]))).toEqual(WHITES);
  expect(lightColors([])).toEqual(WHITES);
  // A tiny colored speck doesn't count
  expect(lightColors(pixels([200, 200, 200, 575], [90, 40, 40, 1]))).toEqual(WHITES);
});

const parts: LightPart[] = [
  { id: "a", name: "RAM", leds: 10, note: "" },
  { id: "b", name: "Header", leds: 0, note: "no-size" },
  { id: "c", name: "Fan", leds: 1, note: "" },
];

test("devices use every zone at first, hubs none", () => {
  expect(usedParts({ kind: "openrgb", parts, used: null })).toEqual(["a", "c"]);
  expect(usedParts({ kind: "hass", parts, used: null })).toEqual([]);
  expect(usedParts({ kind: "openrgb", parts, used: ["b", "c", "gone"] })).toEqual(["c"]);
  expect(togglePart({ kind: "openrgb", parts, used: null }, "a", false)).toEqual(["c"]);
  expect(togglePart({ kind: "hue", parts, used: null }, "a", true)).toEqual(["a"]);
});

test("a light's card says what's left to do", () => {
  const device = { kind: "openrgb", parts, used: null, on: true, status: { state: "waiting", message: null } } as const;
  expect(shownState({ ...device, status: { state: "off", message: null } }, false)).toBe("all-off");
  expect(shownState({ ...device, on: false, status: { state: "off", message: null } }, false)).toBe("off");
  expect(shownState(device, true)).toBe("waiting");
  // A hub without chosen lights does nothing, whether music plays or not
  for (const enabled of [true, false]) expect(shownState({ ...device, kind: "hue" }, enabled)).toBe("choose");
  expect(shownState({ ...device, kind: "hue", used: ["a"] }, true)).toBe("waiting");
});
