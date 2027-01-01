/** Text colors that stay readable on a colored button (WCAG AA, 4.5:1). */

const DARK_TEXT_LUMINANCE = 0.001;
const LIGHT_TEXT_LUMINANCE = 1;

const fromLinear = (r: number, g: number, b: number) => {
  const clamp = (n: number) => Math.max(0, Math.min(1, n));
  return 0.2126 * clamp(r) + 0.7152 * clamp(g) + 0.0722 * clamp(b);
};

export function hexLuminance(hex: string): number {
  const channel = (at: number) => {
    const v = parseInt(hex.replace("#", "").slice(at, at + 2), 16) / 255;
    return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
  };
  return fromLinear(channel(0), channel(2), channel(4));
}

export function oklchLuminance(l: number, c: number, h: number): number {
  const a = c * Math.cos((h * Math.PI) / 180);
  const b = c * Math.sin((h * Math.PI) / 180);
  const L = (l + 0.3963377774 * a + 0.2158037573 * b) ** 3;
  const M = (l - 0.1055613458 * a - 0.0638541728 * b) ** 3;
  const S = (l - 0.0894841775 * a - 1.291485548 * b) ** 3;
  return fromLinear(
    4.0767416621 * L - 3.3077115913 * M + 0.2309699292 * S,
    -1.2684380046 * L + 2.6097574011 * M - 0.3413193965 * S,
    -0.0041960863 * L - 0.7034186147 * M + 1.707614701 * S
  );
}

export const contrastRatio = (a: number, b: number) => (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);

/** Whether dark text is easier to read than light text on a color this bright. */
export const wantsDarkText = (luminance: number) =>
  contrastRatio(luminance, DARK_TEXT_LUMINANCE) >= contrastRatio(luminance, LIGHT_TEXT_LUMINANCE);

/** The text color for a button filled with an `oklch(l c h)` color. */
export function textOnOklch(l: number, c: number, h: number): string {
  return wantsDarkText(oklchLuminance(l, c, h)) ? `oklch(0.1 0.01 ${h.toFixed(1)})` : "oklch(1 0 0)";
}

/** The same for one written as CSS, such as the accent presets. */
export function textOnCss(color: string): string {
  const [l, c, h] = color.match(/[\d.]+/g)?.map(Number) ?? [];
  return textOnOklch(l ?? 0, c ?? 0, h ?? 0);
}
