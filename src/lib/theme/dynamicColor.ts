import { contrastRatio, oklchLuminance, textOnOklch } from "@/lib/theme/contrast";
import { washColors } from "@/lib/theme/appWash";
import { coverPalette, type Oklch, oklchToRgb, rgbToOklch, showable } from "@/lib/theme/palette";
import { rememberAccent } from "@/lib/theme/startLook";

export interface ExtractedOklch {
  l: number;
  c: number;
  h: number;
  hex: string;
}

/** The cover's strongest color, or a gray for black-and-white covers. */
export async function extractDominantColor(url: string): Promise<ExtractedOklch | null> {
  const palette = await coverPalette(url);
  if (!palette) return null;
  const { main, mono } = palette;
  const hex = mono ? "#a1a1aa" : `#${oklchToRgb(main).map((v) => v.toString(16).padStart(2, "0")).join("")}`;
  return { ...main, hex };
}

let activeColorRaf = 0;
let currentAppliedOklch: { l: number; c: number; h: number } | null = null;

const LIGHT_SURFACE_LUMINANCE = oklchLuminance(0.97, 0, 0);
const DARK_SURFACE_LUMINANCE = oklchLuminance(0.17, 0, 0);
const MIN_SURFACE_CONTRAST = 4.5;
/** The darkest that the album's colors behind the pages get in light mode, which is a red. */
const RED = { l: 0.5, c: 0.2, h: 15 };
const [WASH] = washColors({ colors: [RED, RED, RED] }, false);
const LIGHT_WASH_LUMINANCE = oklchLuminance(WASH.l, WASH.c, WASH.h);

/** Adjusts OKLCH lightness so `--primary` stays WCAG AA readable as text on `--card`/`--background`. */
export function ensureSurfaceContrast(l: number, c: number, h: number, isDark: boolean): number {
  const surfaceLum = isDark ? DARK_SURFACE_LUMINANCE : LIGHT_SURFACE_LUMINANCE;
  let adjusted = l;
  const step = isDark ? 0.015 : -0.015;
  for (let i = 0; i < 40; i++) {
    if (contrastRatio(oklchLuminance(adjusted, c, h), surfaceLum) >= MIN_SURFACE_CONTRAST) {
      return adjusted;
    }
    adjusted += step;
    if (adjusted <= 0.22 || adjusted >= 0.92) break;
  }
  return Math.max(0.22, Math.min(0.92, adjusted));
}

function prefersReducedMotion(): boolean {
  if (typeof document !== "undefined" && document.documentElement.dataset.reduceMotion === "true") {
    return true;
  }
  if (typeof window !== "undefined" && typeof window.matchMedia === "function") {
    return window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  }
  return false;
}

function lerpHue(from: number, to: number, t: number): number {
  const diff = ((((to - from) % 360) + 540) % 360) - 180;
  return (((from + diff * t) % 360) + 360) % 360;
}

function parseColorToOklch(color: string): { l: number; c: number; h: number } | null {
  const trimmed = color.trim();
  const oklchMatch = trimmed.match(/^oklch\(\s*([\d.]+)(%?)\s+([\d.]+)\s+([\d.]+)/i);
  if (oklchMatch) {
    const rawL = Number(oklchMatch[1]);
    const l = oklchMatch[2] === "%" ? rawL / 100 : rawL;
    const c = Number(oklchMatch[3]);
    const h = Number(oklchMatch[4]);
    if (Number.isFinite(l) && Number.isFinite(c) && Number.isFinite(h)) {
      return { l, c, h: ((h % 360) + 360) % 360 };
    }
  }
  const hexMatch = trimmed.match(/^#([0-9a-f]{3}|[0-9a-f]{6})$/i);
  if (hexMatch) {
    const hex = hexMatch[1].length === 3
      ? hexMatch[1].split("").map((ch) => ch + ch).join("")
      : hexMatch[1];
    const r = parseInt(hex.slice(0, 2), 16);
    const g = parseInt(hex.slice(2, 4), 16);
    const b = parseInt(hex.slice(4, 6), 16);
    return rgbToOklch(r, g, b);
  }
  return null;
}

/** Every step styles the whole page again, which phones can't do for each frame of a song change. */
const changesAtOnce = typeof navigator !== "undefined" && /Android/i.test(navigator.userAgent);

function animateAccentOklch(targetL: number, targetC: number, targetH: number, durationMs = 650) {
  const root = document.documentElement;
  const writeVars = (l: number, c: number, h: number) => {
    const hStr = h.toFixed(1);
    root.style.setProperty("--accent-hue", hStr);
    root.style.setProperty("--primary", `oklch(${l.toFixed(3)} ${c.toFixed(3)} ${hStr})`);
    root.style.setProperty("--primary-foreground", textOnOklch(l, c, h));
    root.style.setProperty("--ring", `oklch(${l.toFixed(3)} ${c.toFixed(3)} ${hStr})`);
  };

  const wasAnimating = activeColorRaf !== 0;
  if (activeColorRaf) {
    window.cancelAnimationFrame(activeColorRaf);
    activeColorRaf = 0;
  }

  const start = wasAnimating
    ? currentAppliedOklch
    : parseColorToOklch(root.style.getPropertyValue("--primary")) ?? currentAppliedOklch;

  if (!start || durationMs === 0 || typeof window === "undefined" || changesAtOnce || prefersReducedMotion()) {
    delete root.dataset.recoloring;
    currentAppliedOklch = { l: targetL, c: targetC, h: targetH };
    writeVars(targetL, targetC, targetH);
    return;
  }

  const from = { ...start };
  const startTime = performance.now();

  // Buttons fade their own color changes too, which would make them lag behind everything else
  root.dataset.recoloring = "";

  const step = (now: number) => {
    const rawT = Math.min(1, (now - startTime) / durationMs);
    // Smooth cubic ease-out
    const eased = 1 - Math.pow(1 - rawT, 3);
    const l = from.l + (targetL - from.l) * eased;
    const c = from.c + (targetC - from.c) * eased;
    const h = lerpHue(from.h, targetH, eased);

    currentAppliedOklch = { l, c, h };
    writeVars(l, c, h);

    if (rawT < 1) {
      activeColorRaf = window.requestAnimationFrame(step);
    } else {
      activeColorRaf = 0;
      delete root.dataset.recoloring;
    }
  };

  activeColorRaf = window.requestAnimationFrame(step);
}

export function applyCustomAccentColor(
  color: string,
  options?: { isDark?: boolean; ensureContrast?: boolean; durationMs?: number }
) {
  const parsed = parseColorToOklch(color);
  if (!parsed) {
    const root = document.documentElement;
    root.style.setProperty("--primary", color);
    root.style.setProperty("--ring", color);
    return;
  }
  const targetL =
    options?.ensureContrast && options.isDark !== undefined
      ? ensureSurfaceContrast(parsed.l, parsed.c, parsed.h, options.isDark)
      : parsed.l;
  animateAccentOklch(targetL, parsed.c, parsed.h, options?.durationMs ?? 500);
}

/** The accent for an album's color. It can be read on cards, and in light mode on the album's colors behind the pages. In the dark that would turn red pink. */
export function albumAccent(color: Oklch, isDark: boolean): Oklch {
  const isNeutral = color.c < 0.025;
  const c = isNeutral ? 0.015 : Math.max(0.09, Math.min(isDark ? 0.25 : 0.22, color.c * 1.12));
  const baseL = isDark
    ? Math.max(0.62, Math.min(0.82, color.l < 0.55 ? color.l + 0.22 : color.l))
    : Math.max(0.42, Math.min(0.58, color.l > 0.6 ? color.l - 0.2 : color.l));
  const accent = showable({ l: ensureSurfaceContrast(baseL, c, color.h, isDark), c, h: color.h });
  while (!isDark && contrastRatio(oklchLuminance(accent.l, accent.c, accent.h), LIGHT_WASH_LUMINANCE) < MIN_SURFACE_CONTRAST && accent.l > 0.22) accent.l -= 0.01;
  return accent;
}

export function applyDynamicAlbumColor(color: ExtractedOklch, isDark: boolean, durationMs = 850) {
  const { l: targetL, c: targetC, h: targetH } = albumAccent(color, isDark);

  rememberAccent({
    dark: isDark,
    hue: targetH.toFixed(1),
    primary: `oklch(${targetL.toFixed(3)} ${targetC.toFixed(3)} ${targetH.toFixed(1)})`,
    text: textOnOklch(targetL, targetC, targetH),
    hex: color.hex,
  });
  animateAccentOklch(targetL, targetC, targetH, durationMs);
}
