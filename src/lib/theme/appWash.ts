import type { CoverPalette, Oklch } from "@/lib/theme/palette";
import type { UiStyle } from "@/store/appStore";

/**
 * Themes that are about see-through or tinted surfaces get the album's color behind the whole window. The others are
 * flat on purpose: paper, ink, molded plastic and brushed metal keep their own color whatever plays.
 */
const TINTED: Record<UiStyle, boolean> = {
  material: true,
  glass: true,
  liquid: true,
  fluent: true,
  classic: true,
  hardware: false,
  brutalist: false,
  neumorphic: false,
  hifi: false,
  swiss: false,
};

export const showsAlbumWash = (style: UiStyle): boolean => TINTED[style];

/** As bright as the colors get in the dark, and as dark as they get in the light, so gray text on them stays readable. */
const DARK = [0.265, 0.245, 0.225];
const LIGHT = [0.905, 0.925, 0.94];

/** The cover's three colors, made quiet enough to put text on. */
export function washColors(palette: Pick<CoverPalette, "colors">, dark: boolean): [Oklch, Oklch, Oklch] {
  return palette.colors.map(({ c, h }, i) => ({
    l: (dark ? DARK : LIGHT)[i],
    c: dark ? Math.min(0.09, c * 0.6) : Math.min(0.055, c * 0.35),
    h,
  })) as [Oklch, Oklch, Oklch];
}
