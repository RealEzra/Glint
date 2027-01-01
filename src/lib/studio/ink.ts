import { oklchToRgb, rgbToOklch } from "@/lib/theme/palette";

export type Rgb = [number, number, number];

/** The colors of the Studio's screens. They're dark in both themes, like on real gear, and glow in the app's color. */
export const ink: { glow: Rgb; bright: Rgb; hot: Rgb } = { glow: [120, 220, 160], bright: [220, 255, 235], hot: [255, 184, 77] };

export const tint = ([r, g, b]: Rgb, alpha = 1) => `rgba(${r}, ${g}, ${b}, ${alpha})`;

const pixel = typeof document === "undefined" ? null : Object.assign(document.createElement("canvas"), { width: 1, height: 1 }).getContext("2d", { willReadFrequently: true });

function readColor(css: string): Rgb | null {
  if (!pixel || !css) return null;
  pixel.fillStyle = "#6c9";
  // An old webview that doesn't know the color keeps the one above
  pixel.fillStyle = css;
  pixel.fillRect(0, 0, 1, 1);
  const [r, g, b] = pixel.getImageData(0, 0, 1, 1).data;
  return [r, g, b];
}

function mix(root: HTMLElement) {
  const primary = readColor(getComputedStyle(document.documentElement).getPropertyValue("--primary").trim());
  if (!primary) return;
  const { c, h } = rgbToOklch(...primary);
  ink.glow = oklchToRgb({ l: 0.8, c: Math.min(0.16, c), h });
  ink.bright = oklchToRgb({ l: 0.95, c: Math.min(0.05, c), h });
  // Amber, unless the glow already is
  ink.hot = oklchToRgb({ l: 0.82, c: 0.14, h: c > 0.04 && Math.abs(((h - 75 + 540) % 360) - 180) < 45 ? 210 : 75 });
  for (const name of ["glow", "bright", "hot"] as const) root.style.setProperty(`--studio-${name}`, tint(ink[name]));
}

/** Keeps the colors in step with the app's. Party mode changes them all the time, so not more than four times a second. */
export function followColors(root: HTMLElement): () => void {
  let timer = 0;
  mix(root);
  const observer = new MutationObserver(() => {
    timer ||= window.setTimeout(() => {
      timer = 0;
      mix(root);
    }, 250);
  });
  observer.observe(document.documentElement, { attributes: true, attributeFilter: ["style", "class", "data-style"] });
  return () => {
    observer.disconnect();
    window.clearTimeout(timer);
  };
}
