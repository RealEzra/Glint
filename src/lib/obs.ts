/** The stream overlay's settings, its link, and saved presets. The overlay itself is src-tauri/src/obs.html. */
import type { AppPrefs } from "@/store/appStore";

export const OBS_CHANGE_SECONDS = { min: 3, max: 30, usual: 8 };

export const OBS_DEFAULTS = {
  obsLayout: "glass-pill",
  obsTheme: "glass",
  obsFont: "system",
  obsAnimation: "slide-up",
  obsAutoHide: true,
  obsChangeOnly: false,
  obsChangeSeconds: OBS_CHANGE_SECONDS.usual,
  obsShowLyrics: true,
  obsShowEq: true,
  obsShowProgress: true,
  obsShowAlbum: false,
  obsShowTimestamps: false,
  obsShowCover: true,
  obsFlip: false,
  obsGlow: true,
  obsScale: 1,
  obsOpacity: 0.84,
  obsRadius: 20,
  obsAccentOverride: "",
  obsAlign: "left",
  obsBeat: false,
} satisfies Partial<AppPrefs>;

type ObsKey = keyof typeof OBS_DEFAULTS;
export type ObsConfig = Pick<AppPrefs, ObsKey>;

export interface ObsPreset {
  id: string;
  name: string;
  config: ObsConfig;
}

const KEYS = Object.keys(OBS_DEFAULTS) as ObsKey[];
const HEX = /^#[0-9a-fA-F]{6}$/;

const CHOICES: Partial<Record<ObsKey, readonly string[]>> = {
  obsLayout: ["glass-pill", "material-card", "vinyl", "compact", "lyrics-bar", "ticker", "poster", "minimal"],
  obsTheme: ["glass", "material", "liquid", "hardware", "brutalist", "hifi", "swiss", "light"],
  obsFont: ["system", "mono", "serif", "display"],
  obsAnimation: ["slide-up", "slide-left", "fade", "pop"],
  obsAlign: ["left", "center", "right"],
};
const RANGES: Partial<Record<ObsKey, readonly [number, number]>> = {
  obsChangeSeconds: [OBS_CHANGE_SECONDS.min, OBS_CHANGE_SECONDS.max],
  obsScale: [0.7, 2],
  obsOpacity: [0, 1],
  obsRadius: [0, 36],
};

/** Only the overlay's settings, with the usual ones for anything missing or wrong. */
export function readObsConfig(saved: unknown): ObsConfig {
  const from = (saved ?? {}) as Record<string, unknown>;
  const entries = KEYS.map((key) => {
    const [value, usual, range] = [from[key], OBS_DEFAULTS[key], RANGES[key]];
    if (typeof value !== typeof usual || Number.isNaN(value)) return [key, usual];
    if (range) return [key, Math.max(range[0], Math.min(range[1], value as number))];
    if (key === "obsAccentOverride") return [key, HEX.test(value as string) ? value : ""];
    if (CHOICES[key] && !CHOICES[key].includes(value as string)) return [key, usual];
    return [key, value];
  });
  return Object.fromEntries(entries) as ObsConfig;
}

export function readObsPresets(saved: unknown): ObsPreset[] {
  if (!Array.isArray(saved)) return [];
  const ids = new Set<string>();
  return saved.flatMap((p: Partial<ObsPreset> | null) => {
    const name = typeof p?.name === "string" ? p.name.trim() : "";
    if (typeof p?.id !== "string" || !p.id || !name || ids.has(p.id)) return [];
    ids.add(p.id);
    return [{ id: p.id, name, config: readObsConfig(p.config) }];
  });
}

/** Restoring a backup brings presets back without deleting newer ones. */
export function mergeObsPresets(current: ObsPreset[], saved: ObsPreset[]): ObsPreset[] {
  const theirs = new Map(saved.map((p) => [p.id, p]));
  const known = new Set(current.map((p) => p.id));
  return [...current.map((p) => theirs.get(p.id) ?? p), ...saved.filter((p) => !known.has(p.id))];
}

export const sameObsConfig = (a: ObsConfig, b: ObsConfig) => KEYS.every((key) => a[key] === b[key]);

export const LAYOUT_LABELS: Record<ObsConfig["obsLayout"], string> = {
  "glass-pill": "Glass pill",
  "material-card": "Material card",
  vinyl: "Spinning vinyl",
  compact: "Compact badge",
  "lyrics-bar": "Karaoke lyrics",
  ticker: "Stream ticker",
  poster: "Album poster",
  minimal: "Minimal text",
};

export const THEME_LABELS: Record<ObsConfig["obsTheme"], string> = {
  glass: "Glass",
  material: "Material",
  liquid: "Liquid",
  hardware: "Hardware",
  brutalist: "Brutalist",
  hifi: "Hi-Fi",
  swiss: "Swiss",
  light: "Light",
};

const FONT_LABELS: Record<ObsConfig["obsFont"], string> = {
  system: "Sans",
  mono: "Mono",
  serif: "Serif",
  display: "Display",
};

const ANIM_LABELS: Record<ObsConfig["obsAnimation"], string> = {
  "slide-up": "Slide up",
  "slide-left": "Slide in",
  fade: "Fade",
  pop: "Pop",
};

const DIFF_LABELS: Record<ObsKey, string> = {
  obsLayout: "Layout",
  obsTheme: "Theme",
  obsFont: "Font",
  obsAnimation: "Animation",
  obsAutoHide: "Auto-hide",
  obsChangeOnly: "Song-change only",
  obsChangeSeconds: "Show duration",
  obsShowLyrics: "Lyrics",
  obsShowEq: "EQ bars",
  obsShowProgress: "Progress",
  obsShowAlbum: "Album",
  obsShowTimestamps: "Timestamps",
  obsShowCover: "Cover art",
  obsFlip: "Flip right",
  obsGlow: "Glow",
  obsScale: "Scale",
  obsOpacity: "Opacity",
  obsRadius: "Radius",
  obsAccentOverride: "Accent",
  obsAlign: "Align",
  obsBeat: "Pulse",
};

function formatObsValue<K extends ObsKey>(key: K, value: ObsConfig[K]): string {
  switch (key) {
    case "obsLayout":
      return LAYOUT_LABELS[value as ObsConfig["obsLayout"]] ?? String(value);
    case "obsTheme":
      return THEME_LABELS[value as ObsConfig["obsTheme"]] ?? String(value);
    case "obsFont":
      return FONT_LABELS[value as ObsConfig["obsFont"]] ?? String(value);
    case "obsAnimation":
      return ANIM_LABELS[value as ObsConfig["obsAnimation"]] ?? String(value);
    case "obsScale":
    case "obsOpacity":
      return `${Math.round((value as number) * 100)}%`;
    case "obsRadius":
      return `${value}px`;
    case "obsChangeSeconds":
      return `${value}s`;
    case "obsAccentOverride":
      return (value as string) || "Auto";
    case "obsAlign":
      return String(value).charAt(0).toUpperCase() + String(value).slice(1);
    default:
      return typeof value === "boolean" ? (value ? "On" : "Off") : String(value);
  }
}

export interface ObsConfigDiff {
  key: ObsKey;
  label: string;
  from: string;
  to: string;
}

/** Lists every overlay setting that differs between a saved preset and the current look. */
export function diffObsConfig(base: ObsConfig, current: ObsConfig): ObsConfigDiff[] {
  const diffs: ObsConfigDiff[] = [];
  for (const key of KEYS) {
    if (base[key] !== current[key]) {
      diffs.push({
        key,
        label: DIFF_LABELS[key],
        from: formatObsValue(key, base[key]),
        to: formatObsValue(key, current[key]),
      });
    }
  }
  return diffs;
}

/**
 * Which preset someone is working on. It stays while its look is changed, until the look is that of another preset.
 * Two presets can look the same, so one that still fits is kept.
 */
export function presetInUse(presets: ObsPreset[], current: ObsConfig, activeId: string | null): string | null {
  const fitting = presets.filter((p) => sameObsConfig(p.config, current));
  return fitting.some((p) => p.id === activeId) ? activeId : fitting[0]?.id ?? activeId;
}

/** Short human-readable summary of a preset's look. */
export function summarizeObsConfig(c: ObsConfig): string {
  const parts = [LAYOUT_LABELS[c.obsLayout] ?? c.obsLayout, THEME_LABELS[c.obsTheme] ?? c.obsTheme];
  if (Math.round(c.obsScale * 100) !== 100) parts.push(`${Math.round(c.obsScale * 100)}%`);
  if (c.obsBeat) parts.push("Pulse");
  return parts.join(" · ");
}

export const findObsPreset = (presets: ObsPreset[], name: string) =>
  presets.find((p) => p.name.toLowerCase() === name.trim().toLowerCase());

/** The look that isn't a preset: the one the Stream overlay page shows. */
export const CURRENT_LOOK = "current";

/**
 * What goes after /obs? in the overlay's link. Only a name, so the overlay in OBS follows changes to that look.
 * Older links have the look itself, and keep it.
 */
export const lookLink = (id: string = CURRENT_LOOK, view?: "requests") => `look=${encodeURIComponent(id)}${view ? `&view=${view}` : ""}`;

/** Every look by its name as the link writes it, for the server. */
export function overlayLooks(prefs: ObsConfig & Pick<AppPrefs, "coverShape"> & { obsPresets: ObsPreset[] }): Record<string, string> {
  // Covers have the same shape everywhere in Glint, so it isn't part of a preset
  const look = (config: ObsConfig) => `${obsParams(config)}&shape=${prefs.coverShape}`;
  const looks = prefs.obsPresets.map((p) => [encodeURIComponent(p.id), look(p.config)]);
  return Object.fromEntries([...looks, [CURRENT_LOOK, look(readObsConfig(prefs))]]);
}

/** How much room each overlay needs in OBS at 100%, with some to spare for its shadow. */
const ROOM: Record<ObsConfig["obsLayout"] | "requests", readonly [number, number]> = {
  "glass-pill": [580, 150],
  "material-card": [580, 150],
  vinyl: [580, 155],
  compact: [420, 100],
  "lyrics-bar": [740, 180],
  ticker: [680, 84],
  poster: [320, 410],
  minimal: [580, 140],
  requests: [440, 340],
};

/** The width an overlay needs at this size. */
export const overlayWidth = (layout: keyof typeof ROOM, scale: number): number => ROOM[layout][0] * scale;

/** The width and height to enter in OBS. A page that's too small there cuts off the overlay. */
export const overlaySize = (layout: keyof typeof ROOM, scale: number): string =>
  // Rounded first, or 580 × 1.1 would become 639
  ROOM[layout].map((px) => Math.ceil(Number((px * scale).toFixed(3)))).join(" × ");

/** A look as the page reads it. */
export function obsParams(c: ObsConfig): URLSearchParams {
  const flag = (on: boolean) => (on ? "1" : "0");
  const params = new URLSearchParams({
    layout: c.obsLayout,
    theme: c.obsTheme,
    font: c.obsFont,
    anim: c.obsAnimation,
    autohide: flag(c.obsAutoHide),
    lyrics: flag(c.obsShowLyrics),
    eq: flag(c.obsShowEq),
    progress: flag(c.obsShowProgress),
    album: flag(c.obsShowAlbum),
    time: flag(c.obsShowTimestamps),
    cover: flag(c.obsShowCover),
    flip: flag(c.obsFlip),
    glow: flag(c.obsGlow),
    scale: c.obsScale.toFixed(2),
    opacity: c.obsOpacity.toFixed(2),
    radius: String(c.obsRadius),
    align: c.obsAlign,
  });
  if (HEX.test(c.obsAccentOverride)) params.set("accent", c.obsAccentOverride);
  if (c.obsChangeOnly) params.set("change", String(c.obsChangeSeconds));
  if (c.obsBeat) params.set("beat", "1");
  return params;
}

// obs.html has copies of these three, since it's a page of its own. tests/obs.test.ts checks that they agree.

/**
 * The cover's color, lighter or darker until text in it can be read on the overlay.
 * Glint can't know what's behind the overlay, so this counts on the surface over a medium gray, where it's 4.5:1.
 * A clear one only has a shadow behind the text, so the color gets close to white there, like the title.
 */
export function readableAccent(hex: string, surface: "dark" | "light" | "clear"): string {
  const known = /^#[0-9a-f]{6}$/i.test(hex) ? hex : "#1db954";
  const [darken, enough] = { dark: [false, 0.27], light: [true, 0.13], clear: [false, 0.5] }[surface] as [boolean, number];
  const channels = [1, 3, 5].map((at) => parseInt(known.slice(at, at + 2), 16));
  for (let step = 0; ; step++) {
    const mixed = channels.map((c) => Math.round(c + ((darken ? 0 : 255) - c) * step * 0.05));
    const [r, g, b] = mixed.map((c) => (c / 255 <= 0.04045 ? c / 255 / 12.92 : ((c / 255 + 0.055) / 1.055) ** 2.4));
    const luminance = 0.2126 * r + 0.7152 * g + 0.0722 * b;
    if (step === 20 || (darken ? luminance <= enough : luminance >= enough)) return "#" + mixed.map((c) => c.toString(16).padStart(2, "0")).join("");
  }
}

export const overlaySurface = (theme: string, layout: string) =>
  theme === "liquid" || layout === "minimal" ? "clear" : theme === "light" ? "light" : "dark";

/** How long to show the overlay after each song change, from its link. 0 keeps it up. */
export function readChangeMs(value: string | null): number {
  const seconds = parseFloat(value || "0");
  return seconds > 0 ? Math.min(60, Math.max(1, seconds)) * 1000 : 0;
}

/**
 * Tells how many milliseconds the overlay may still show, each time it's asked.
 * A song's time starts when it could first be seen, so one picked while paused waits until it plays.
 * Pausing or losing the connection doesn't make the same song count as new.
 */
export function createSongPopup(changeMs: number): (song: string, visible: boolean, now: number) => number {
  let shown: string | null = null;
  let until = 0;
  return (song, visible, now) => {
    if (!visible) return 0;
    if (!changeMs) return Infinity;
    if (song !== shown) {
      shown = song;
      until = now + changeMs;
    }
    return Math.max(0, until - now);
  };
}
