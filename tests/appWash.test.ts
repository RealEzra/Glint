import { expect, test } from "bun:test";
import { showsAlbumWash, washColors } from "../src/lib/theme/appWash";
import { contrastRatio, oklchLuminance } from "../src/lib/theme/contrast";

test("gray text stays readable on the album's colors", () => {
  // The dimmest text on see-through themes: dark, and light with the darker gray from shell.css
  const darkText = oklchLuminance(0.66, 0.01, 260);
  const lightText = oklchLuminance(0.44, 0.01, 260);
  for (let h = 0; h < 360; h += 5) {
    for (const c of [0.05, 0.15, 0.24]) {
      const color = { l: 0.6, c, h };
      const palette = { colors: [color, color, color] as [typeof color, typeof color, typeof color] };
      for (const w of washColors(palette, true)) expect(contrastRatio(darkText, oklchLuminance(w.l, w.c, w.h))).toBeGreaterThanOrEqual(4.5);
      for (const w of washColors(palette, false)) expect(contrastRatio(lightText, oklchLuminance(w.l, w.c, w.h))).toBeGreaterThanOrEqual(4.5);
    }
  }
});

test("flat themes keep their own background", () => {
  expect((["material", "glass", "liquid", "fluent", "classic"] as const).every(showsAlbumWash)).toBe(true);
  expect((["swiss", "brutalist", "hardware", "neumorphic", "hifi"] as const).some(showsAlbumWash)).toBe(false);
});
