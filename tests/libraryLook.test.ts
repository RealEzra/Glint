import { describe, expect, test } from "bun:test";
import { edgeScrollSpeed } from "../src/lib/edgeScroll";
import { contrastRatio, oklchLuminance } from "../src/lib/theme/contrast";
import { coverTint, tintVars } from "../src/lib/theme/coverTint";
import { type CoverPalette, type Oklch, oklchToRgb, paletteFromPixels } from "../src/lib/theme/palette";

const light = ({ l, c, h }: Oklch) => oklchLuminance(l, c, h);
const plain = (color: [number, number, number]) => paletteFromPixels(Array.from({ length: 64 }, () => [...color, 255]).flat());
const read = (css: string): Oklch => {
  const [l, c, h] = css.match(/[\d.]+/g)!.map(Number);
  return { l, c, h };
};

describe("colors of a cover's own page", () => {
  test("text stays readable for every hue, light and dark covers, in both themes", () => {
    const covers: CoverPalette[] = [plain([20, 20, 20]), plain([245, 245, 245]), plain([128, 128, 128])];
    for (let h = 0; h < 360; h += 12) {
      for (const l of [0.2, 0.4, 0.6, 0.8, 0.92]) for (const c of [0.05, 0.14, 0.3]) covers.push(plain(oklchToRgb({ l, c, h })));
    }
    for (const palette of covers) {
      for (const isDark of [true, false]) {
        const tint = coverTint(palette, isDark);
        const vars = tintVars(tint, isDark);
        for (const wash of tint.wash) {
          expect(contrastRatio(light(tint.primary), light(wash))).toBeGreaterThanOrEqual(4.5);
          expect(contrastRatio(light(tint.muted), light(wash))).toBeGreaterThanOrEqual(4.5);
        }
        expect(contrastRatio(light(read(vars["--primary-foreground"])), light(tint.primary))).toBeGreaterThanOrEqual(4.5);
        expect(contrastRatio(light(read(vars["--secondary-foreground"])), light(tint.soft))).toBeGreaterThanOrEqual(4.5);
      }
    }
  });

  test("black-and-white covers get silver", () => {
    const { primary, wash } = coverTint(plain([30, 30, 30]), true);
    for (const color of [primary, ...wash]) expect(color.c).toBeLessThan(0.02);
    expect(primary.l).toBeGreaterThan(0.75);
  });
});

describe("scrolling while dragging", () => {
  test("only near the edges, and faster closer to them", () => {
    expect(edgeScrollSpeed(300, 0, 600)).toBe(0);
    expect(edgeScrollSpeed(580, 0, 600)).toBeGreaterThan(edgeScrollSpeed(560, 0, 600));
    expect(edgeScrollSpeed(20, 0, 600)).toBeLessThan(0);
  });

  test("doesn't get faster outside the list", () => {
    expect(edgeScrollSpeed(5000, 0, 600)).toBe(edgeScrollSpeed(600, 0, 600));
  });

  test("a short list still has a calm middle", () => {
    expect(edgeScrollSpeed(50, 0, 100)).toBe(0);
  });
});
