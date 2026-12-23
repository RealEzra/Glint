import { getCurrentWindow } from "@tauri-apps/api/window";
import { openUrl } from "@tauri-apps/plugin-opener";

export interface ShizukuStatus {
  installed: boolean;
  binderReady: boolean;
  granted: boolean;
  uid: number;
  version: number;
  mode: "root" | "adb" | "other" | "none";
  userServiceBound: boolean;
  canDrawOverlays: boolean;
}

export interface ShizukuExecResult {
  ok: boolean;
  exitCode: number;
  stdout: string;
  stderr: string;
}

export interface AndroidAudioHud {
  outputDevice: string;
  deviceType: "bluetooth" | "usb" | "wired" | "speaker";
  btCodec: string;
  sampleRateHz: number;
  bitDepth: number;
  privileged: boolean;
  badge: string;
}

export interface AndroidMediaBridge {
  isAndroidNative: () => boolean;
  hasNotificationAccess: () => boolean;
  openNotificationAccessSettings: () => void;
  getMediaSessionJson: () => string;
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
  readLocalLibraryBatch?: (index: number) => string;
  /** Answers with a "glint-local-cover" event. */
  requestLocalCover?: (requestId: number, mediaId: number) => void;
  startLocalPlayback?: (json: string) => void;
  addLocalTracks?: (json: string, next: boolean) => void;
  controlLocalPlayback?: (action: string, value: string) => void;
  getLocalPlaybackJson?: () => string;
  getLocalQueueJson?: () => string;
  setAppIcon?: (iconId: string) => boolean;
  getShizukuStatusJson?: () => string;
  requestShizukuPermission?: () => boolean;
  shizukuGrantNotificationAccess?: () => string;
  shizukuWhitelistBattery?: () => string;
  shizukuGrantOverlayPermission?: () => string;
  shizukuSetDoNotDisturb?: (enabled: boolean) => string;
  shizukuGetAudioHudJson?: () => string;
  shizukuExecJson?: (command: string) => string;
  getSafeAreaJson?: () => string;
  setFullscreen?: (enabled: boolean, lightTheme: boolean) => void;
  setImmersiveDockMode?: (enabled: boolean, toggleDnd: boolean) => boolean;
}

export function getShizukuStatus(): ShizukuStatus | null {
  const bridge = getAndroidBridge();
  if (!bridge?.getShizukuStatusJson) return null;
  try {
    return JSON.parse(bridge.getShizukuStatusJson()) as ShizukuStatus;
  } catch {
    return null;
  }
}

export function getAndroidAudioHud(): AndroidAudioHud | null {
  const bridge = getAndroidBridge();
  if (!bridge?.shizukuGetAudioHudJson) return null;
  try {
    return JSON.parse(bridge.shizukuGetAudioHudJson()) as AndroidAudioHud;
  } catch {
    return null;
  }
}

export function parseShizukuExec(raw?: string): ShizukuExecResult {
  if (!raw) {
    return { ok: false, exitCode: -1, stdout: "", stderr: "Shizuku bridge unavailable" };
  }
  try {
    return JSON.parse(raw) as ShizukuExecResult;
  } catch {
    return { ok: false, exitCode: -1, stdout: "", stderr: "Invalid Shizuku response" };
  }
}

declare global {
  interface Window {
    __GLINT_ANDROID__?: AndroidMediaBridge;
  }
}

export function isTauriRuntime(): boolean {
  return typeof window !== "undefined" && "__TAURI_INTERNALS__" in window;
}

/** True only in the desktop app's main window, not the mini player, a browser, or Android. */
export function isMainWindow(): boolean {
  if (!isTauriRuntime() || isAndroidRuntime()) return false;
  try {
    return getCurrentWindow().label === "main";
  } catch {
    return false;
  }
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

/** macOS has no way for Glint to read what other apps play. */
export function canFollowOtherApps(): boolean {
  return !/Mac/.test(navigator.platform);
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
