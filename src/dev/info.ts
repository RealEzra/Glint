/** What this Glint is and what it can do, for someone who looks into a bug. */
import { version } from "../../package.json";
import { devState } from "@/lib/dev/devState";
import { invoke } from "@/lib/ipc";
import { isAndroidRuntime, isDemoMode, isTauriRuntime } from "@/lib/runtime";

export type Facts = Record<string, string | number | boolean>;
export interface Info {
  glint: Facts;
  system: Facts;
  storage: Facts;
  permissions: Facts;
  works: Facts;
}

export const readableBytes = (bytes: number) => (bytes < 1024 ? `${bytes} bytes` : bytes < 1048576 ? `${(bytes / 1024).toFixed(1)} KB` : `${(bytes / 1048576).toFixed(1)} MB`);

interface AppInfo {
  version: string;
  system: string;
  webView: string;
  settingsFile: string;
  dataFolder: string;
  dataBytes: number;
}

async function permissions(): Promise<Facts> {
  const found: Facts = {};
  for (const name of ["microphone", "notifications", "persistent-storage", "screen-wake-lock", "clipboard-write"]) {
    try {
      found[name] = (await navigator.permissions.query({ name: name as PermissionName })).state;
    } catch {
      // This browser doesn't know it
    }
  }
  const bridge = window.__GLINT_ANDROID__;
  if (bridge) {
    found["notification access"] = bridge.hasNotificationAccess();
    if (bridge.getAudioPermissionState) found["record audio"] = bridge.getAudioPermissionState();
    if (bridge.getMusicPermissionState) found["music files"] = bridge.getMusicPermissionState();
  }
  return found;
}

function works(): Facts {
  const has = (run: () => unknown) => {
    try {
      return Boolean(run());
    } catch {
      return false;
    }
  };
  const w = window as unknown as Record<string, unknown>;
  return {
    WebGL: has(() => document.createElement("canvas").getContext("webgl2")),
    WebGPU: "gpu" in navigator,
    "audio worklets": "AudioWorkletNode" in w,
    "video encoder": "VideoEncoder" in w,
    "choosing a speaker": has(() => "setSinkId" in HTMLMediaElement.prototype),
    "staying awake": "wakeLock" in navigator,
    "media keys": "mediaSession" in navigator,
    "picture in picture": "documentPictureInPicture" in w,
    "MIDI controllers": "requestMIDIAccess" in navigator,
    "view transitions": "startViewTransition" in document,
    "sharing files": "canShare" in navigator,
    "mixing colors": has(() => CSS.supports("color", "color-mix(in oklab, red, blue)")),
    "reduced motion": matchMedia("(prefers-reduced-motion: reduce)").matches,
  };
}

export async function readInfo(): Promise<Info> {
  const app = isTauriRuntime() ? await invoke<AppInfo>("get_dev_info").catch(() => null) : null;
  const estimate = await navigator.storage?.estimate?.().catch(() => undefined);
  let saved = 0;
  for (let i = 0; i < localStorage.length; i++) {
    const key = localStorage.key(i) ?? "";
    saved += key.length + (localStorage.getItem(key)?.length ?? 0);
  }
  const { development, testData } = devState();
  return {
    glint: {
      version: app?.version ?? version,
      build: development ? "development" : "release",
      runs: isDemoMode() ? "demo" : isAndroidRuntime() ? "Android app" : isTauriRuntime() ? "desktop app" : "web player",
      data: isDemoMode() ? "made up" : testData ? "test data" : "my data",
      ...(app && { "data folder": app.dataFolder, "dev tools file": app.settingsFile }),
    },
    system: {
      ...(app && { system: app.system, "web view": app.webView }),
      browser: navigator.userAgent,
      language: navigator.language,
      "time zone": Intl.DateTimeFormat().resolvedOptions().timeZone,
      window: `${innerWidth} × ${innerHeight} at ${devicePixelRatio}x`,
      screen: `${screen.width} × ${screen.height}`,
      "processor cores": navigator.hardwareConcurrency,
      online: navigator.onLine,
    },
    storage: {
      settings: readableBytes(saved * 2),
      ...(estimate?.usage !== undefined && { "history and caches": readableBytes(estimate.usage) }),
      ...(estimate?.quota !== undefined && { "room for them": readableBytes(estimate.quota) }),
      ...(app && { "Glint's files": readableBytes(app.dataBytes) }),
    },
    permissions: await permissions(),
    works: works(),
  };
}
