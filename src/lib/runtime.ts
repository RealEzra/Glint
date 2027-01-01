import { getCurrentWindow } from "@tauri-apps/api/window";
import { openUrl } from "@tauri-apps/plugin-opener";

export interface AndroidMediaBridge {
  isAndroidNative: () => boolean;
  hasNotificationAccess: () => boolean;
  openNotificationAccessSettings: () => void;
  /** Leaves the cover out when its key is the known one. */
  getMediaSessionJson: (knownCover: number) => string;
  togglePlay: () => boolean;
  nextTrack: () => boolean;
  previousTrack: () => boolean;
  seekMs: (positionMs: number) => boolean;
  setVolume: (percent: number) => boolean;
  getAudioPermissionState?: () => "granted" | "pending" | "denied";
  requestAudioPermission?: () => void;
  startAudioVisualizer?: () => boolean;
  stopAudioVisualizer?: () => void;
  readAudioVisualizerFrame?: () => string;
  getMusicPermissionState?: () => "granted" | "denied";
  requestMusicPermission?: () => void;
  /** Answers with a "glint-local-library" event, then the batches can be read. */
  requestLocalLibrary?: (requestId: number, includeShort: boolean) => void;
  /** Each batch can be read once. */
  readLocalLibraryBatch?: (index: number) => string;
  /** Changes when music was added, changed or removed. */
  getMusicVersion?: () => string;
  /** Answers with a "glint-local-cover" event. */
  requestLocalCover?: (requestId: number, mediaId: number) => void;
  /** Answers with a "glint-song-file" event. */
  requestSongFile?: (requestId: number, path: string, lyrics: boolean) => void;
  getLyricsFolderJson?: () => string;
  /** Answers with a "glint-lyrics-folder" event. */
  chooseLyricsFolder?: () => void;
  forgetLyricsFolder?: () => void;
  startLocalPlayback?: (json: string) => void;
  addLocalTracks?: (json: string, next: boolean) => void;
  controlLocalPlayback?: (action: string, value: string) => void;
  getLocalPlaybackJson?: () => string;
  getLocalQueueJson?: () => string;
  /** The whole queue, as a QueueSnapshot. "null" when there's none. */
  getSavedQueueJson?: () => string;
  /** The queue from last time in short: {track, upcoming}, or "null". */
  getQueueOfferJson?: () => string;
  resumeSavedQueue?: (json: string) => void;
  forgetSavedQueue?: () => void;
  setAppIcon?: (iconId: string) => boolean;
  getPhoneSetupJson?: () => string;
  openPhoneSetup?: (item: string) => void;
  getShizukuStatusJson?: () => string;
  requestShizukuPermission?: () => boolean;
  openShizuku?: () => void;
  /** Answers with a "glint-shizuku" event. */
  runShizuku?: (requestId: number, action: string, value: string) => void;
  /** Asks where to save, then answers with a "glint-file-saved" event. PNG files are sent as base64. */
  saveFile?: (name: string, contents: string) => void;
  getSafeAreaJson?: () => string;
  setFullscreen?: (enabled: boolean, lightTheme: boolean) => void;
  /** What songs come out of right now, such as the name of a headset. Empty when that isn't known. */
  getOutputName?: () => string;
  /** How often the screen refreshes while Glint is open. 0 leaves it to Android. */
  limitRefreshRate?: (hz: number) => void;
  /** Keeps the page's background as #rrggbb for the next start. */
  rememberBackground?: (color: string) => void;
  /** Keeps Glint running with the screen off, and sends a "glint-jam-tick" event every second meanwhile. */
  setInJam?: (on: boolean) => void;
  /** Sends the lock screen's Next, Previous and seeking as "glint-media-button" events instead of doing them. */
  setJamButtons?: (on: boolean) => void;
  /** Connects to a Jam and answers with "glint-jam-socket" events. */
  openJamSocket?: (id: number, code: string) => void;
  sendJamSocket?: (id: number, text: string) => void;
  closeJamSocket?: (id: number) => void;
  setDock?: (enabled: boolean, quiet: boolean, brightness: number, landscape: boolean) => void;
  setOpenOnCharge?: (enabled: boolean) => void;
  /** True once after the charger opened Glint. */
  takeDockRequest?: () => boolean;
  /** Goes to the home screen and keeps Glint running, like Back does in other apps. */
  leaveApp?: () => void;
  /** A DevState, for index.html. */
  getDevJson?: () => string;
  /** Stops everything of Glint and opens it again. */
  restartApp?: () => void;
}

declare global {
  interface Window {
    __GLINT_ANDROID__?: AndroidMediaBridge;
  }
}

export function isTauriRuntime(): boolean {
  return typeof window !== "undefined" && "__TAURI_INTERNALS__" in window;
}

/** True only in the desktop app's main window, not the mini widget, a browser, or Android. */
export function isMainWindow(): boolean {
  if (!isTauriRuntime() || isAndroidRuntime()) return false;
  try {
    return getCurrentWindow().label === "main";
  } catch {
    return false;
  }
}

/** True only in the desktop app's floating mini widget. */
export function isMiniWindow(): boolean {
  if (!isTauriRuntime()) return false;
  try {
    return getCurrentWindow().label === "mini";
  } catch {
    return false;
  }
}

/** True only in the desktop app's window for a TV or second display. */
export function isTvWindow(): boolean {
  if (!isTauriRuntime()) return false;
  try {
    return getCurrentWindow().label === "tv";
  } catch {
    return false;
  }
}

/** Whether to show the pages that need the desktop app. The web demo has them too, with made-up answers from `@/lib/native`. */
export function hasDesktopPages(): boolean {
  return isMainWindow() || isDemoMode();
}

/** Whether this window has its own music library: the desktop main window, the Android app, or the web demo. */
export function canPlayLocal(): boolean {
  return isMainWindow() || isDemoMode() || Boolean(getAndroidBridge()?.startLocalPlayback);
}

export function getAndroidBridge(): AndroidMediaBridge | null {
  if (typeof window === "undefined") return null;
  const bridge = window.__GLINT_ANDROID__;
  if (bridge && typeof bridge.getMediaSessionJson === "function") {
    return bridge;
  }
  return null;
}

export function isAndroidRuntime(): boolean {
  if (getAndroidBridge()) return true;
  if (isTauriRuntime() && typeof navigator !== "undefined") {
    return /Android/i.test(navigator.userAgent);
  }
  return false;
}

/** The Car Thing's screen. It has buttons of its own, unlike a phone or tablet. */
export const isCarThingSize = (width: number, height: number) => width === 800 && height === 480;

/** Phones and tablets, whichever way they're held. iPads say they're a Mac, but Macs have no touch screen. */
export const isHandheld = (userAgent: string, touchPoints: number) =>
  /Android|iPhone|iPad|iPod|Mobile/i.test(userAgent) || (userAgent.includes("Macintosh") && touchPoints > 1);

/** Whether the playback buttons can be left out. Only the Car Thing works without them, and previews of it. */
export const canHideButtons = (screen: { ambient: boolean; portrait: boolean; carThing: boolean }) =>
  screen.carThing && !screen.ambient && !screen.portrait;

/** On a Mac, Glint can only follow the apps that let it, and macOS asks before it does. */
export function isMac(): boolean {
  return /Mac/.test(navigator.platform);
}

export function isDemoMode(): boolean {
  if (isTauriRuntime()) return false;
  const env = (import.meta as unknown as { env?: Record<string, string | undefined> }).env;
  if (env?.VITE_DEMO_MODE === "true") return true;
  if (typeof window !== "undefined") {
    return new URLSearchParams(window.location.search).get("demo") === "1";
  }
  return false;
}

export async function openExternalUrl(url: string): Promise<void> {
  if (isTauriRuntime()) {
    await openUrl(url);
  } else {
    window.open(url, "_blank", "noopener,noreferrer");
  }
}
