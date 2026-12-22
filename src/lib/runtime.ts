import { openUrl } from "@tauri-apps/plugin-opener";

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
  setAppIcon?: (iconId: string) => boolean;
}

declare global {
  interface Window {
    __GLINT_ANDROID__?: AndroidMediaBridge;
  }
}

export function isTauriRuntime(): boolean {
  return typeof window !== "undefined" && "__TAURI_INTERNALS__" in window;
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
