import { invoke } from "@tauri-apps/api/core";
import { version as appVersion } from "../../../package.json";
import { type Backup, createBackup } from "@/lib/backup/backup";
import { loadHistory } from "@/lib/history/historyDb";
import { localDayKey } from "@/lib/history/types";
import { canPlayLocal, getAndroidBridge, isDemoMode, isMainWindow } from "@/lib/runtime";
import { useAppStore } from "@/store/appStore";
import { useExtrasStore } from "@/store/extrasStore";
import { useLibraryStore } from "@/store/libraryStore";
import { useSongLyricsStore } from "@/store/songLyricsStore";

/** Asks where to save the file. False when the person closed that window. */
async function saveFile(name: string, contents: string): Promise<boolean> {
  if (isMainWindow()) return invoke<boolean>("save_backup", { name, contents });
  const bridge = getAndroidBridge();
  if (bridge) {
    if (!bridge.saveBackup) throw new Error("Update Glint to save backups on this phone.");
    return new Promise((resolve, reject) => {
      // No time limit, since choosing a folder can take a while
      const onSaved = (e: Event) => {
        const result = (e as CustomEvent<{ result: string }>).detail.result;
        if (result === "error") reject(new Error("Android couldn't save the file. Try another folder."));
        else resolve(result === "saved");
      };
      window.addEventListener("glint-backup-saved", onSaved, { once: true });
      bridge.saveBackup!(name, contents);
    });
  }
  const url = URL.createObjectURL(new Blob([contents], { type: "application/json" }));
  const link = document.createElement("a");
  link.href = url;
  link.download = name;
  link.click();
  window.setTimeout(() => URL.revokeObjectURL(url), 60_000);
  return true;
}

/** Stops with an error if any part can't be read, so a backup never quietly misses something. */
export async function saveBackup(): Promise<boolean> {
  const { trackNotes: notes, pinnedCollections: pinned, listeningHistory } = useExtrasStore.getState();
  const contents = createBackup(
    {
      settings: { ...useAppStore.getState().currentPrefs() },
      notes,
      songLyrics: useSongLyricsStore.getState().songs,
      pinned,
      plays: isDemoMode() ? listeningHistory : await loadHistory(),
      // A phone's browser has no playlists of its own
      playlists: canPlayLocal() ? await useLibraryStore.getState().readPlaylists() : { favorites: [], playlists: [] },
    },
    appVersion
  );
  return saveFile(`glint-backup-${localDayKey(new Date())}.json`, contents);
}

export async function restoreBackup(backup: Backup, withSettings: boolean): Promise<void> {
  // The parts that can fail go first, and settings last, since those replace what's there
  if (canPlayLocal()) await useLibraryStore.getState().addPlaylists(backup.playlists);
  await useExtrasStore.getState().restore(backup);
  useSongLyricsStore.getState().add(backup.songLyrics);
  if (withSettings && backup.settings) useAppStore.getState().restorePrefs(backup.settings);
}
