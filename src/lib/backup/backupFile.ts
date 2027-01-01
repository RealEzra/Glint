import { version as appVersion } from "../../../package.json";
import { type Backup, type BackupData, createBackup } from "@/lib/backup/backup";
import { loadHistory } from "@/lib/history/historyDb";
import { localDayKey } from "@/lib/history/types";
import { isFull } from "@/lib/keep";
import { canPlayLocal, isDemoMode } from "@/lib/runtime";
import { saveFile } from "@/lib/saveFile";
import { useAppStore } from "@/store/appStore";
import { useExtrasStore } from "@/store/extrasStore";
import { useLibraryStore } from "@/store/libraryStore";
import { useMomentsStore } from "@/store/momentsStore";
import { useRemixStore } from "@/store/remixStore";
import { useSongLyricsStore } from "@/store/songLyricsStore";
import { useTapeStore } from "@/store/tapeStore";

/** Stops with an error if any part can't be read, so a backup never quietly misses something. */
export async function collectBackup(gently = false): Promise<BackupData> {
  const { trackNotes: notes, pinnedCollections: pinned, listeningHistory } = useExtrasStore.getState();
  return {
    settings: { ...useAppStore.getState().currentPrefs() },
    notes,
    songLyrics: useSongLyricsStore.getState().songs,
    pinned,
    plays: isDemoMode() ? listeningHistory : await loadHistory(gently),
    // A phone's browser has no playlists of its own
    playlists: canPlayLocal() ? await useLibraryStore.getState().readPlaylists() : { favorites: [], playlists: [] },
    moments: useMomentsStore.getState().moments,
    remixes: useRemixStore.getState().remixes,
    tapes: useTapeStore.getState().tapes,
  };
}

export async function saveBackup(): Promise<boolean> {
  return saveFile(`glint-backup-${localDayKey(new Date())}.json`, createBackup(await collectBackup(), appVersion));
}

/** Throws an error that can be shown as it is when anything couldn't be saved. */
export async function restoreBackup(backup: Backup, withSettings: boolean): Promise<void> {
  try {
    // The parts that can fail go first, and settings last, since those replace what's there
    if (canPlayLocal()) await useLibraryStore.getState().addPlaylists(backup.playlists);
    await useExtrasStore.getState().restore(backup);
    useSongLyricsStore.getState().add(backup.songLyrics);
    if (backup.moments) useMomentsStore.getState().restore(backup.moments);
    if (backup.remixes) useRemixStore.getState().restore(backup.remixes);
    if (backup.tapes) useTapeStore.getState().restore(backup.tapes);
    if (withSettings && backup.settings) useAppStore.getState().restorePrefs(backup.settings);
  } catch (e) {
    throw isFull(e) ? new Error("There's no room left to save notes, pinned links or plays.") : e;
  }
}
