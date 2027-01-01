import { describe, expect, test } from "bun:test";
import { lightColors } from "../src/lib/lights/palette";
import { washColors } from "../src/lib/theme/appWash";
import { contrastRatio, hexLuminance } from "../src/lib/theme/contrast";
import { albumAccent } from "../src/lib/theme/dynamicColor";
import { type Oklch, oklchToRgb, paletteFromPixels, rgbToOklch } from "../src/lib/theme/palette";

const cover = (...parts: [number, number, number, number][]) =>
  parts.flatMap(([r, g, b, count]) => Array.from({ length: count }, () => [r, g, b, 255]).flat());
const gap = (a: number, b: number) => Math.abs(((a - b + 540) % 360) - 180);

describe("cover palette", () => {
  test("converts colors there and back", () => {
    for (const rgb of [[29, 185, 84], [250, 20, 60], [128, 128, 128]] as const) {
      oklchToRgb(rgbToOklch(...rgb)).forEach((v, i) => expect(Math.abs(v - rgb[i])).toBeLessThanOrEqual(1));
    }
  });

  test("keeps different colors apart instead of mixing them", () => {
    const { colors, mono } = paletteFromPixels(cover([230, 30, 40, 500], [30, 90, 230, 300], [30, 200, 90, 200]));
    expect(mono).toBe(false);
    for (const [a, b] of [[0, 1], [0, 2], [1, 2]]) expect(gap(colors[a].h, colors[b].h)).toBeGreaterThan(39);
  });

  test("a tiny logo doesn't tint the backdrop", () => {
    const { colors } = paletteFromPixels(cover([30, 90, 230, 1000], [230, 30, 40, 5]));
    const red = rgbToOklch(230, 30, 40).h;
    for (const color of colors) expect(gap(color.h, red)).toBeGreaterThan(40);
  });

  test("black-and-white covers get silver, also with a speck of color", () => {
    const { colors, mono } = paletteFromPixels(cover([20, 20, 20, 500], [240, 240, 240, 500], [230, 30, 40, 3]));
    expect(mono).toBe(true);
    for (const color of colors) expect(color.c).toBeLessThan(0.02);
  });

  test("works for one color, black and nothing at all", () => {
    for (const pixels of [cover([240, 120, 20, 100]), cover([0, 0, 0, 100]), []]) {
      for (const { l, c, h } of paletteFromPixels(pixels).colors) expect([l, c, h].every(Number.isFinite)).toBe(true);
    }
  });
});

const luminance = (color: Oklch) => hexLuminance(`#${oklchToRgb(color).map((v) => v.toString(16).padStart(2, "0")).join("")}`);

test("an album's accent can be read on the album's colors behind light pages, and keeps its hue", () => {
  for (const dark of [false, true]) {
    for (let h = 0; h < 360; h += 15) {
      for (const [l, c] of [[0.3, 0.05], [0.5, 0.2], [0.75, 0.28], [0.9, 0.1]]) {
        const accent = albumAccent({ l, c, h }, dark);
        const color = { l, c, h };
        for (const wash of dark ? [] : washColors({ colors: [color, color, color] }, false)) expect(contrastRatio(luminance(accent), luminance(wash))).toBeGreaterThanOrEqual(4.4);
        // Orange used to turn red, because screens can't show it that strong and dark
        expect(Math.abs(((rgbToOklch(...oklchToRgb(accent)).h - h + 540) % 360) - 180)).toBeLessThan(8);
      }
    }
  }
});

test("the part of a cover that's see-through has no color", () => {
  const logo = [...Array(50)].flatMap(() => [230, 30, 40, 255]);
  const clear = [...Array(950)].flatMap(() => [20, 60, 230, 0]);
  expect(paletteFromPixels([...logo, ...clear])).toEqual(paletteFromPixels(logo));
  expect(lightColors([...logo, ...clear])).toEqual(lightColors(logo));
});
