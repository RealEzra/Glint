import type { AppPrefs } from "@/store/appStore";

export type SettingsSection = "appearance" | "player" | "lyrics" | "visualizer" | "system" | "soloist" | "deskthing";

/** What "Reset" covers in each part of Settings. Things people made or typed in, like saved visualizers and the Soloist key, are left out. */
export const SECTION_PREFS: Record<SettingsSection, (keyof AppPrefs)[]> = {
  appearance: [
    "theme", "uiStyle", "accent", "dynamicColors", "adaptiveControls", "glassIntensity", "customTheme",
    "ambientMotion", "followSystemMotion", "animationPreset", "appIcon", "appIconUseThemeColor", "appIconColor",
  ],
  player: [
    "equalizerOn", "equalizerGains", "playbackSpeed", "crossfade", "evenVolume", "widgetLayout", "coverShape", "ambientAutoHide",
    "miniLayout", "miniStyle", "miniShape", "miniOpacity", "miniOnTop", "miniLocked", "miniAtStart",
  ],
  lyrics: [
    "ambientLyrics", "lyricsSize", "lyricsOffsetMs", "pillSingleLyric", "animateWidgetLyrics", "showKaraokeInterludes", "romanizedLyrics", "idleIndicator",
  ],
  visualizer: ["backgroundEffect", "visualizerOptions", "visualizerFps", "beatSync", "eqStyle", "eqPreset", "eqBands", "eqBarCount", "eqMirrored", "eqPeakCaps"],
  system: ["androidFullscreen", "enableDevUpdates", "nerdStats", "nerdFps", "nerdCredits", "discordStatus", "closeToTray", "shortcutsOn", "shortcuts", "shizukuDockMode", "shizukuDockDnd", "dockOnCharge", "dockLandscape", "dockBrightness"],
  soloist: ["soloistEnabled", "soloistWsUrl", "soloistAutoStart", "soloistDeviceName"],
  deskthing: ["deskThingLayout", "showDeskThingControls"],
};
