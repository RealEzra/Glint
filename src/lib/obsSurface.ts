/** The surface of the stream overlay for the previews in Glint. obs.html has the same one in CSS, and tests/obs.test.ts compares them. */
import type { CSSProperties } from "react";
import type { ObsLayout, ObsTheme } from "@/store/appStore";

export interface OverlayLook {
  layout: ObsLayout | "requests";
  theme: ObsTheme;
  opacity: number;
  radius: number;
  accent: string;
  glow: boolean;
}

/** Material cards were made for the Material surface, and get it unless another one was chosen. */
export const surfaceTheme = (layout: OverlayLook["layout"], theme: ObsTheme): ObsTheme => (layout === "material-card" && theme === "glass" ? "material" : theme);

/** The slim layouts are rounder, so they're close to a pill with the usual radius. */
export const surfaceRadius = (layout: OverlayLook["layout"], radius: number) => (layout === "compact" || layout === "ticker" ? Math.round(radius * 1.4) : radius);

const BLUR = { backdropFilter: "blur(20px) saturate(160%)", WebkitBackdropFilter: "blur(20px) saturate(160%)" };
const SHADOW = "0 14px 36px rgba(0,0,0,0.45)";

export function overlaySurfaceStyle({ layout, theme, opacity, radius, accent, glow }: OverlayLook): CSSProperties {
  const a = Math.max(0, Math.min(1, opacity));
  const op = (times: number, plus = 0) => Math.min(1, a * times + plus).toFixed(3);
  const r = surfaceRadius(layout, radius);
  const mixed = (percent: number) => `color-mix(in srgb, ${accent} ${percent}%, transparent)`;
  const shadow = (...parts: string[]) => [...parts, ...(glow ? [`0 0 28px ${mixed(22)}`] : [])].join(", ") || "none";
  switch (surfaceTheme(layout, theme)) {
    case "light":
      return {
        ...BLUR,
        background: `linear-gradient(135deg, rgba(255,255,255,${op(0.94)}), rgba(242,244,248,${op(0.86)}))`,
        border: "1px solid rgba(15,23,42,0.14)",
        borderRadius: `${r}px`,
        color: "#111318",
        boxShadow: shadow("0 14px 36px rgba(15,23,42,0.18)"),
      };
    case "material":
      return {
        ...BLUR,
        background: `rgba(24,28,26,${op(1)})`,
        border: `1px solid ${mixed(27)}`,
        borderRadius: `${Math.max(r, 22)}px`,
        color: "#ffffff",
        boxShadow: shadow(SHADOW, `inset 0 0 0 999px ${mixed(9)}`),
      };
    case "liquid":
      return {
        ...BLUR,
        background: `linear-gradient(145deg, rgba(255,255,255,${op(0.3)}), rgba(255,255,255,${op(0.1)}))`,
        border: "1px solid rgba(255,255,255,0.38)",
        borderRadius: `${Math.max(r, 24)}px`,
        color: "#ffffff",
        boxShadow: shadow("0 16px 40px rgba(0,0,0,0.36)", "inset 0 1.5px 1px rgba(255,255,255,0.55)"),
        // So see-through that light text gets lost on a bright game
        textShadow: "0 1px 3px rgba(0,0,0,0.55)",
      };
    case "hardware":
      return {
        ...BLUR,
        background: `rgba(26,28,32,${op(1, 0.08)})`,
        border: "1px solid rgba(255,255,255,0.16)",
        borderRadius: `${Math.min(r, 10)}px`,
        color: "#ffffff",
        boxShadow: shadow("0 3px 0 rgba(0,0,0,0.5)", "inset 0 1px 0 rgba(255,255,255,0.09)"),
      };
    case "brutalist":
      return {
        ...BLUR,
        background: `rgba(20,20,24,${op(1, 0.12)})`,
        border: "2.5px solid #f4f1e6",
        borderRadius: `${Math.min(r, 10)}px`,
        color: "#ffffff",
        // A hard edge in the accent color takes the place of the glow
        boxShadow: `5px 5px 0 ${accent}`,
      };
    case "hifi":
      return {
        ...BLUR,
        background: `repeating-linear-gradient(0deg, rgba(255,255,255,0.02) 0 1px, transparent 1px 3px), linear-gradient(180deg, rgba(22,26,32,${op(1, 0.08)}), rgba(10,12,16,${op(1, 0.12)}))`,
        border: `1px solid ${mixed(40)}`,
        borderRadius: `${Math.min(r, 8)}px`,
        color: "#ffffff",
        boxShadow: shadow(SHADOW),
      };
    case "swiss":
      return {
        ...BLUR,
        background: `rgba(8,8,10,${op(1, 0.08)})`,
        border: "1px solid rgba(255,255,255,0.22)",
        borderRadius: `${Math.min(r, 4)}px`,
        color: "#ffffff",
        boxShadow: shadow(),
      };
    default:
      return {
        ...BLUR,
        background: `linear-gradient(135deg, rgba(22,22,30,${op(1)}), rgba(12,12,18,${op(0.82)}))`,
        border: "1px solid rgba(255,255,255,0.16)",
        borderRadius: `${r}px`,
        color: "#ffffff",
        boxShadow: shadow(SHADOW),
      };
  }
}
