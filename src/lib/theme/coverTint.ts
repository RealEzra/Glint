import { contrastRatio, oklchLuminance, textOnOklch } from "@/lib/theme/contrast";
import { ensureSurfaceContrast } from "@/lib/theme/dynamicColor";
import { type CoverPalette, type Oklch, showable } from "@/lib/theme/palette";

/** How light the wash behind the header is. Fixed, so text on it can be read with any cover. */
const WASH_L = { dark: 0.29, light: 0.91 };
const READABLE = 4.5;

const clamp = (v: number, min: number, max: number) => Math.max(min, Math.min(max, v));
const css = ({ l, c, h }: Oklch) => `oklch(${l.toFixed(3)} ${c.toFixed(3)} ${h.toFixed(1)})`;
const luminance = ({ l, c, h }: Oklch) => oklchLuminance(l, c, h);

export interface CoverTint {
  primary: Oklch;
  wash: [Oklch, Oklch];
  soft: Oklch;
  muted: Oklch;
}

/** The colors for an album, artist or playlist page, from its own cover. */
export function coverTint({ main, colors, mono }: CoverPalette, isDark: boolean): CoverTint {
  const wash = (color: Oklch): Oklch => ({
    l: isDark ? WASH_L.dark : WASH_L.light,
    c: mono ? 0.008 : isDark ? clamp(color.c * 0.55, 0.04, 0.1) : clamp(color.c * 0.4, 0.03, 0.065),
    h: color.h,
  });
  const washes: [Oklch, Oklch] = [wash(colors[0]), wash(colors[1])];

  const c = mono ? 0.012 : clamp(main.c * 1.12, 0.09, isDark ? 0.25 : 0.22);
  const start = isDark
    ? clamp(main.l < 0.55 ? main.l + 0.22 : main.l, mono ? 0.8 : 0.62, 0.86)
    : clamp(main.l > 0.6 ? main.l - 0.2 : main.l, 0.34, mono ? 0.42 : 0.58);
  const primary = showable({ l: ensureSurfaceContrast(start, c, main.h, isDark), c, h: main.h });
  // The wash is closer to the text's own color than the plain page is
  const readable = () => washes.every((w) => contrastRatio(luminance(primary), luminance(w)) >= READABLE);
  while (!readable() && primary.l > 0.2 && primary.l < 0.95) primary.l += isDark ? 0.01 : -0.01;

  const tone = (l: number, most: number): Oklch => ({ l, c: mono ? 0.008 : Math.min(most, main.c * 0.5), h: main.h });
  return {
    primary,
    wash: washes,
    soft: isDark ? tone(0.38, 0.075) : tone(0.84, 0.06),
    muted: isDark ? tone(0.78, 0.025) : tone(0.42, 0.03),
  };
}

/** The same as CSS variables for the element around the page. */
export function tintVars({ primary, wash, soft, muted }: CoverTint, isDark: boolean): Record<string, string> {
  return {
    "--primary": css(primary),
    "--primary-foreground": textOnOklch(primary.l, primary.c, primary.h),
    "--ring": css(primary),
    "--secondary": css(soft),
    "--secondary-foreground": isDark ? "oklch(0.98 0 0)" : "oklch(0.18 0 0)",
    "--muted-foreground": css(muted),
    "--wash-1": css(wash[0]),
    "--wash-2": css(wash[1]),
  };
}
