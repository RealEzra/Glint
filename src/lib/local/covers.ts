import { invoke } from "@tauri-apps/api/core";
import { requestAndroidCover } from "@/lib/local/androidLibrary";
import type { LocalTrack } from "@/lib/local/types";
import { demoCover } from "@/lib/demo/demoLibrary";
import { isAndroidRuntime, isDemoMode } from "@/lib/runtime";

const COVER_SIZE = 384;
const CACHE_LIMIT = 400;
/** Covers read at the same time, so fast scrolling doesn't flood the disk. */
const MAX_ACTIVE = 4;

const cache = new Map<string, Promise<string | null>>();
const waiting: (() => void)[] = [];
let active = 0;

/** Cover art as a small data URL, so the OBS and LAN pages can show it too. */
export function loadLocalCover(track: LocalTrack): Promise<string | null> {
  const key = track.album ? `${track.albumArtist || track.artist}|${track.album}` : track.path;
  let cover = cache.get(key);
  if (cover) {
    // Move to the end, so the oldest unused cover is dropped first
    cache.delete(key);
  } else {
    cover = limited(() => readCover(track)).catch(() => null);
  }
  cache.set(key, cover);
  if (cache.size > CACHE_LIMIT) cache.delete(cache.keys().next().value!);
  return cover;
}

async function readCover(track: LocalTrack): Promise<string | null> {
  if (isDemoMode()) return demoCover(track);
  // Android shrinks its covers before sending them
  if (isAndroidRuntime()) return track.mediaId ? requestAndroidCover(track.mediaId) : null;
  const url = await invoke<string | null>("get_local_cover", { path: track.path });
  return url ? shrinkImage(url) : null;
}

/** Runs the newest request first, because that's what is on screen. */
async function limited<T>(work: () => Promise<T>): Promise<T> {
  if (active >= MAX_ACTIVE) await new Promise<void>((resolve) => waiting.push(resolve));
  active++;
  try {
    return await work();
  } finally {
    active--;
    waiting.pop()?.();
  }
}

function shrinkImage(url: string): Promise<string | null> {
  return new Promise((resolve) => {
    const img = new Image();
    img.onload = () => {
      const scale = Math.min(1, COVER_SIZE / Math.max(img.width, img.height));
      const canvas = document.createElement("canvas");
      canvas.width = Math.max(1, Math.round(img.width * scale));
      canvas.height = Math.max(1, Math.round(img.height * scale));
      const ctx = canvas.getContext("2d");
      if (!ctx) return resolve(null);
      ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
      resolve(canvas.toDataURL("image/jpeg", 0.85));
    };
    img.onerror = () => resolve(null);
    img.src = url;
  });
}
