import { invoke } from "@/lib/native";
import { request } from "@/lib/android/request";
import type { TrackDetails } from "@/lib/local/trackDetails";
import type { LocalLyricsText } from "@/lib/lyrics/localLyrics";
import { getAndroidBridge, isAndroidRuntime, isDemoMode, isTauriRuntime } from "@/lib/runtime";
import { readServerDetails, readServerLyrics } from "@/lib/server/request";
import { readServerPath } from "@/lib/server/serverSong";

/** Whether this window can look inside music files: the desktop app's windows and the Android app. */
export function canReadSongFiles(): boolean {
  return isAndroidRuntime() ? Boolean(getAndroidBridge()?.requestSongFile) : isTauriRuntime() || isDemoMode();
}

function askAndroid<T>(path: string, lyrics: boolean): Promise<T> {
  return request(
    "glint-song-file",
    (id) => getAndroidBridge()!.requestSongFile!(id, path, lyrics),
    ({ result }: { result: T | null }) => {
      if (!result) throw new Error("Android couldn't read this file.");
      return result;
    }
  );
}

export const readTrackDetails = (path: string) => {
  const onServer = readServerPath(path);
  if (onServer) return readServerDetails(onServer);
  return isAndroidRuntime() ? askAndroid<TrackDetails>(path, false) : invoke<TrackDetails>("get_track_details", { path });
};

export const readSongLyrics = (path: string) => {
  const onServer = readServerPath(path);
  if (onServer) return readServerLyrics(onServer);
  return isAndroidRuntime() ? askAndroid<LocalLyricsText>(path, true) : invoke<LocalLyricsText>("get_local_lyrics", { path });
};

export interface LyricsFolder {
  /** Android 10 and newer hide .lrc files until someone chooses their folder. */
  needed: boolean;
  /** Empty when none is chosen. */
  folder: string;
}

/** Null when this isn't the Android app. */
export function getLyricsFolder(): LyricsFolder | null {
  try {
    return JSON.parse(getAndroidBridge()!.getLyricsFolderJson!()) as LyricsFolder;
  } catch {
    return null;
  }
}

/** False when the person closed Android's folder chooser. */
export function chooseLyricsFolder(): Promise<boolean> {
  return new Promise((resolve, reject) => {
    // No time limit, since choosing a folder can take a while
    const onChosen = (e: Event) => {
      const { result } = (e as CustomEvent<{ result: string }>).detail;
      if (result === "error") reject(new Error("Glint can't use that folder. Choose one on this phone or its memory card."));
      else resolve(result === "chosen");
    };
    window.addEventListener("glint-lyrics-folder", onChosen, { once: true });
    getAndroidBridge()?.chooseLyricsFolder?.();
  });
}

/** How to add a .lrc file for the playing song. */
export function lyricsFileHint(): string {
  const android = getLyricsFolder();
  if (android?.needed && !android.folder) return "To use your own .lrc files, choose your music folder in Library > Manage.";
  const place = android?.folder ? `, in ${android.folder}` : "";
  return `To add your own, put a .lrc file with the same name next to the song${place}.`;
}
