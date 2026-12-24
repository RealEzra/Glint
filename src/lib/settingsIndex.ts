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

export const SETTINGS_TAB_NAMES: Record<SettingsTab, string> = {
  appearance: "Appearance",
  player: "Player",
  lyrics: "Lyrics",
  visualizer: "Visualizer",
  system: "System",
  soloist: "Soloist",
  obs: "Stream overlay",
  deskthing: "Other screens",
};

export const SETTINGS_INDEX: SettingsEntry[] = [
  { label: "Dark mode", keywords: "light theme night brightness", tab: "appearance", id: "setting-dark-mode" },
  { label: "Design theme", keywords: "style look glass material brutalist fluent swiss hi-fi", tab: "appearance", id: "setting-design-theme" },
  { label: "Accent color", keywords: "colour palette album cover art dynamic adaptive tint", tab: "appearance", id: "setting-accent-color" },
  { label: "Custom theme", keywords: "corner radius border opacity tint colour", tab: "appearance", id: "setting-custom-theme" },
  { label: "Animation feel", keywords: "expressive bouncy smooth minimal", tab: "appearance", id: "setting-animation-feel" },
  { label: "Moving backgrounds", keywords: "motion animation gradient ambient", tab: "appearance", id: "setting-ambient-background-motion" },
  { label: "Reduce motion", keywords: "accessibility animation system", tab: "appearance", id: "setting-follow-the-systems-motion-setting" },
  { label: "App icon", keywords: "logo", tab: "appearance", id: "setting-app-icon" },
  { label: "Equalizer", keywords: "eq sound bass treble tone bands presets boost", tab: "player", id: "setting-equalizer" },
  { label: "Playback speed", keywords: "faster slower tempo rate podcast audiobook", tab: "player", id: "setting-playback-speed" },
  { label: "Blend songs together", keywords: "crossfade gapless fade transition overlap mix", tab: "player", id: "setting-crossfade", only: "desktop" },
  { label: "Even out volume", keywords: "replaygain replay gain normalize normalization loudness level sound check loud quiet r128", tab: "player", id: "setting-even-volume" },
  { label: "Ambient layout", keywords: "player widget style split karaoke classic deck pill big art vinyl card", tab: "player", id: "setting-ambient-layout" },
  { label: "Album cover shape", keywords: "vinyl circle square rounded squircle", tab: "player", id: "setting-album-cover-shape" },
  { label: "Hide controls when idle", keywords: "ambient buttons fade auto clean", tab: "player", id: "setting-hide-controls-when-idle" },
  { label: "Mini widget", keywords: "floating glass small window picture in picture pip overlay desktop", tab: "player", id: "setting-mini-widget", only: "desktop" },
  { label: "Widget layout", keywords: "mini bar card large size", tab: "player", id: "setting-mini-layout", only: "desktop" },
  { label: "Widget background", keywords: "mini glass see through transparent opacity blur solid", tab: "player", id: "setting-mini-background", only: "desktop" },
  { label: "Open the widget when Glint starts", keywords: "mini launch startup reopen", tab: "player", id: "setting-mini-at-start", only: "desktop" },
  { label: "Keep the widget on top", keywords: "mini always on top pin", tab: "player", id: "setting-mini-on-top", only: "desktop" },
  { label: "Lock the widget", keywords: "mini position size move resize", tab: "player", id: "setting-mini-locked", only: "desktop" },
  { label: "Lyrics timing", keywords: "sync offset early late delay fix wrong change words", tab: "lyrics", id: "setting-lyrics-timing" },
  { label: "Lyrics size", keywords: "text font karaoke bigger smaller", tab: "lyrics", id: "setting-lyrics-size" },
  { label: "Lyrics in Latin letters", keywords: "romanized romanised romaji pinyin hangul korean japanese chinese russian greek pronunciation transliteration", tab: "lyrics", id: "setting-romanized-lyrics" },
  { label: "Lyrics panel", keywords: "ambient split karaoke show hide", tab: "lyrics", id: "setting-lyrics-panel" },
  { label: "Dots during instrumental parts", keywords: "lyrics interlude ellipsis", tab: "lyrics", id: "setting-instrumental-dots" },
  { label: "Lyric line", keywords: "single pill player widget mini", tab: "lyrics", id: "setting-lyric-line" },
  { label: "Animate the lyric line", keywords: "karaoke words", tab: "lyrics", id: "setting-animate-lyric-line" },
  { label: "Between lyrics", keywords: "gap idle dots equalizer instrumental", tab: "lyrics", id: "setting-lyric-gap-indicator" },
  { label: "Visualizer background", keywords: "spectrum wave rings embers starfield neon grid orb effect equalizer eq aurora", tab: "visualizer", id: "setting-background-visualizer" },
  { label: "React to the music", keywords: "visualizer system audio loopback microphone sensitivity sound source", tab: "visualizer", id: "setting-visualizer-audio" },
  { label: "Visualizer frame rate", keywords: "fps smooth 60 30 battery performance", tab: "visualizer", id: "setting-visualizer-fps" },
  { label: "Follow the beat", keywords: "visualizer bpm tempo sync pulse rhythm", tab: "visualizer", id: "setting-beat-sync" },
  { label: "Full screen", keywords: "status navigation bars", tab: "system", id: "setting-full-screen", only: "android" },
  { label: "Permissions", keywords: "shizuku allow grant notification access microphone music battery", tab: "system", id: "setting-permissions", only: "android" },
  { label: "Dock mode", keywords: "screen awake on stand charging landscape brightness do not disturb notifications", tab: "system", id: "setting-dock-mode", only: "android" },
  { label: "Volume of each app", keywords: "shizuku mixer sound output bluetooth codec", tab: "system", id: "setting-app-volume", only: "android" },
  { label: "Check for updates", keywords: "version upgrade", tab: "system", id: "setting-automatic-updates", only: "desktop" },
  { label: "Changelog", keywords: "whats what's new release notes version history changes about", tab: "system", id: "setting-changelog" },
  { label: "Get test versions", keywords: "beta dev prerelease channel early updates", tab: "system", id: "setting-include-dev-prereleases", only: "desktop" },
  { label: "Start with the computer", keywords: "autostart auto start launch startup boot login sign in open automatically", tab: "system", id: "setting-autostart", only: "desktop" },
  { label: "Close to the tray", keywords: "background minimize hide keep running quit exit window menu bar", tab: "system", id: "setting-close-to-tray", only: "desktop" },
  { label: "Keyboard shortcuts", keywords: "hotkeys global keys change rebind turn off", tab: "system", id: "setting-hotkeys", only: "desktop" },
  { label: "Stats for nerds", keywords: "song details metadata musicbrainz online producer writer bpm key credits codec bitrate fps counter frame rate", tab: "system", id: "setting-nerd-stats" },
  { label: "ListenBrainz", keywords: "scrobble scrobbling last.fm lastfm listening history send plays account token", tab: "system", id: "setting-listenbrainz" },
  { label: "Discord status", keywords: "rich presence rpc listening to profile share activity", tab: "system", id: "setting-discord", only: "desktop" },
  { label: "Save a backup", keywords: "export back up copy settings playlists notes stats history file move computer", tab: "system", id: "setting-backup" },
  { label: "Restore a backup", keywords: "import load recover settings playlists notes stats history file move computer", tab: "system", id: "setting-restore" },
  { label: "Clear saved lyrics", keywords: "cached cache storage delete", tab: "system", id: "setting-clear-cached-lyrics" },
  { label: "Connection details", keywords: "media bridge port server source smtc mpris", tab: "system", id: "setting-media-bridge" },
  { label: "Spotify Soloist", keywords: "queue download connect", tab: "soloist", only: "desktop" },
  { label: "Spotify API key", keywords: "soloist", tab: "soloist", id: "setting-soloist-key", only: "desktop" },
  { label: "Start Soloist with Glint", keywords: "auto start launch", tab: "soloist", id: "setting-soloist-auto-start", only: "desktop" },
  { label: "Stream overlay", keywords: "obs widget browser source twitch layout font", tab: "obs", only: "desktop" },
  { label: "Phone or tablet", keywords: "lan address qr code other screens wifi connect", tab: "deskthing", only: "desktop" },
  { label: "Paired devices", keywords: "pair code pairing phone tablet remove forget security password access", tab: "deskthing", id: "setting-paired-devices", only: "desktop" },
  { label: "Allow all devices without pairing", keywords: "pair code turn off security password network", tab: "deskthing", id: "setting-allow-all-devices", only: "desktop" },
  { label: "OBS on another computer", keywords: "stream overlay pair link second pc", tab: "obs", id: "setting-obs-other-computer", only: "desktop" },
  { label: "Car Thing", keywords: "deskthing screen", tab: "deskthing", only: "desktop" },
  { label: "DeskThing preview layout", keywords: "car thing", tab: "deskthing", id: "setting-deskthing-layout", only: "desktop" },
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
