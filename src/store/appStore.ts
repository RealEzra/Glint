import { invoke } from "@tauri-apps/api/core";
import { create } from "zustand";
import { isTauriRuntime } from "@/lib/runtime";

export type RouteView =
  | { type: "home" }
  | { type: "obs" }
  | { type: "deskthing" }
  | { type: "lyrics" }
  | { type: "stats" }
  | { type: "settings" };

export type AccentPreset = "emerald" | "violet" | "rose" | "sky" | "amber" | "crimson";
export type UiStyle = "glass" | "material";
export type LyricsSize = "sm" | "md" | "lg";
export type GlassIntensity = "subtle" | "rich";
export type CoverShape = "rounded" | "square" | "squircle" | "circle" | "vinyl";
export type WidgetLayout = "split-karaoke" | "pill-player" | "big-art" | "vinyl-card";
export type AnimationPreset = "expressive" | "smooth" | "minimal";
export type IdleIndicator = "ellipsis" | "eq";
export type ObsLayout = "glass-pill" | "material-card" | "vinyl" | "compact" | "lyrics-bar";
export type ObsAlign = "left" | "center" | "right";

export interface AccentDefinition {
  id: AccentPreset;
  label: string;
  swatch: string;
  hue: number;
  darkPrimary: string;
  darkForeground: string;
  lightPrimary: string;
  lightForeground: string;
}

export const ACCENT_PRESETS: AccentDefinition[] = [
  {
    id: "emerald",
    label: "Emerald",
    swatch: "#1db954",
    hue: 149,
    darkPrimary: "oklch(0.72 0.19 149)",
    darkForeground: "oklch(0.12 0.02 149)",
    lightPrimary: "oklch(0.58 0.19 149)",
    lightForeground: "oklch(0.985 0 0)",
  },
  {
    id: "violet",
    label: "Violet",
    swatch: "#8b5cf6",
    hue: 290,
    darkPrimary: "oklch(0.68 0.21 290)",
    darkForeground: "oklch(0.98 0 0)",
    lightPrimary: "oklch(0.55 0.22 290)",
    lightForeground: "oklch(0.985 0 0)",
  },
  {
    id: "rose",
    label: "Rose",
    swatch: "#f43f5e",
    hue: 15,
    darkPrimary: "oklch(0.68 0.21 15)",
    darkForeground: "oklch(0.98 0 0)",
    lightPrimary: "oklch(0.58 0.22 15)",
    lightForeground: "oklch(0.985 0 0)",
  },
  {
    id: "sky",
    label: "Ocean",
    swatch: "#0ea5e9",
    hue: 230,
    darkPrimary: "oklch(0.72 0.16 230)",
    darkForeground: "oklch(0.13 0.02 230)",
    lightPrimary: "oklch(0.58 0.17 230)",
    lightForeground: "oklch(0.985 0 0)",
  },
  {
    id: "amber",
    label: "Amber",
    swatch: "#f59e0b",
    hue: 75,
    darkPrimary: "oklch(0.78 0.17 75)",
    darkForeground: "oklch(0.15 0.02 75)",
    lightPrimary: "oklch(0.64 0.17 70)",
    lightForeground: "oklch(0.985 0 0)",
  },
  {
    id: "crimson",
    label: "Crimson",
    swatch: "#ef4444",
    hue: 27,
    darkPrimary: "oklch(0.66 0.22 27)",
    darkForeground: "oklch(0.98 0 0)",
    lightPrimary: "oklch(0.56 0.22 27)",
    lightForeground: "oklch(0.985 0 0)",
  },
];

interface PersistedPrefs {
  theme: "dark" | "light";
  uiStyle: UiStyle;
  accent: AccentPreset;
  dynamicColors: boolean;
  adaptiveControls: boolean;
  ambientMotion: boolean;
  glassIntensity: GlassIntensity;
  coverShape: CoverShape;
  widgetLayout: WidgetLayout;
  pillSingleLyric: boolean;
  animateWidgetLyrics: boolean;
  idleIndicator: IdleIndicator;
  showDeskThingControls: boolean;
  animationPreset: AnimationPreset;
  lyricsSize: LyricsSize;
  lyricsOffsetMs: number;
  showKaraokeInterludes: boolean;
  // OBS Widget Studio settings
  obsLayout: ObsLayout;
  obsAutoHide: boolean;
  obsShowLyrics: boolean;
  obsShowEq: boolean;
  obsShowProgress: boolean;
  obsAlign: ObsAlign;
  // Spotify Soloist official local WebSocket
  soloistEnabled: boolean;
  soloistWsUrl: string;
}

const STORAGE_KEY_PREFS = "glint_companion_prefs_v1";

const DEFAULT_PREFS: PersistedPrefs = {
  theme: "dark",
  uiStyle: "glass",
  accent: "emerald",
  dynamicColors: true,
  adaptiveControls: true,
  ambientMotion: true,
  glassIntensity: "rich",
  coverShape: "rounded",
  widgetLayout: "split-karaoke",
  pillSingleLyric: true,
  animateWidgetLyrics: true,
  idleIndicator: "ellipsis",
  showDeskThingControls: false,
  animationPreset: "expressive",
  lyricsSize: "md",
  lyricsOffsetMs: 0,
  showKaraokeInterludes: true,
  obsLayout: "glass-pill",
  obsAutoHide: true,
  obsShowLyrics: true,
  obsShowEq: true,
  obsShowProgress: true,
  obsAlign: "left",
  soloistEnabled: true,
  soloistWsUrl: "ws://127.0.0.1:9090",
};

function loadPrefs(): PersistedPrefs {
  try {
    const raw = localStorage.getItem(STORAGE_KEY_PREFS);
    if (!raw) return DEFAULT_PREFS;
    return { ...DEFAULT_PREFS, ...(JSON.parse(raw) as Partial<PersistedPrefs>) };
  } catch {
    return DEFAULT_PREFS;
  }
}

function savePrefs(prefs: PersistedPrefs) {
  try {
    localStorage.setItem(STORAGE_KEY_PREFS, JSON.stringify(prefs));
  } catch {
    // ignore
  }
}

function applyAppearanceToDocument(
  prefs: Pick<
    PersistedPrefs,
    "theme" | "uiStyle" | "accent" | "glassIntensity" | "animationPreset" | "dynamicColors" | "adaptiveControls"
  >
) {
  const root = document.documentElement;
  root.classList.toggle("dark", prefs.theme === "dark");
  root.dataset.glass = prefs.glassIntensity;
  root.dataset.style = prefs.uiStyle;
  root.dataset.motion = prefs.animationPreset;

  // Do not clobber dynamic album-art colors when dynamic/adaptive coloring is enabled
  const usingDynamicAlbumColor =
    (prefs.uiStyle === "material" && prefs.dynamicColors) ||
    (prefs.uiStyle === "glass" && prefs.adaptiveControls);
  if (usingDynamicAlbumColor && root.style.getPropertyValue("--accent-hue")) {
    return;
  }

  const preset = ACCENT_PRESETS.find((p) => p.id === prefs.accent) ?? ACCENT_PRESETS[0];
  const isDark = prefs.theme === "dark";
  root.style.setProperty("--accent-hue", String(preset.hue));
  root.style.setProperty("--primary", isDark ? preset.darkPrimary : preset.lightPrimary);
  root.style.setProperty(
    "--primary-foreground",
    isDark ? preset.darkForeground : preset.lightForeground
  );
  root.style.setProperty("--ring", isDark ? preset.darkPrimary : preset.lightPrimary);
}

interface AppStore extends PersistedPrefs {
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
  setGlassIntensity: (intensity: GlassIntensity) => void;
  setCoverShape: (shape: CoverShape) => void;
  setWidgetLayout: (layout: WidgetLayout) => void;
  setPillSingleLyric: (enabled: boolean) => void;
  setAnimateWidgetLyrics: (enabled: boolean) => void;
  setIdleIndicator: (indicator: IdleIndicator) => void;
  setShowDeskThingControls: (show: boolean) => void;
  setAnimationPreset: (preset: AnimationPreset) => void;
  setLyricsSize: (size: LyricsSize) => void;
  setLyricsOffsetMs: (offsetMs: number) => void;
  setShowKaraokeInterludes: (show: boolean) => void;
  setObsConfig: (patch: Partial<Pick<PersistedPrefs, "obsLayout" | "obsAutoHide" | "obsShowLyrics" | "obsShowEq" | "obsShowProgress" | "obsAlign">>) => void;
  setSoloistEnabled: (enabled: boolean) => void;
  setSoloistWsUrl: (url: string) => void;
  resetCustomizations: () => void;

  setAmbientOpen: (open: boolean) => void;
  setMiniMode: (enabled: boolean) => void;
  setActiveAccentHex: (hex: string) => void;
}

const initialPrefs = loadPrefs();
applyAppearanceToDocument(initialPrefs);

export const useAppStore = create<AppStore>((set, get) => {
  const updatePrefs = (patch: Partial<PersistedPrefs>) => {
    const state = get();
    const next: PersistedPrefs = {
      theme: patch.theme ?? state.theme,
      uiStyle: patch.uiStyle ?? state.uiStyle,
      accent: patch.accent ?? state.accent,
      dynamicColors: patch.dynamicColors ?? state.dynamicColors,
      adaptiveControls: patch.adaptiveControls ?? state.adaptiveControls,
      ambientMotion: patch.ambientMotion ?? state.ambientMotion,
      glassIntensity: patch.glassIntensity ?? state.glassIntensity,
      coverShape: patch.coverShape ?? state.coverShape,
      widgetLayout: patch.widgetLayout ?? state.widgetLayout,
      pillSingleLyric: patch.pillSingleLyric ?? state.pillSingleLyric,
      animateWidgetLyrics: patch.animateWidgetLyrics ?? state.animateWidgetLyrics,
      idleIndicator: patch.idleIndicator ?? state.idleIndicator,
      showDeskThingControls: patch.showDeskThingControls ?? state.showDeskThingControls,
      animationPreset: patch.animationPreset ?? state.animationPreset,
      lyricsSize: patch.lyricsSize ?? state.lyricsSize,
      lyricsOffsetMs: patch.lyricsOffsetMs ?? state.lyricsOffsetMs,
      showKaraokeInterludes: patch.showKaraokeInterludes ?? state.showKaraokeInterludes,
      obsLayout: patch.obsLayout ?? state.obsLayout,
      obsAutoHide: patch.obsAutoHide ?? state.obsAutoHide,
      obsShowLyrics: patch.obsShowLyrics ?? state.obsShowLyrics,
      obsShowEq: patch.obsShowEq ?? state.obsShowEq,
      obsShowProgress: patch.obsShowProgress ?? state.obsShowProgress,
      obsAlign: patch.obsAlign ?? state.obsAlign,
      soloistEnabled: patch.soloistEnabled ?? state.soloistEnabled,
      soloistWsUrl: patch.soloistWsUrl ?? state.soloistWsUrl,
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
      const updated = [...history.slice(0, historyIndex + 1), next];
      set({ route: next, history: updated, historyIndex: updated.length - 1 });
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
    setGlassIntensity: (glassIntensity) => updatePrefs({ glassIntensity }),
    setCoverShape: (coverShape) => updatePrefs({ coverShape }),
    setWidgetLayout: (widgetLayout) => updatePrefs({ widgetLayout }),
    setPillSingleLyric: (pillSingleLyric) => updatePrefs({ pillSingleLyric }),
    setAnimateWidgetLyrics: (animateWidgetLyrics) => updatePrefs({ animateWidgetLyrics }),
    setIdleIndicator: (idleIndicator) => updatePrefs({ idleIndicator }),
    setShowDeskThingControls: (showDeskThingControls) => updatePrefs({ showDeskThingControls }),
    setAnimationPreset: (animationPreset) => updatePrefs({ animationPreset }),
    setLyricsSize: (lyricsSize) => updatePrefs({ lyricsSize }),
    setLyricsOffsetMs: (lyricsOffsetMs) =>
      updatePrefs({ lyricsOffsetMs: Math.max(-2000, Math.min(2000, lyricsOffsetMs)) }),
    setShowKaraokeInterludes: (showKaraokeInterludes) => updatePrefs({ showKaraokeInterludes }),
    setObsConfig: (patch) => updatePrefs(patch),
    setSoloistEnabled: (soloistEnabled) => updatePrefs({ soloistEnabled }),
    setSoloistWsUrl: (soloistWsUrl) => updatePrefs({ soloistWsUrl }),
    resetCustomizations: () => updatePrefs(DEFAULT_PREFS),

    setAmbientOpen: (ambientOpen) => set({ ambientOpen }),
    setMiniMode: (miniMode) => {
      set({ miniMode, ...(miniMode ? { ambientOpen: false } : {}) });
      if (isTauriRuntime()) {
        invoke("set_mini_mode", { enabled: miniMode }).catch(() => {});
      }
    },
    setActiveAccentHex: (activeAccentHex) => set({ activeAccentHex }),
  };
});
