import { version as appVersion } from "../../../package.json";
import { type Backup, createBackup } from "@/lib/backup/backup";
import { loadHistory } from "@/lib/history/historyDb";
import { localDayKey } from "@/lib/history/types";
import { canPlayLocal, isDemoMode } from "@/lib/runtime";
import { saveFile } from "@/lib/saveFile";
import { useAppStore } from "@/store/appStore";
import { useExtrasStore } from "@/store/extrasStore";
import { useLibraryStore } from "@/store/libraryStore";
import { useSongLyricsStore } from "@/store/songLyricsStore";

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
