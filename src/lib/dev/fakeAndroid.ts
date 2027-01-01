/**
 * Lets the demo on a developer's computer show the Android app, with `?android=1` in the address. Stands in for the
 * bridge that the real app gives the page. Has to come before everything that asks whether this is Android.
 */
import type { AndroidMediaBridge } from "@/lib/runtime";

const ANSWERS: Partial<AndroidMediaBridge> = {
  isAndroidNative: () => true,
  hasNotificationAccess: () => true,
  getMediaSessionJson: () => JSON.stringify({ active: false }),
  getAudioPermissionState: () => "granted",
  getMusicPermissionState: () => "granted",
  getMusicVersion: () => "1",
  getLocalQueueJson: () => "[]",
  getSavedQueueJson: () => "null",
  getQueueOfferJson: () => "null",
  getLocalPlaybackJson: () => "null",
  getLyricsFolderJson: () => "null",
  getPhoneSetupJson: () => "{}",
  getShizukuStatusJson: () => "{}",
  getSafeAreaJson: () => JSON.stringify({ top: 24, right: 0, bottom: 24, left: 0 }),
  getOutputName: () => "Headphones",
  readAudioVisualizerFrame: () => "",
  takeDockRequest: () => false,
};

const env = (import.meta as unknown as { env?: { DEV?: boolean } }).env;
if (env?.DEV && typeof window !== "undefined" && !("__TAURI_INTERNALS__" in window) && new URLSearchParams(window.location.search).get("android") === "1") {
  // Everything else does nothing, like a phone that doesn't answer
  window.__GLINT_ANDROID__ = new Proxy(ANSWERS, { get: (known, name) => known[name as keyof AndroidMediaBridge] ?? (name === "getDevJson" ? undefined : () => undefined), has: () => true }) as AndroidMediaBridge;
}
