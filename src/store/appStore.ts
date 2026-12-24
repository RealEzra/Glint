import { invoke } from "@tauri-apps/api/core";
import { create } from "zustand";
import type { VisualizerFps } from "@/lib/audio/frameStats";
import type { EvenVolume } from "@/lib/local/replayGain";
import { FLAT, readGains, readSpeed } from "@/lib/local/sound";
import { readCrossfade } from "@/lib/local/transitions";
import type { MiniLayout, MiniOpacity } from "@/lib/miniWidget";
import { isMiniWindow, isTauriRuntime } from "@/lib/runtime";
import { DEFAULT_SHORTCUTS, readShortcuts, type ShortcutAction, type Shortcuts } from "@/lib/shortcuts";
import { hexLuminance, textOnCss, wantsDarkText } from "@/lib/theme/contrast";
import { SECTION_PREFS, type SettingsSection } from "@/lib/settingsSections";

export type SettingsTab = "appearance" | "player" | "lyrics" | "visualizer" | "system" | "soloist" | "obs" | "deskthing";

export type LibraryPage =
  | { kind: "songs" | "albums" | "artists" | "genres" | "playlists" }
  | { kind: "album" | "artist" | "genre"; key: string }
  /** A null ID means favorites. */
  | { kind: "playlist"; id: string | null };

export type RouteView =
  | { type: "home" }
  | { type: "obs" }
  | { type: "deskthing" }
  | { type: "lyrics" }
  | { type: "stats" }
  | { type: "library"; page?: LibraryPage }
  | { type: "settings"; tab?: SettingsTab };

export type AppIconId =
  | "prism-play"
  | "vinyl-glint"
  | "sonic-prism"
  | "radial-halo"
  | "tactile-deck";

export const APP_ICON_OPTIONS: { id: AppIconId; label: string }[] = [
  { id: "prism-play", label: "Prism Play" },
  { id: "vinyl-glint", label: "Vinyl Glint" },
  { id: "sonic-prism", label: "Sonic Prism" },
  { id: "radial-halo", label: "Radial Halo" },
  { id: "tactile-deck", label: "Tactile Deck" },
];

export type AccentPreset = "emerald" | "violet" | "rose" | "sky" | "amber" | "crimson";
export type UiStyle =
  | "classic"
  | "glass"
  | "material"
  | "hardware"
  | "brutalist"
  | "neumorphic"
  | "hifi"
  | "swiss"
  | "fluent"
  | "liquid";
export type RomanizedLyrics = "off" | "below" | "instead";
export type LyricsSize = "sm" | "md" | "lg";
export type GlassIntensity = "subtle" | "rich";
export type CoverShape = "rounded" | "square" | "squircle" | "circle" | "vinyl";
export type WidgetLayout = "classic-deck" | "split-karaoke" | "pill-player" | "big-art" | "vinyl-card";
export type BackgroundEffect =
  | "aurora"
  | "spectrum"
  | "wave"
  | "rings"
  | "embers"
  | "radial"
  | "starfield"
  | "matrix"
  | "orb"
  | "custom";

export interface BackgroundEffectOption {
  id: BackgroundEffect;
  label: string;
  desc: string;
}

export const BACKGROUND_EFFECT_OPTIONS: BackgroundEffectOption[] = [
  { id: "aurora", label: "Aurora", desc: "Soft album-tinted ambient glow" },
  { id: "spectrum", label: "Spectrum", desc: "Customizable 5-band frequency EQ" },
  { id: "wave", label: "Wave", desc: "Layered audio-reactive ribbons" },
  { id: "rings", label: "Rings", desc: "Beat-triggered concentric pulse rings" },
  { id: "embers", label: "Embers", desc: "Floating audio-reactive sparks" },
  { id: "radial", label: "Radial", desc: "360° circular spectrum halo" },
  { id: "starfield", label: "Starfield", desc: "3D warp stars accelerating on beats" },
  { id: "matrix", label: "Neon Grid", desc: "Synthwave perspective horizon grid" },
  { id: "orb", label: "Plasma Orb", desc: "Harmonic liquid morphing sphere" },
  { id: "custom", label: "Custom", desc: "Multi-layer user-built visualizers" },
];

export type VisualizerColorMode = "album" | "accent" | "rainbow" | "custom";

export interface VisualizerOptions {
  speed: number;
  intensity: number;
  density: number;
  glow: number;
  lineWidth: number;
  colorMode: VisualizerColorMode;
  customColors: [string, string, string];
}

export const DEFAULT_VISUALIZER_OPTIONS: VisualizerOptions = {
  speed: 1.0,
  intensity: 1.0,
  density: 1.0,
  glow: 1.0,
  lineWidth: 2.5,
  colorMode: "album",
  customColors: ["#1db954", "#8b5cf6", "#0ea5e9"],
};

export type CustomLayerType =
  | "bars"
  | "wave"
  | "radial"
  | "rings"
  | "particles"
  | "starfield"
  | "grid"
  | "orb";

export type CustomBandRange = "all" | "bass" | "mid" | "treble";

export interface CustomVisualizerLayer {
  id: string;
  type: CustomLayerType;
  enabled: boolean;
  bandRange: CustomBandRange;
  scale: number;
  speed: number;
  opacity: number;
  density: number;
  offsetY: number;
  colorIndex: 0 | 1 | 2;
  mirror: boolean;
}

export interface CustomVisualizerPreset {
  id: string;
  name: string;
  author?: string;
  backgroundFade: number;
  blendMode: "source-over" | "lighter" | "screen";
  useAlbumColors: boolean;
  palette: [string, string, string];
  layers: CustomVisualizerLayer[];
}

export const DEFAULT_CUSTOM_VISUALIZERS: CustomVisualizerPreset[] = [
  {
    id: "cyber-horizon",
    name: "Cyber Horizon",
    author: "Glint",
    backgroundFade: 0.78,
    blendMode: "lighter",
    useAlbumColors: false,
    palette: ["#ff2e93", "#00f0ff", "#a855f7"],
    layers: [
      {
        id: "l-grid",
        type: "grid",
        enabled: true,
        bandRange: "bass",
        scale: 1.0,
        speed: 1.1,
        opacity: 0.75,
        density: 18,
        offsetY: 0.08,
        colorIndex: 0,
        mirror: false,
      },
      {
        id: "l-radial",
        type: "radial",
        enabled: true,
        bandRange: "all",
        scale: 0.85,
        speed: 0.9,
        opacity: 0.85,
        density: 40,
        offsetY: -0.1,
        colorIndex: 1,
        mirror: true,
      },
      {
        id: "l-stars",
        type: "starfield",
        enabled: true,
        bandRange: "treble",
        scale: 1.0,
        speed: 1.2,
        opacity: 0.65,
        density: 44,
        offsetY: -0.15,
        colorIndex: 2,
        mirror: false,
      },
    ],
  },
  {
    id: "bass-pulse",
    name: "Bass Pulse",
    author: "Glint",
    backgroundFade: 0.65,
    blendMode: "screen",
    useAlbumColors: true,
    palette: ["#1db954", "#0ea5e9", "#f43f5e"],
    layers: [
      {
        id: "l-orb",
        type: "orb",
        enabled: true,
        bandRange: "bass",
        scale: 1.1,
        speed: 1.0,
        opacity: 0.8,
        density: 28,
        offsetY: 0,
        colorIndex: 0,
        mirror: false,
      },
      {
        id: "l-rings",
        type: "rings",
        enabled: true,
        bandRange: "bass",
        scale: 1.15,
        speed: 1.1,
        opacity: 0.7,
        density: 16,
        offsetY: 0,
        colorIndex: 1,
        mirror: false,
      },
      {
        id: "l-bars",
        type: "bars",
        enabled: true,
        bandRange: "mid",
        scale: 0.8,
        speed: 1.0,
        opacity: 0.65,
        density: 32,
        offsetY: 0.25,
        colorIndex: 2,
        mirror: true,
      },
    ],
  },
];
export type AnimationPreset = "expressive" | "smooth" | "minimal";
export type IdleIndicator = "ellipsis" | "eq";
export type EqStyle = "bars" | "segmented" | "mirror" | "dots" | "wave";
export type EqPreset = "flat" | "bass-boost" | "vocal" | "v-shape" | "lofi" | "custom";
export type ObsLayout =
  | "glass-pill"
  | "material-card"
  | "vinyl"
  | "compact"
  | "lyrics-bar"
  | "ticker"
  | "poster"
  | "minimal";
export type ObsAlign = "left" | "center" | "right";
export type ObsTheme =
  | "glass"
  | "material"
  | "liquid"
  | "hardware"
  | "brutalist"
  | "hifi"
  | "swiss"
  | "light";
export type ObsFont = "system" | "mono" | "serif" | "display";
export type ObsAnimation = "slide-up" | "slide-left" | "fade" | "pop";

export interface CustomThemeConfig {
  enabled: boolean;
  accentHex: string;
  surfaceHex: string;
  radiusPx: number;
  panelOpacity: number;
  borderWidthPx: number;
}

export interface UiStyleOption {
  id: UiStyle;
  label: string;
  shortLabel: string;
  desc: string;
}

export const UI_STYLE_OPTIONS: UiStyleOption[] = [
  { id: "classic", label: "Classic Open", shortLabel: "Classic", desc: "Minimal borderless canvas with clean floating artwork & lyrics" },
  { id: "glass", label: "Studio Glass", shortLabel: "Glass", desc: "Deep frosted glassmorphism & live ambient glow" },
  { id: "material", label: "Material You (M3)", shortLabel: "Material", desc: "Album-tinted tonal containers & expressive springs" },
  { id: "liquid", label: "Liquid Glass", shortLabel: "Liquid", desc: "High-refraction specular rims & floating capsules" },
  { id: "hardware", label: "Tactile Hardware", shortLabel: "Hardware", desc: "Braun & Teenage Engineering matte industrial chassis" },
  { id: "brutalist", label: "Neubrutalism", shortLabel: "Brutalist", desc: "Bold ink borders, hard offset shadows & punchy blocks" },
  { id: "neumorphic", label: "Neumorphism", shortLabel: "Soft UI", desc: "Soft extruded & recessed monochrome surfaces" },
  { id: "hifi", label: "Retro Hi-Fi Deck", shortLabel: "Hi-Fi", desc: "Brushed dark faceplate & phosphor VFD readout" },
  { id: "swiss", label: "Swiss Editorial", shortLabel: "Swiss", desc: "Sharp hairlines, stark contrast & grid precision" },
  { id: "fluent", label: "Windows Fluent", shortLabel: "Fluent", desc: "Subtle Mica acrylic & crisp top-edge highlights" },
];

export const EQ_BAND_LABELS = ["Sub", "Bass", "Mid", "Treble", "Air"] as const;

export const EQ_PRESETS: Record<
  Exclude<EqPreset, "custom">,
  { label: string; bands: [number, number, number, number, number] }
> = {
  flat: { label: "Flat", bands: [1.0, 1.0, 1.0, 1.0, 1.0] },
  "bass-boost": { label: "Bass Boost", bands: [1.75, 1.45, 0.9, 0.95, 1.0] },
  vocal: { label: "Vocal", bands: [0.75, 0.9, 1.55, 1.35, 1.05] },
  "v-shape": { label: "Club V", bands: [1.6, 1.25, 0.75, 1.35, 1.65] },
  lofi: { label: "Lo-Fi Warm", bands: [1.3, 1.2, 1.05, 0.65, 0.45] },
};

export const DEFAULT_CUSTOM_THEME: CustomThemeConfig = {
  enabled: false,
  accentHex: "#1db954",
  surfaceHex: "",
  radiusPx: 18,
  panelOpacity: 0.72,
  borderWidthPx: 1,
};

export interface AccentDefinition {
  id: AccentPreset;
  label: string;
  swatch: string;
  hue: number;
  darkPrimary: string;
  lightPrimary: string;
}

export const ACCENT_PRESETS: AccentDefinition[] = [
  {
    id: "emerald",
    label: "Emerald",
    swatch: "#1db954",
    hue: 149,
    darkPrimary: "oklch(0.72 0.19 149)",
    lightPrimary: "oklch(0.58 0.19 149)",
  },
  {
    id: "violet",
    label: "Violet",
    swatch: "#8b5cf6",
    hue: 290,
    darkPrimary: "oklch(0.68 0.21 290)",
    lightPrimary: "oklch(0.55 0.22 290)",
  },
  {
    id: "rose",
    label: "Rose",
    swatch: "#f43f5e",
    hue: 15,
    darkPrimary: "oklch(0.68 0.21 15)",
    lightPrimary: "oklch(0.58 0.22 15)",
  },
  {
    id: "sky",
    label: "Ocean",
    swatch: "#0ea5e9",
    hue: 230,
    darkPrimary: "oklch(0.72 0.16 230)",
    lightPrimary: "oklch(0.58 0.17 230)",
  },
  {
    id: "amber",
    label: "Amber",
    swatch: "#f59e0b",
    hue: 75,
    darkPrimary: "oklch(0.78 0.17 75)",
    lightPrimary: "oklch(0.64 0.17 70)",
  },
  {
    id: "crimson",
    label: "Crimson",
    swatch: "#ef4444",
    hue: 27,
    darkPrimary: "oklch(0.66 0.22 27)",
    lightPrimary: "oklch(0.56 0.22 27)",
  },
];

/** How bright the screen is while docked, from 0 to 1. Below 0 leaves it to the phone. */
export const DOCK_BRIGHTNESS = { phone: -1, dim: 0.05, medium: 0.4, bright: 1 } as const;
export type DockBrightness = keyof typeof DOCK_BRIGHTNESS;

export interface AppPrefs {
  theme: "dark" | "light";
  uiStyle: UiStyle;
  accent: AccentPreset;
  dynamicColors: boolean;
  adaptiveControls: boolean;
  ambientMotion: boolean;
  /** Hold back motion when the system asks for less of it. */
  followSystemMotion: boolean;
  /** The first-launch choices were used or closed. */
  welcomeDone: boolean;
  glassIntensity: GlassIntensity;
  coverShape: CoverShape;
  /** How the Ambient player is laid out. */
  widgetLayout: WidgetLayout;
  /** How the DeskThing view is laid out. */
  deskThingLayout: WidgetLayout;
  /** Show the lyrics panel next to the Ambient player. */
  ambientLyrics: boolean;
  /** Fade the Ambient player's buttons out while nobody touches them. */
  ambientAutoHide: boolean;
  /** How the mini widget is laid out. */
  miniLayout: MiniLayout;
  /** The widget's own theme, or the same one as the rest of Glint. */
  miniStyle: UiStyle | "same";
  miniShape: CoverShape | "same";
  /** How see-through the widget is. */
  miniOpacity: MiniOpacity;
  miniOnTop: boolean;
  /** Keeps the widget from being moved or resized by accident. */
  miniLocked: boolean;
  /** Open the widget when Glint starts. */
  miniAtStart: boolean;
  backgroundEffect: BackgroundEffect;
  visualizerOptions: VisualizerOptions;
  /** The most frames the visualizer draws each second. */
  visualizerFps: VisualizerFps;
  /** Pulse the visualizers on the beat. */
  beatSync: boolean;
  /** Uses ReplayGain to play all songs from the library about equally loud. */
  evenVolume: EvenVolume;
  /** For songs from the library. 1 is normal. */
  playbackSpeed: number;
  /** Changes the sound of songs from the library. The visualizer has its own, `eqBands`. */
  equalizerOn: boolean;
  equalizerGains: number[];
  /** Seconds that songs from the library blend into each other on desktop. */
  crossfade: number;
  /** Stats for nerds: adds song details to the player menus. */
  nerdStats: boolean;
  /** Shows the frame rate counter while Stats for nerds is on. */
  nerdFps: boolean;
  /** Look up credits on MusicBrainz, and BPM and key on GetSongBPM. */
  nerdCredits: boolean;
  /** Show the current song on Discord. */
  discordStatus: boolean;
  /** Closing the main window leaves Glint running in the tray. */
  closeToTray: boolean;
  customVisualizers: CustomVisualizerPreset[];
  activeCustomVisualizerId: string;
  customTheme: CustomThemeConfig;
  eqStyle: EqStyle;
  eqPreset: EqPreset;
  eqBands: [number, number, number, number, number];
  eqBarCount: number;
  eqMirrored: boolean;
  eqPeakCaps: boolean;
  pillSingleLyric: boolean;
  animateWidgetLyrics: boolean;
  idleIndicator: IdleIndicator;
  showDeskThingControls: boolean;
  animationPreset: AnimationPreset;
  lyricsSize: LyricsSize;
  lyricsOffsetMs: number;
  showKaraokeInterludes: boolean;
  /** Lyrics in other scripts, spelled in Latin letters. */
  romanizedLyrics: RomanizedLyrics;
  // Stream overlay settings
  obsLayout: ObsLayout;
  obsTheme: ObsTheme;
  obsFont: ObsFont;
  obsAnimation: ObsAnimation;
  obsAutoHide: boolean;
  obsShowLyrics: boolean;
  obsShowEq: boolean;
  obsShowProgress: boolean;
  obsShowAlbum: boolean;
  obsShowTimestamps: boolean;
  obsShowCover: boolean;
  obsFlip: boolean;
  obsGlow: boolean;
  obsScale: number;
  obsOpacity: number;
  obsRadius: number;
  obsAccentOverride: string;
  obsAlign: ObsAlign;
  // Spotify Soloist official local WebSocket & process manager
  soloistEnabled: boolean;
  soloistWsUrl: string;
  soloistApiKey: string;
  soloistRememberKey: boolean;
  soloistAutoStart: boolean;
  soloistDeviceName: string;
  enableDevUpdates: boolean;
  /** Keyboard shortcuts that work while other apps are in front. */
  shortcutsOn: boolean;
  shortcuts: Shortcuts;
  appIcon: AppIconId;
  appIconUseThemeColor: boolean;
  appIconColor: string;
  androidFullscreen: boolean;
  shizukuDockMode: boolean;
  shizukuDockDnd: boolean;
  dockOnCharge: boolean;
  dockLandscape: boolean;
  dockBrightness: DockBrightness;
}

export type MiniPrefs = Pick<
  AppPrefs,
  "miniLayout" | "miniStyle" | "miniShape" | "miniOpacity" | "miniOnTop" | "miniLocked" | "miniAtStart"
>;

const STORAGE_KEY_PREFS = "glint_companion_prefs_v1";

const DEFAULT_PREFS: AppPrefs = {
  theme: "dark",
  uiStyle: "material",
  accent: "emerald",
  dynamicColors: true,
  adaptiveControls: true,
  ambientMotion: true,
  glassIntensity: "rich",
  coverShape: "rounded",
  widgetLayout: "split-karaoke",
  deskThingLayout: "split-karaoke",
  ambientLyrics: true,
  ambientAutoHide: true,
  miniLayout: "card",
  miniStyle: "same",
  miniShape: "same",
  miniOpacity: "auto",
  miniOnTop: true,
  miniLocked: false,
  miniAtStart: false,
  backgroundEffect: "aurora",
  visualizerOptions: DEFAULT_VISUALIZER_OPTIONS,
  visualizerFps: "30",
  beatSync: true,
  nerdStats: false,
  nerdFps: true,
  nerdCredits: false,
  evenVolume: "off",
  playbackSpeed: 1,
  equalizerOn: false,
  equalizerGains: FLAT,
  crossfade: 0,
  discordStatus: false,
  closeToTray: false,
  customVisualizers: DEFAULT_CUSTOM_VISUALIZERS,
  activeCustomVisualizerId: DEFAULT_CUSTOM_VISUALIZERS[0].id,
  customTheme: DEFAULT_CUSTOM_THEME,
  eqStyle: "bars",
  eqPreset: "flat",
  eqBands: [1.0, 1.0, 1.0, 1.0, 1.0],
  followSystemMotion: true,
  welcomeDone: false,
  eqBarCount: 32,
  eqMirrored: true,
  eqPeakCaps: true,
  pillSingleLyric: true,
  animateWidgetLyrics: true,
  idleIndicator: "ellipsis",
  showDeskThingControls: false,
  animationPreset: "expressive",
  lyricsSize: "md",
  lyricsOffsetMs: 0,
  showKaraokeInterludes: true,
  romanizedLyrics: "off",
  obsLayout: "glass-pill",
  obsTheme: "glass",
  obsFont: "system",
  obsAnimation: "slide-up",
  obsAutoHide: true,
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
  soloistEnabled: true,
  soloistWsUrl: "ws://127.0.0.1:9090",
  soloistApiKey: "",
  soloistRememberKey: true,
  soloistAutoStart: false,
  soloistDeviceName: "Glint",
  enableDevUpdates: false,
  shortcutsOn: true,
  shortcuts: DEFAULT_SHORTCUTS,
  appIcon: "radial-halo",
  appIconUseThemeColor: true,
  appIconColor: "#1db954",
  androidFullscreen: true,
  shizukuDockMode: false,
  shizukuDockDnd: false,
  dockOnCharge: false,
  dockLandscape: false,
  dockBrightness: "phone",
};

function loadPrefs(): AppPrefs {
  try {
    const raw = localStorage.getItem(STORAGE_KEY_PREFS);
    return raw ? fillPrefs(JSON.parse(raw) as Partial<AppPrefs>) : DEFAULT_PREFS;
  } catch {
    return DEFAULT_PREFS;
  }
}

const PREF_KEYS = Object.keys(DEFAULT_PREFS) as (keyof AppPrefs)[];

/** Keeps settings from a backup that this version knows and that hold the right kind of value. */
function knownPrefs(saved: Record<string, unknown>): Partial<AppPrefs> {
  const known = PREF_KEYS.filter((key) => {
    const [value, usual] = [saved[key], DEFAULT_PREFS[key]];
    return value !== null && typeof value === typeof usual && Array.isArray(value) === Array.isArray(usual);
  });
  const prefs = Object.fromEntries(known.map((key) => [key, saved[key]])) as Partial<AppPrefs>;
  if (prefs.customVisualizers) {
    prefs.customVisualizers = prefs.customVisualizers.filter((v) => typeof v?.id === "string" && Array.isArray(v.layers));
  }
  return prefs;
}

/** Adds the defaults for anything missing. */
function fillPrefs(parsed: Partial<AppPrefs>): AppPrefs {
  const customVisualizers =
    Array.isArray(parsed.customVisualizers) && parsed.customVisualizers.length > 0
      ? parsed.customVisualizers
      : DEFAULT_CUSTOM_VISUALIZERS;
  const activeCustomVisualizerId =
    parsed.activeCustomVisualizerId &&
    customVisualizers.some((v) => v.id === parsed.activeCustomVisualizerId)
      ? parsed.activeCustomVisualizerId
      : customVisualizers[0].id;
  return {
    ...DEFAULT_PREFS,
    ...parsed,
    // Both views shared one layout before 0.3
    deskThingLayout: parsed.deskThingLayout ?? parsed.widgetLayout ?? DEFAULT_PREFS.deskThingLayout,
    customTheme: {
      ...DEFAULT_CUSTOM_THEME,
      ...(parsed.customTheme ?? {}),
    },
    visualizerOptions: {
      ...DEFAULT_VISUALIZER_OPTIONS,
      ...(parsed.visualizerOptions ?? {}),
      customColors:
        Array.isArray(parsed.visualizerOptions?.customColors) &&
        parsed.visualizerOptions.customColors.length === 3
          ? (parsed.visualizerOptions.customColors as [string, string, string])
          : DEFAULT_VISUALIZER_OPTIONS.customColors,
    },
    shortcuts: readShortcuts(parsed.shortcuts),
    playbackSpeed: readSpeed(parsed.playbackSpeed),
    equalizerGains: readGains(parsed.equalizerGains),
    crossfade: readCrossfade(parsed.crossfade),
    customVisualizers,
    activeCustomVisualizerId,
    eqBands:
      Array.isArray(parsed.eqBands) && parsed.eqBands.length === 5
        ? (parsed.eqBands as [number, number, number, number, number])
        : DEFAULT_PREFS.eqBands,
  };
}

function savePrefs(prefs: AppPrefs) {
  try {
    const toStore: AppPrefs = prefs.soloistRememberKey
      ? prefs
      : { ...prefs, soloistApiKey: "" };
    localStorage.setItem(STORAGE_KEY_PREFS, JSON.stringify(toStore));
  } catch {
    // ignore
  }
}

const systemMotion = window.matchMedia("(prefers-reduced-motion: reduce)");

/** The widget can have its own theme. In the demo it shares the page, so it only counts while it's open. */
let showsWidget = isMiniWindow();

export function shownUiStyle(prefs: Pick<AppPrefs, "uiStyle" | "miniStyle">): UiStyle {
  return showsWidget && prefs.miniStyle !== "same" ? prefs.miniStyle : prefs.uiStyle;
}

function applyAppearanceToDocument(
  prefs: Pick<
    AppPrefs,
    | "theme"
    | "uiStyle"
    | "miniStyle"
    | "accent"
    | "glassIntensity"
    | "animationPreset"
    | "dynamicColors"
    | "adaptiveControls"
    | "customTheme"
    | "followSystemMotion"
  >
) {
  const root = document.documentElement;
  root.classList.toggle("dark", prefs.theme === "dark");
  root.dataset.glass = prefs.glassIntensity;
  const uiStyle = shownUiStyle(prefs);
  root.dataset.style = uiStyle;
  const reduceMotion = prefs.followSystemMotion && systemMotion.matches;
  root.dataset.reduceMotion = String(reduceMotion);
  root.dataset.motion = reduceMotion ? "minimal" : prefs.animationPreset;

  const ct = prefs.customTheme;
  if (ct.enabled) {
    root.dataset.customTheme = "true";
    root.style.setProperty("--custom-radius", `${ct.radiusPx}px`);
    root.style.setProperty("--radius", `${ct.radiusPx}px`);
    root.style.setProperty("--custom-panel-opacity", ct.panelOpacity.toFixed(2));
    root.style.setProperty("--custom-border-width", `${ct.borderWidthPx}px`);
    if (ct.surfaceHex && /^#[0-9a-fA-F]{6}$/.test(ct.surfaceHex)) {
      root.style.setProperty("--custom-surface", ct.surfaceHex);
    } else {
      root.style.removeProperty("--custom-surface");
    }
    if (ct.accentHex && /^#[0-9a-fA-F]{6}$/.test(ct.accentHex)) {
      root.style.setProperty("--primary", ct.accentHex);
      root.style.setProperty("--ring", ct.accentHex);
      root.style.setProperty("--primary-foreground", wantsDarkText(hexLuminance(ct.accentHex)) ? "#111116" : "#fafafa");
      return;
    }
  } else {
    delete root.dataset.customTheme;
    root.style.removeProperty("--custom-radius");
    root.style.removeProperty("--radius");
    root.style.removeProperty("--custom-panel-opacity");
    root.style.removeProperty("--custom-border-width");
    root.style.removeProperty("--custom-surface");
  }

  // Do not clobber dynamic album-art colors when dynamic/adaptive coloring is enabled
  const usingDynamicAlbumColor =
    (uiStyle === "material" && prefs.dynamicColors) || (uiStyle !== "material" && prefs.adaptiveControls);
  if (usingDynamicAlbumColor && root.style.getPropertyValue("--accent-hue")) {
    return;
  }

  const preset = ACCENT_PRESETS.find((p) => p.id === prefs.accent) ?? ACCENT_PRESETS[0];
  const isDark = prefs.theme === "dark";
  root.style.setProperty("--accent-hue", String(preset.hue));
  const primary = isDark ? preset.darkPrimary : preset.lightPrimary;
  root.style.setProperty("--primary", primary);
  root.style.setProperty("--primary-foreground", textOnCss(primary));
  root.style.setProperty("--ring", isDark ? preset.darkPrimary : preset.lightPrimary);
}

interface AppStore extends AppPrefs {
  route: RouteView;
  history: RouteView[];
  historyIndex: number;
  ambientOpen: boolean;
  miniMode: boolean;
  activeAccentHex: string;

  navigate: (next: RouteView) => void;
  goBack: () => void;
  goForward: () => void;
  canGoBack: () => boolean;
  canGoForward: () => boolean;

  setTheme: (theme: "dark" | "light") => void;
  setUiStyle: (uiStyle: UiStyle) => void;
  setAccent: (accent: AccentPreset) => void;
  setDynamicColors: (enabled: boolean) => void;
  setAdaptiveControls: (enabled: boolean) => void;
  setAmbientMotion: (enabled: boolean) => void;
  setFollowSystemMotion: (enabled: boolean) => void;
  finishWelcome: () => void;
  setGlassIntensity: (intensity: GlassIntensity) => void;
  setCoverShape: (shape: CoverShape) => void;
  setWidgetLayout: (layout: WidgetLayout) => void;
  setDeskThingLayout: (layout: WidgetLayout) => void;
  setAmbientLyrics: (show: boolean) => void;
  setAmbientAutoHide: (enabled: boolean) => void;
  setMini: (patch: Partial<MiniPrefs>) => void;
  /** Uses this color and stops following the album art. */
  pickAccent: (accent: AccentPreset) => void;
  /** Puts one part of Settings back to how it started, and returns a way to undo that. */
  resetSection: (section: SettingsSection) => () => void;
  setBackgroundEffect: (effect: BackgroundEffect) => void;
  setCustomTheme: (patch: Partial<CustomThemeConfig>) => void;
  resetCustomTheme: () => void;
  setVisualizerFps: (fps: VisualizerFps) => void;
  setBeatSync: (enabled: boolean) => void;
  setNerdStats: (enabled: boolean) => void;
  setNerdCredits: (enabled: boolean) => void;
  setEvenVolume: (mode: EvenVolume) => void;
  setPlaybackSpeed: (speed: number) => void;
  setEqualizerOn: (on: boolean) => void;
  setEqualizerGains: (gains: number[]) => void;
  setCrossfade: (seconds: number) => void;
  setDiscordStatus: (enabled: boolean) => void;
  setNerdFps: (enabled: boolean) => void;
  setEqStyle: (style: EqStyle) => void;
  setEqPreset: (preset: EqPreset) => void;
  setEqBand: (bandIndex: number, value: number) => void;
  setEqBarCount: (count: number) => void;
  setEqMirrored: (mirrored: boolean) => void;
  setEqPeakCaps: (enabled: boolean) => void;
  setPillSingleLyric: (enabled: boolean) => void;
  setAnimateWidgetLyrics: (enabled: boolean) => void;
  setIdleIndicator: (indicator: IdleIndicator) => void;
  setShowDeskThingControls: (show: boolean) => void;
  setAnimationPreset: (preset: AnimationPreset) => void;
  setLyricsSize: (size: LyricsSize) => void;
  setLyricsOffsetMs: (offsetMs: number) => void;
  setShowKaraokeInterludes: (show: boolean) => void;
  setRomanizedLyrics: (mode: RomanizedLyrics) => void;
  setObsConfig: (
    patch: Partial<
      Pick<
        AppPrefs,
        | "obsLayout"
        | "obsTheme"
        | "obsFont"
        | "obsAnimation"
        | "obsAutoHide"
        | "obsShowLyrics"
        | "obsShowEq"
        | "obsShowProgress"
        | "obsShowAlbum"
        | "obsShowTimestamps"
        | "obsShowCover"
        | "obsFlip"
        | "obsGlow"
        | "obsScale"
        | "obsOpacity"
        | "obsRadius"
        | "obsAccentOverride"
        | "obsAlign"
      >
    >
  ) => void;
  resetObsConfig: () => void;
  setSoloistEnabled: (enabled: boolean) => void;
  setSoloistWsUrl: (url: string) => void;
  setSoloistApiKey: (key: string) => void;
  setSoloistRememberKey: (remember: boolean) => void;
  setSoloistAutoStart: (autoStart: boolean) => void;
  setSoloistDeviceName: (name: string) => void;
  setEnableDevUpdates: (enabled: boolean) => void;
  setCloseToTray: (enabled: boolean) => void;
  setShortcutsOn: (enabled: boolean) => void;
  setShortcut: (action: ShortcutAction, keys: string) => void;
  setAppIcon: (icon: AppIconId) => void;
  setAppIconUseThemeColor: (useTheme: boolean) => void;
  setAppIconColor: (hex: string) => void;
  setAndroidFullscreen: (enabled: boolean) => void;
  setShizukuDockMode: (enabled: boolean) => void;
  setShizukuDockDnd: (enabled: boolean) => void;
  setDockOnCharge: (enabled: boolean) => void;
  setDockLandscape: (enabled: boolean) => void;
  setDockBrightness: (brightness: DockBrightness) => void;
  setVisualizerOptions: (patch: Partial<VisualizerOptions>) => void;
  resetVisualizerOptions: () => void;
  setActiveCustomVisualizerId: (id: string) => void;
  upsertCustomVisualizer: (preset: CustomVisualizerPreset) => void;
  deleteCustomVisualizer: (id: string) => void;
  importCustomVisualizerJson: (
    raw: string
  ) => { ok: boolean; preset?: CustomVisualizerPreset; error?: string };
  exportCustomVisualizerJson: (id: string) => string | null;
  resetCustomizations: () => void;
  /** Only the settings, for a backup. */
  currentPrefs: () => AppPrefs;
  restorePrefs: (saved: Record<string, unknown>) => void;

  setAmbientOpen: (open: boolean) => void;
  setMiniMode: (enabled: boolean) => void;
  setActiveAccentHex: (hex: string) => void;
}

const initialPrefs = loadPrefs();
applyAppearanceToDocument(initialPrefs);
// The widget's window is see-through, and draws its own background
if (showsWidget) document.documentElement.classList.add("obs-transparent");

export const useAppStore = create<AppStore>((set, get) => {
  const updatePrefs = (patch: Partial<AppPrefs>) => {
    const state = get();
    const next: AppPrefs = {
      theme: patch.theme ?? state.theme,
      uiStyle: patch.uiStyle ?? state.uiStyle,
      accent: patch.accent ?? state.accent,
      dynamicColors: patch.dynamicColors ?? state.dynamicColors,
      adaptiveControls: patch.adaptiveControls ?? state.adaptiveControls,
      ambientMotion: patch.ambientMotion ?? state.ambientMotion,
      followSystemMotion: patch.followSystemMotion ?? state.followSystemMotion,
      welcomeDone: patch.welcomeDone ?? state.welcomeDone,
      glassIntensity: patch.glassIntensity ?? state.glassIntensity,
      coverShape: patch.coverShape ?? state.coverShape,
      widgetLayout: patch.widgetLayout ?? state.widgetLayout,
      deskThingLayout: patch.deskThingLayout ?? state.deskThingLayout,
      ambientLyrics: patch.ambientLyrics ?? state.ambientLyrics,
      ambientAutoHide: patch.ambientAutoHide ?? state.ambientAutoHide,
      miniLayout: patch.miniLayout ?? state.miniLayout,
      miniStyle: patch.miniStyle ?? state.miniStyle,
      miniShape: patch.miniShape ?? state.miniShape,
      miniOpacity: patch.miniOpacity ?? state.miniOpacity,
      miniOnTop: patch.miniOnTop ?? state.miniOnTop,
      miniLocked: patch.miniLocked ?? state.miniLocked,
      miniAtStart: patch.miniAtStart ?? state.miniAtStart,
      backgroundEffect: patch.backgroundEffect ?? state.backgroundEffect,
      visualizerOptions: patch.visualizerOptions ?? state.visualizerOptions,
      visualizerFps: patch.visualizerFps ?? state.visualizerFps,
      beatSync: patch.beatSync ?? state.beatSync,
      nerdStats: patch.nerdStats ?? state.nerdStats,
      nerdFps: patch.nerdFps ?? state.nerdFps,
      nerdCredits: patch.nerdCredits ?? state.nerdCredits,
      evenVolume: patch.evenVolume ?? state.evenVolume,
      playbackSpeed: patch.playbackSpeed ?? state.playbackSpeed,
      equalizerOn: patch.equalizerOn ?? state.equalizerOn,
      equalizerGains: patch.equalizerGains ?? state.equalizerGains,
      crossfade: patch.crossfade ?? state.crossfade,
      discordStatus: patch.discordStatus ?? state.discordStatus,
      closeToTray: patch.closeToTray ?? state.closeToTray,
      customVisualizers: patch.customVisualizers ?? state.customVisualizers,
      activeCustomVisualizerId: patch.activeCustomVisualizerId ?? state.activeCustomVisualizerId,
      customTheme: patch.customTheme ?? state.customTheme,
      eqStyle: patch.eqStyle ?? state.eqStyle,
      eqPreset: patch.eqPreset ?? state.eqPreset,
      eqBands: patch.eqBands ?? state.eqBands,
      eqBarCount: patch.eqBarCount ?? state.eqBarCount,
      eqMirrored: patch.eqMirrored ?? state.eqMirrored,
      eqPeakCaps: patch.eqPeakCaps ?? state.eqPeakCaps,
      pillSingleLyric: patch.pillSingleLyric ?? state.pillSingleLyric,
      animateWidgetLyrics: patch.animateWidgetLyrics ?? state.animateWidgetLyrics,
      idleIndicator: patch.idleIndicator ?? state.idleIndicator,
      showDeskThingControls: patch.showDeskThingControls ?? state.showDeskThingControls,
      animationPreset: patch.animationPreset ?? state.animationPreset,
      lyricsSize: patch.lyricsSize ?? state.lyricsSize,
      lyricsOffsetMs: patch.lyricsOffsetMs ?? state.lyricsOffsetMs,
      showKaraokeInterludes: patch.showKaraokeInterludes ?? state.showKaraokeInterludes,
      romanizedLyrics: patch.romanizedLyrics ?? state.romanizedLyrics,
      obsLayout: patch.obsLayout ?? state.obsLayout,
      obsTheme: patch.obsTheme ?? state.obsTheme,
      obsFont: patch.obsFont ?? state.obsFont,
      obsAnimation: patch.obsAnimation ?? state.obsAnimation,
      obsAutoHide: patch.obsAutoHide ?? state.obsAutoHide,
      obsShowLyrics: patch.obsShowLyrics ?? state.obsShowLyrics,
      obsShowEq: patch.obsShowEq ?? state.obsShowEq,
      obsShowProgress: patch.obsShowProgress ?? state.obsShowProgress,
      obsShowAlbum: patch.obsShowAlbum ?? state.obsShowAlbum,
      obsShowTimestamps: patch.obsShowTimestamps ?? state.obsShowTimestamps,
      obsShowCover: patch.obsShowCover ?? state.obsShowCover,
      obsFlip: patch.obsFlip ?? state.obsFlip,
      obsGlow: patch.obsGlow ?? state.obsGlow,
      obsScale: patch.obsScale ?? state.obsScale,
      obsOpacity: patch.obsOpacity ?? state.obsOpacity,
      obsRadius: patch.obsRadius ?? state.obsRadius,
      obsAccentOverride: patch.obsAccentOverride ?? state.obsAccentOverride,
      obsAlign: patch.obsAlign ?? state.obsAlign,
      soloistEnabled: patch.soloistEnabled ?? state.soloistEnabled,
      soloistWsUrl: patch.soloistWsUrl ?? state.soloistWsUrl,
      soloistApiKey: patch.soloistApiKey ?? state.soloistApiKey,
      soloistRememberKey: patch.soloistRememberKey ?? state.soloistRememberKey,
      soloistAutoStart: patch.soloistAutoStart ?? state.soloistAutoStart,
      soloistDeviceName: patch.soloistDeviceName ?? state.soloistDeviceName,
      enableDevUpdates: patch.enableDevUpdates ?? state.enableDevUpdates,
      shortcutsOn: patch.shortcutsOn ?? state.shortcutsOn,
      shortcuts: patch.shortcuts ?? state.shortcuts,
      appIcon: patch.appIcon ?? state.appIcon,
      appIconUseThemeColor: patch.appIconUseThemeColor ?? state.appIconUseThemeColor,
      appIconColor: patch.appIconColor ?? state.appIconColor,
      androidFullscreen: patch.androidFullscreen ?? state.androidFullscreen,
      shizukuDockMode: patch.shizukuDockMode ?? state.shizukuDockMode,
      shizukuDockDnd: patch.shizukuDockDnd ?? state.shizukuDockDnd,
      dockOnCharge: patch.dockOnCharge ?? state.dockOnCharge,
      dockLandscape: patch.dockLandscape ?? state.dockLandscape,
      dockBrightness: patch.dockBrightness ?? state.dockBrightness,
    };
    savePrefs(next);
    applyAppearanceToDocument(next);
    set(next);
  };

  return {
    ...initialPrefs,
    route: { type: "home" },
    history: [{ type: "home" }],
    historyIndex: 0,
    ambientOpen: false,
    miniMode: false,
    activeAccentHex: "#1db954",

    navigate: (next) => {
      const { history, historyIndex } = get();
      // A copy, because what a page remembers is kept per step in the history
      const route = { ...next };
      const updated = [...history.slice(0, historyIndex + 1), route];
      set({ route, history: updated, historyIndex: updated.length - 1 });
    },
    goBack: () => {
      const { history, historyIndex } = get();
      if (historyIndex <= 0) return;
      const nextIndex = historyIndex - 1;
      set({ route: history[nextIndex], historyIndex: nextIndex });
    },
    goForward: () => {
      const { history, historyIndex } = get();
      if (historyIndex >= history.length - 1) return;
      const nextIndex = historyIndex + 1;
      set({ route: history[nextIndex], historyIndex: nextIndex });
    },
    canGoBack: () => get().historyIndex > 0,
    canGoForward: () => get().historyIndex < get().history.length - 1,

    setTheme: (theme) => updatePrefs({ theme }),
    setUiStyle: (uiStyle) => updatePrefs({ uiStyle }),
    setAccent: (accent) => updatePrefs({ accent }),
    setDynamicColors: (dynamicColors) => updatePrefs({ dynamicColors }),
    setAdaptiveControls: (adaptiveControls) => updatePrefs({ adaptiveControls }),
    setAmbientMotion: (ambientMotion) => updatePrefs({ ambientMotion }),
    setFollowSystemMotion: (followSystemMotion) => updatePrefs({ followSystemMotion }),
    finishWelcome: () => updatePrefs({ welcomeDone: true }),
    setGlassIntensity: (glassIntensity) => updatePrefs({ glassIntensity }),
    setCoverShape: (coverShape) => updatePrefs({ coverShape }),
    setWidgetLayout: (widgetLayout) => updatePrefs({ widgetLayout }),
    setDeskThingLayout: (deskThingLayout) => updatePrefs({ deskThingLayout }),
    setAmbientLyrics: (ambientLyrics) => updatePrefs({ ambientLyrics }),
    setAmbientAutoHide: (ambientAutoHide) => updatePrefs({ ambientAutoHide }),
    setMini: (patch) => updatePrefs(patch),
    pickAccent: (accent) => {
      const { customTheme, uiStyle } = get();
      const swatch = ACCENT_PRESETS.find((p) => p.id === accent)?.swatch;
      updatePrefs({
        accent,
        // Material takes its colors from the album through this setting, the other themes through the next one
        ...(uiStyle === "material" ? { dynamicColors: false } : { adaptiveControls: false }),
        ...(customTheme.enabled && swatch ? { customTheme: { ...customTheme, accentHex: swatch } } : {}),
      });
    },
    resetSection: (section) => {
      const pick = (from: AppPrefs) =>
        Object.fromEntries(SECTION_PREFS[section].map((key) => [key, from[key]])) as Partial<AppPrefs>;
      const before = pick(get());
      updatePrefs(pick(DEFAULT_PREFS));
      return () => updatePrefs(before);
    },
    setBackgroundEffect: (backgroundEffect) => updatePrefs({ backgroundEffect }),
    setCustomTheme: (patch) => {
      const current = get().customTheme;
      updatePrefs({ customTheme: { ...current, ...patch } });
    },
    resetCustomTheme: () => updatePrefs({ customTheme: DEFAULT_CUSTOM_THEME }),
    setVisualizerFps: (visualizerFps) => updatePrefs({ visualizerFps }),
    setBeatSync: (beatSync) => updatePrefs({ beatSync }),
    setNerdStats: (nerdStats) => updatePrefs({ nerdStats }),
    setNerdFps: (nerdFps) => updatePrefs({ nerdFps }),
    setNerdCredits: (nerdCredits) => updatePrefs({ nerdCredits }),
    setEvenVolume: (evenVolume) => updatePrefs({ evenVolume }),
    setPlaybackSpeed: (playbackSpeed) => updatePrefs({ playbackSpeed }),
    setEqualizerOn: (equalizerOn) => updatePrefs({ equalizerOn }),
    setEqualizerGains: (equalizerGains) => updatePrefs({ equalizerGains }),
    setCrossfade: (crossfade) => updatePrefs({ crossfade }),
    setDiscordStatus: (discordStatus) => updatePrefs({ discordStatus }),
    setCloseToTray: (closeToTray) => updatePrefs({ closeToTray }),
    setEqStyle: (eqStyle) => updatePrefs({ eqStyle }),
    setEqPreset: (eqPreset) => {
      if (eqPreset === "custom") {
        updatePrefs({ eqPreset });
      } else {
        updatePrefs({ eqPreset, eqBands: [...EQ_PRESETS[eqPreset].bands] as [number, number, number, number, number] });
      }
    },
    setEqBand: (bandIndex, value) => {
      const next = [...get().eqBands] as [number, number, number, number, number];
      next[bandIndex] = Math.max(0.2, Math.min(2.2, Math.round(value * 20) / 20));
      updatePrefs({ eqPreset: "custom", eqBands: next });
    },
    setEqBarCount: (eqBarCount) =>
      updatePrefs({ eqBarCount: Math.max(12, Math.min(64, Math.round(eqBarCount))) }),
    setEqMirrored: (eqMirrored) => updatePrefs({ eqMirrored }),
    setEqPeakCaps: (eqPeakCaps) => updatePrefs({ eqPeakCaps }),
    setPillSingleLyric: (pillSingleLyric) => updatePrefs({ pillSingleLyric }),
    setAnimateWidgetLyrics: (animateWidgetLyrics) => updatePrefs({ animateWidgetLyrics }),
    setIdleIndicator: (idleIndicator) => updatePrefs({ idleIndicator }),
    setShowDeskThingControls: (showDeskThingControls) => updatePrefs({ showDeskThingControls }),
    setAnimationPreset: (animationPreset) => updatePrefs({ animationPreset }),
    setLyricsSize: (lyricsSize) => updatePrefs({ lyricsSize }),
    setLyricsOffsetMs: (lyricsOffsetMs) =>
      updatePrefs({ lyricsOffsetMs: Math.max(-2000, Math.min(2000, lyricsOffsetMs)) }),
    setShowKaraokeInterludes: (showKaraokeInterludes) => updatePrefs({ showKaraokeInterludes }),
    setRomanizedLyrics: (romanizedLyrics) => updatePrefs({ romanizedLyrics }),
    setObsConfig: (patch) => updatePrefs(patch),
    resetObsConfig: () =>
      updatePrefs({
        obsLayout: DEFAULT_PREFS.obsLayout,
        obsTheme: DEFAULT_PREFS.obsTheme,
        obsFont: DEFAULT_PREFS.obsFont,
        obsAnimation: DEFAULT_PREFS.obsAnimation,
        obsAutoHide: DEFAULT_PREFS.obsAutoHide,
        obsShowLyrics: DEFAULT_PREFS.obsShowLyrics,
        obsShowEq: DEFAULT_PREFS.obsShowEq,
        obsShowProgress: DEFAULT_PREFS.obsShowProgress,
        obsShowAlbum: DEFAULT_PREFS.obsShowAlbum,
        obsShowTimestamps: DEFAULT_PREFS.obsShowTimestamps,
        obsShowCover: DEFAULT_PREFS.obsShowCover,
        obsFlip: DEFAULT_PREFS.obsFlip,
        obsGlow: DEFAULT_PREFS.obsGlow,
        obsScale: DEFAULT_PREFS.obsScale,
        obsOpacity: DEFAULT_PREFS.obsOpacity,
        obsRadius: DEFAULT_PREFS.obsRadius,
        obsAccentOverride: DEFAULT_PREFS.obsAccentOverride,
        obsAlign: DEFAULT_PREFS.obsAlign,
      }),
    setSoloistEnabled: (soloistEnabled) => updatePrefs({ soloistEnabled }),
    setSoloistWsUrl: (soloistWsUrl) => updatePrefs({ soloistWsUrl }),
    setSoloistApiKey: (soloistApiKey) => updatePrefs({ soloistApiKey }),
    setSoloistRememberKey: (soloistRememberKey) =>
      updatePrefs({
        soloistRememberKey,
        ...(!soloistRememberKey ? { soloistAutoStart: false } : {}),
      }),
    setSoloistAutoStart: (soloistAutoStart) =>
      updatePrefs({
        soloistAutoStart,
        ...(soloistAutoStart ? { soloistRememberKey: true, soloistEnabled: true } : {}),
      }),
    setSoloistDeviceName: (soloistDeviceName) => updatePrefs({ soloistDeviceName }),
    setEnableDevUpdates: (enableDevUpdates) => updatePrefs({ enableDevUpdates }),
    setShortcutsOn: (shortcutsOn) => updatePrefs({ shortcutsOn }),
    setShortcut: (action, keys) => updatePrefs({ shortcuts: { ...get().shortcuts, [action]: keys } }),
    setAppIcon: (appIcon) => updatePrefs({ appIcon }),
    setAppIconUseThemeColor: (appIconUseThemeColor) => updatePrefs({ appIconUseThemeColor }),
    setAppIconColor: (appIconColor) => updatePrefs({ appIconColor }),
    setAndroidFullscreen: (androidFullscreen) => updatePrefs({ androidFullscreen }),
    setShizukuDockMode: (shizukuDockMode) => updatePrefs({ shizukuDockMode }),
    setShizukuDockDnd: (shizukuDockDnd) => updatePrefs({ shizukuDockDnd }),
    setDockOnCharge: (dockOnCharge) => updatePrefs({ dockOnCharge }),
    setDockLandscape: (dockLandscape) => updatePrefs({ dockLandscape }),
    setDockBrightness: (dockBrightness) => updatePrefs({ dockBrightness }),
    setVisualizerOptions: (patch) => {
      const current = get().visualizerOptions;
      updatePrefs({ visualizerOptions: { ...current, ...patch } });
    },
    resetVisualizerOptions: () => updatePrefs({ visualizerOptions: DEFAULT_VISUALIZER_OPTIONS }),
    setActiveCustomVisualizerId: (activeCustomVisualizerId) =>
      updatePrefs({ activeCustomVisualizerId, backgroundEffect: "custom" }),
    upsertCustomVisualizer: (preset) => {
      const list = get().customVisualizers;
      const idx = list.findIndex((v) => v.id === preset.id);
      const next =
        idx >= 0 ? list.map((v, i) => (i === idx ? preset : v)) : [...list, preset];
      updatePrefs({
        customVisualizers: next,
        activeCustomVisualizerId: preset.id,
        backgroundEffect: "custom",
      });
    },
    deleteCustomVisualizer: (id) => {
      const list = get().customVisualizers.filter((v) => v.id !== id);
      const next = list.length > 0 ? list : DEFAULT_CUSTOM_VISUALIZERS;
      const active =
        get().activeCustomVisualizerId === id ? next[0].id : get().activeCustomVisualizerId;
      updatePrefs({ customVisualizers: next, activeCustomVisualizerId: active });
    },
    currentPrefs: () => {
      const state = get();
      return Object.fromEntries(PREF_KEYS.map((key) => [key, state[key]])) as unknown as AppPrefs;
    },
    // Backups leave out the Soloist key, so the one in use stays
    restorePrefs: (saved) => updatePrefs({ ...fillPrefs(knownPrefs(saved)), soloistApiKey: get().soloistApiKey }),
    importCustomVisualizerJson: (raw) => {
      try {
        const parsed = JSON.parse(raw) as Partial<CustomVisualizerPreset>;
        if (!parsed || typeof parsed !== "object" || !Array.isArray(parsed.layers) || parsed.layers.length === 0) {
          return { ok: false, error: "Invalid visualizer JSON: missing layers array." };
        }
        const validTypes = new Set<CustomLayerType>([
          "bars",
          "wave",
          "radial",
          "rings",
          "particles",
          "starfield",
          "grid",
          "orb",
        ]);
        const validRanges = new Set<CustomBandRange>(["all", "bass", "mid", "treble"]);
        const cleanLayers: CustomVisualizerLayer[] = parsed.layers
          .slice(0, 8)
          .map((l, idx) => ({
            id: typeof l?.id === "string" && l.id.trim() ? l.id : `layer-${Date.now()}-${idx}`,
            type: validTypes.has(l?.type as CustomLayerType) ? (l.type as CustomLayerType) : "bars",
            enabled: typeof l?.enabled === "boolean" ? l.enabled : true,
            bandRange: validRanges.has(l?.bandRange as CustomBandRange)
              ? (l.bandRange as CustomBandRange)
              : "all",
            scale: Math.max(0.2, Math.min(2.5, Number(l?.scale) || 1)),
            speed: Math.max(0.2, Math.min(2.5, Number(l?.speed) || 1)),
            opacity: Math.max(0.1, Math.min(1, Number(l?.opacity) || 0.75)),
            density: Math.max(6, Math.min(64, Math.round(Number(l?.density) || 24))),
            offsetY: Math.max(-0.4, Math.min(0.4, Number(l?.offsetY) || 0)),
            colorIndex: ([0, 1, 2].includes(Number(l?.colorIndex)) ? Number(l.colorIndex) : 0) as 0 | 1 | 2,
            mirror: Boolean(l?.mirror),
          }));
        const palette: [string, string, string] =
          Array.isArray(parsed.palette) &&
          parsed.palette.length === 3 &&
          parsed.palette.every((c) => typeof c === "string" && /^#[0-9a-fA-F]{6}$/.test(c))
            ? (parsed.palette as [string, string, string])
            : ["#1db954", "#8b5cf6", "#0ea5e9"];
        const preset: CustomVisualizerPreset = {
          id:
            typeof parsed.id === "string" && parsed.id.trim()
              ? parsed.id.trim()
              : `custom-${Date.now()}`,
          name:
            typeof parsed.name === "string" && parsed.name.trim()
              ? parsed.name.trim().slice(0, 40)
              : "Imported Visualizer",
          author: typeof parsed.author === "string" ? parsed.author.slice(0, 32) : undefined,
          backgroundFade: Math.max(0.05, Math.min(1, Number(parsed.backgroundFade) || 0.8)),
          blendMode:
            parsed.blendMode === "lighter" || parsed.blendMode === "screen"
              ? parsed.blendMode
              : "source-over",
          useAlbumColors: typeof parsed.useAlbumColors === "boolean" ? parsed.useAlbumColors : true,
          palette,
          layers: cleanLayers,
        };
        get().upsertCustomVisualizer(preset);
        return { ok: true, preset };
      } catch {
        return { ok: false, error: "Could not parse JSON. Check the file format." };
      }
    },
    exportCustomVisualizerJson: (id) => {
      const found = get().customVisualizers.find((v) => v.id === id);
      if (!found) return null;
      return JSON.stringify(found, null, 2);
    },
    resetCustomizations: () => updatePrefs({ ...DEFAULT_PREFS, welcomeDone: get().welcomeDone }),

    setAmbientOpen: (ambientOpen) => set({ ambientOpen }),
    setMiniMode: (miniMode) => {
      if (isTauriRuntime()) {
        invoke("set_mini_mode", { enabled: miniMode }).catch(() => {});
        return;
      }
      showsWidget = miniMode;
      set({ miniMode, ...(miniMode ? { ambientOpen: false } : {}) });
      applyAppearanceToDocument(get());
    },
    setActiveAccentHex: (activeAccentHex) => set({ activeAccentHex }),
  };
});

systemMotion.addEventListener("change", () => applyAppearanceToDocument(useAppStore.getState()));

// Keep customizations (themes, accents, cover shape, visualizers) synced in real time across main & mini windows
if (typeof window !== "undefined") {
  window.addEventListener("storage", (e) => {
    if (e.key === STORAGE_KEY_PREFS) {
      const fresh = loadPrefs();
      applyAppearanceToDocument(fresh);
      useAppStore.setState(fresh);
    }
  });
}
