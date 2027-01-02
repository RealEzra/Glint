import { expect, test } from "bun:test";
import { buildGlintLogoSvgString } from "../src/lib/logoSvg";

const ICONS = ["prism-play", "vinyl-glint", "sonic-prism", "radial-halo", "tactile-deck"] as const;
const background = (svg: string) => [...svg.match(/id="bg".*?<\/linearGradient>/s)![0].matchAll(/stop-color="#(\w{6})"/g)]
  .map(([, hex]) => [0, 2, 4].map((i) => parseInt(hex.slice(i, i + 2), 16)));

// Measured on Windows 11: a background of (35, 41, 56) fell back to the program's own icon, and (43, 49, 64) was shown
test("the desktop icon is never so dark that Windows leaves it out", () => {
  for (const icon of ICONS) {
    for (const color of ["#000000", "#1e3a8a", "#1d6b5f", "#1db954", "#ffffff", "oops"]) {
      const [top, bottom] = background(buildGlintLogoSvgString(icon, color, true));
      expect(Math.min(...top)).toBeGreaterThan(60);
      expect(Math.min(...bottom)).toBeGreaterThan(42);
    }
  }
});

test("its background follows the music, and the icon elsewhere stays dark", () => {
  for (const icon of ICONS) {
    expect(background(buildGlintLogoSvgString(icon, "#ff3b30", true))).not.toEqual(background(buildGlintLogoSvgString(icon, "#1db954", true)));
    expect(Math.max(...background(buildGlintLogoSvgString(icon, "#ffffff")).flat())).toBeLessThan(0x30);
  }
});
