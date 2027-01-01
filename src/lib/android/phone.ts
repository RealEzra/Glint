import { request } from "@/lib/android/request";
import { getAndroidBridge } from "@/lib/runtime";

export type PhoneItem = "notifications" | "audio" | "music" | "battery" | "dnd" | "overlay";
export type PhoneSetup = Record<PhoneItem, boolean>;

export interface ShizukuStatus {
  installed: boolean;
  running: boolean;
  granted: boolean;
  /** Changing one app's volume needs Android 13 or newer. */
  appVolume: boolean;
}

export interface AudioDetails {
  outputDevice: string;
  privileged: boolean;
  badge: string;
}

export interface AppVolume {
  app: string;
  label: string;
  volume: number;
}

function parse<T>(raw?: string): T | null {
  try {
    return raw ? (JSON.parse(raw) as T) : null;
  } catch {
    return null;
  }
}

export const getPhoneSetup = () => parse<PhoneSetup>(getAndroidBridge()?.getPhoneSetupJson?.());
export const getShizukuStatus = () => parse<ShizukuStatus>(getAndroidBridge()?.getShizukuStatusJson?.());

/** Shizuku commands can take seconds, so Android answers later instead of holding up the page. */
function run<T>(action: string, value: string, read: (detail: any) => T): Promise<T> {
  const bridge = getAndroidBridge();
  if (!bridge?.runShizuku) return Promise.reject(new Error("This needs the Android app."));
  return request("glint-shizuku", (id) => bridge.runShizuku!(id, action, value), read);
}

export const readAudioDetails = () => run("audio", "", (detail) => detail as AudioDetails);

export const readAppVolumes = () => run("volumes", "", (detail) => (detail.ok ? (detail.apps as AppVolume[]) : []));

export const setAppVolume = (app: string, volume: number) => run("volume", `${app}=${volume}`, (detail) => Boolean(detail.ok));

/** Allows items through Shizuku. Returns the ones Android still doesn't allow. */
export const allowWithShizuku = (items: PhoneItem[]) =>
  run("allow", items.join(","), (detail) => (detail.failed ?? items) as PhoneItem[]);

/** Allows one thing: through Shizuku when it's ready, otherwise by showing Android's own prompt or page. */
export async function allowOnPhone(item: PhoneItem): Promise<void> {
  const bridge = getAndroidBridge();
  if (!bridge) return;
  if (getShizukuStatus()?.granted) {
    const failed = await allowWithShizuku([item]).catch(() => [item]);
    if (failed.length === 0) return;
  }
  if (item === "audio") bridge.requestAudioPermission?.();
  else if (item === "music") bridge.requestMusicPermission?.();
  else bridge.openPhoneSetup?.(item);
}
