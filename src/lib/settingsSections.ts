import { OBS_DEFAULTS } from "@/lib/obs";
import type { AppPrefs } from "@/store/appStore";

export type SettingsSection =
  | "appearance" | "player" | "lyrics" | "visualizer" | "sound" | "mini" | "deskthing" | "obs" | "soloist" | "sharing" | "system" | "shortcuts";

/** What "Reset" covers in each part of Settings. Things people made or typed in, like saved visualizers and the Soloist key, are left out. */
export const SECTION_PREFS: Record<SettingsSection, (keyof AppPrefs)[]> = {
  appearance: [
    "theme", "uiStyle", "accent", "dynamicColors", "adaptiveControls", "glassIntensity", "customTheme",
    "appBackdrop", "ambientMotion", "partyMode", "surprises", "followSystemMotion", "animationPreset", "appIcon", "appIconUseThemeColor", "appIconColor",
  ],
  player: ["widgetLayout", "coverShape", "ambientAutoHide", "seekShape"],
  sound: ["equalizerOn", "equalizerGains", "playbackSpeed", "crossfade", "transition", "evenVolume"],
  mini: ["miniLayout", "miniStyle", "miniShape", "miniOpacity", "miniOnTop", "miniLocked", "miniAtStart"],
  lyrics: [
    "ambientLyrics", "lyricsSize", "lyricsOffsetMs", "pillSingleLyric", "animateWidgetLyrics", "showKaraokeInterludes", "romanizedLyrics", "furigana", "idleIndicator",
  ],
  visualizer: ["backgroundEffect", "visualizerOptions", "visualizerFps", "beatSync", "pulseStrength", "followMood", "eqStyle", "eqPreset", "eqBands", "eqBarCount", "eqMirrored", "eqPeakCaps"],
  system: ["androidFullscreen", "enableDevUpdates", "nerdStats", "nerdFps", "nerdCredits", "onlineCredits", "closeToTray", "shizukuDockMode", "shizukuDockDnd", "dockOnCharge", "dockLandscape", "dockBrightness"],
  sharing: ["discordStatus"],
  shortcuts: ["shortcutsOn", "shortcuts"],
  obs: Object.keys(OBS_DEFAULTS) as (keyof typeof OBS_DEFAULTS)[],
  soloist: ["soloistEnabled", "soloistWsUrl", "soloistAutoStart", "soloistDeviceName"],
  deskthing: ["deskThingLayout", "showDeskThingControls", "tv"],
};
