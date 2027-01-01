import { invoke } from "@tauri-apps/api/core";
import { requestAndroidCover } from "@/lib/local/androidLibrary";
import type { LocalTrack } from "@/lib/local/types";
import { demoCover } from "@/lib/demo/demoLibrary";
import { isAndroidRuntime, isDemoMode } from "@/lib/runtime";
import { fetchServerCover } from "@/lib/server/request";
import { isServerPath, readServerPath } from "@/lib/server/serverSong";

const COVER_SIZE = 384;
const SHARP_SIZE = 1000;
const CACHE_LIMIT = 400;
/** Covers read at the same time, so fast scrolling doesn't flood the disk. */
const MAX_ACTIVE = 4;

const cache = new Map<string, Promise<string | null>>();
const waiting: (() => void)[] = [];
let active = 0;

/** Cover art as a small data URL, so the OBS and LAN pages can show it too. */
export function loadLocalCover(track: LocalTrack): Promise<string | null> {
  const key = coverKey(track);
  let cover = cache.get(key);
  if (cover) {
    // Move to the end, so the oldest unused cover is dropped first
    cache.delete(key);
  } else {
    cover = limited(() => readCover(track)).catch(() => {
      // A server that's away now can have the cover later
      if (isServerPath(track.path)) cache.delete(key);
      return null;
    });
  }
  cache.set(key, cover);
  if (cache.size > CACHE_LIMIT) cache.delete(cache.keys().next().value!);
  return cover;
}

function coverKey(track: LocalTrack): string {
  const onServer = readServerPath(track.path);
  if (onServer) return `server:${onServer.server}|${track.onServer?.albumId ?? track.onServer?.coverId ?? onServer.id}`;
  return track.album ? `${track.albumArtist || track.artist}|${track.album}` : track.path;
}

/** The playing song's cover for large players. The usual one is too small for them. */
export function loadSharpCover(track: LocalTrack): Promise<string | null> {
  return readCover(track, SHARP_SIZE, 0.9).catch(() => null);
}

async function readCover(track: LocalTrack, size = COVER_SIZE, quality = 0.85): Promise<string | null> {
  if (isDemoMode()) return demoCover(track);
  // Android shrinks its covers before sending them
  if (isAndroidRuntime()) return track.mediaId ? requestAndroidCover(track.mediaId) : null;
  const url = isServerPath(track.path) ? await fetchServerCover(track) : await invoke<string | null>("get_local_cover", { path: track.path });
  return url ? shrinkImage(url, size, quality) : null;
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

export function shrinkImage(url: string, size: number, quality: number): Promise<string | null> {
  return new Promise((resolve) => {
    const img = new Image();
    img.onload = () => {
      const scale = Math.min(1, size / Math.max(img.width, img.height));
      const canvas = document.createElement("canvas");
      canvas.width = Math.max(1, Math.round(img.width * scale));
      canvas.height = Math.max(1, Math.round(img.height * scale));
      const ctx = canvas.getContext("2d");
      if (!ctx) return resolve(null);
      ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
      resolve(canvas.toDataURL("image/jpeg", quality));
    };
    img.onerror = () => resolve(null);
    img.src = url;
  });
}
