import type { SettingsTab } from "@/store/appStore";

export interface SettingsEntry {
  label: string;
  /** Other words people might search for. */
  keywords: string;
  tab: SettingsTab;
  /** The row to jump to. Without one, search only opens the tab. */
  id?: string;
  only?: "android" | "desktop";
}

export const SETTINGS_INDEX: SettingsEntry[] = [
  { label: "Dark mode", keywords: "light theme night brightness", tab: "general", id: "setting-dark-mode" },
  { label: "Design theme", keywords: "style look glass material brutalist fluent swiss hi-fi", tab: "general", id: "setting-design-theme" },
  { label: "Accent color", keywords: "colour palette", tab: "general", id: "setting-accent-color" },
  { label: "Full screen", keywords: "status navigation bars", tab: "general", id: "setting-full-screen", only: "android" },
  { label: "Custom theme", keywords: "corner radius border opacity tint", tab: "general", id: "setting-custom-theme-studio" },
  { label: "App icon", keywords: "logo", tab: "general", id: "setting-app-icon" },
  { label: "Dynamic album colors", keywords: "colour cover art tint", tab: "general", id: "setting-dynamic-album-colors" },
  { label: "Background motion", keywords: "animation gradient ambient", tab: "general", id: "setting-ambient-background-motion" },
  { label: "Reduce motion", keywords: "accessibility animation system", tab: "general", id: "setting-follow-the-systems-motion-setting" },
  { label: "Animation feel", keywords: "expressive smooth minimal", tab: "general", id: "setting-animation-feel" },
  { label: "Album cover shape", keywords: "vinyl circle square rounded", tab: "general", id: "setting-album-cover-shape" },
  { label: "Player widget style", keywords: "layout deck pill big art", tab: "general", id: "setting-player-widget-style" },
  { label: "Lyric line in the Pill Player", keywords: "lyrics widget", tab: "general", id: "setting-single-lyric-line-in-pill-player" },
  { label: "Animate lyrics in widgets", keywords: "karaoke", tab: "general", id: "setting-animate-lyrics-in-widget-views" },
  { label: "Lyric gap indicator", keywords: "dots equalizer instrumental", tab: "general", id: "setting-lyric-gap-indicator" },
  { label: "On-screen DeskThing controls", keywords: "car thing buttons", tab: "general", id: "setting-show-on-screen-deskthing-controls", only: "desktop" },
  { label: "Lyrics size", keywords: "text font karaoke bigger smaller", tab: "general", id: "setting-lyrics-size" },
  { label: "Dots during instrumental parts", keywords: "lyrics interlude ellipsis", tab: "general", id: "setting-instrumental-ellipsis-interludes" },
  { label: "Visualizer", keywords: "spectrum wave rings embers starfield neon grid orb background effect equalizer eq", tab: "general", id: "setting-background-visualizer" },
  { label: "Visualizer sound source", keywords: "system audio loopback microphone sensitivity", tab: "general", id: "setting-visualizer-audio" },
  { label: "Shizuku dock mode", keywords: "screen awake", tab: "general", id: "setting-immersive-dock-mode", only: "android" },
  { label: "Do Not Disturb while docked", keywords: "notifications shizuku", tab: "general", id: "setting-auto-do-not-disturb-in-dock-mode", only: "android" },
  { label: "Clear cached lyrics", keywords: "storage delete", tab: "general", id: "setting-clear-cached-lyrics" },
  { label: "Check for updates", keywords: "version upgrade", tab: "general", id: "setting-automatic-updates", only: "desktop" },
  { label: "Dev updates", keywords: "beta prerelease channel early", tab: "general", id: "setting-include-dev-prereleases", only: "desktop" },
  { label: "Keyboard shortcuts", keywords: "hotkeys global keys", tab: "general", id: "setting-hotkeys", only: "desktop" },
  { label: "Media bridge", keywords: "port server source smtc mpris", tab: "general", id: "setting-media-bridge" },
  { label: "Spotify Soloist", keywords: "queue api key download start connect", tab: "soloist", only: "desktop" },
  { label: "Stream overlay", keywords: "obs widget browser source twitch layout font", tab: "obs", only: "desktop" },
  { label: "Phone, tablet and Car Thing", keywords: "deskthing lan address other screens", tab: "deskthing", only: "desktop" },
];

/** Settings that contain every word typed, best matches first. */
export function searchSettings(query: string, platform: "android" | "desktop"): SettingsEntry[] {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  if (words.length === 0) return [];
  const inLabel = (e: SettingsEntry) => words.every((w) => e.label.toLowerCase().includes(w));
  return SETTINGS_INDEX.filter(
    (e) => (!e.only || e.only === platform) && words.every((w) => `${e.label} ${e.keywords}`.toLowerCase().includes(w))
  ).sort((a, b) => Number(inLabel(b)) - Number(inLabel(a)));
}
