import { version as appVersion } from "../../../package.json";
import { type Backup, type BackupData, createBackup } from "@/lib/backup/backup";
import { collectOwnData, type OwnData, restoreResults } from "@/lib/backup/ownData";
import { isCalendarMoved } from "@/lib/clock";
import { useMidiStore } from "@/lib/effects/midiController";
import { loadHistory } from "@/lib/history/historyDb";
import { localDayKey } from "@/lib/history/types";
import { isFull } from "@/lib/keep";
import { saveEqualizer, savedOutputs } from "@/lib/local/savedOutputs";
import { reallyFound, restoreFound, usePartyStore } from "@/lib/party/partyStore";
import { canPlayLocal, isDemoMode } from "@/lib/runtime";
import { saveFile } from "@/lib/saveFile";
import { useStudioStore } from "@/lib/studio/studioStore";
import { reloadAlarm } from "@/store/alarmStore";
import { useAppStore } from "@/store/appStore";
import { reloadDaily } from "@/store/dailyStore";
import { useExtrasStore } from "@/store/extrasStore";
import { reloadForYou } from "@/store/forYouStore";
import { useLibraryStore } from "@/store/libraryStore";
import { useMomentsStore } from "@/store/momentsStore";
import { useRemixStore } from "@/store/remixStore";
import { useSentenceStore } from "@/store/sentenceStore";
import { useSongLyricsStore } from "@/store/songLyricsStore";
import { useTapeStore } from "@/store/tapeStore";

/** Stops with an error if any part can't be read, so a backup never quietly misses something. */
export async function collectBackup(gently = false): Promise<BackupData> {
  const { trackNotes: notes, pinnedCollections: pinned, listeningHistory } = useExtrasStore.getState();
  const found = reallyFound();
  const prefs = useAppStore.getState().currentPrefs();
  return {
    // The dev tools can unlock Party mode, and that's not in a backup
    settings: { ...prefs, ...(!found.includes("party") && { partyFound: false, partyMode: false }) },
    notes,
    songLyrics: useSongLyricsStore.getState().songs,
    pinned,
    plays: isDemoMode() ? listeningHistory : await loadHistory(gently),
    // A phone's browser has no playlists of its own
    playlists: canPlayLocal() ? await useLibraryStore.getState().readPlaylists() : { favorites: [], playlists: [] },
    moments: useMomentsStore.getState().moments,
    remixes: useRemixStore.getState().remixes,
    sentences: useSentenceStore.getState().sentences,
    tapes: useTapeStore.getState().tapes,
    own: collectOwnData({ found, reached: usePartyStore.getState().reached }),
  };
}

function restoreOwnData(own: OwnData, withSettings: boolean) {
  restoreResults(own);
  reloadForYou();
  reloadAlarm();
  // A day that the dev tools made up stays
  if (!isCalendarMoved()) reloadDaily();
  restoreFound(own.found, own.reached);
  if (!withSettings) return;
  if (own.studio) useStudioStore.getState().change(own.studio);
  useMidiStore.getState().restore(own.midi);
  for (const [name, equalizer] of Object.entries(own.equalizers)) if (!savedOutputs().equalizers[name]) saveEqualizer(name, equalizer);
  // Only ever fewer: a backup from another day can't start sharing an app's plays again
  const extras = useExtrasStore.getState();
  for (const app of own.ignoredApps) if (!extras.ignoredApps.includes(app)) extras.setAppCounts(app, false);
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
    if (backup.sentences) useSentenceStore.getState().restore(backup.sentences);
    if (backup.tapes) useTapeStore.getState().restore(backup.tapes);
    if (backup.own) restoreOwnData(backup.own, withSettings);
    const { partyFound } = useAppStore.getState();
    if (withSettings && backup.settings) useAppStore.getState().restorePrefs(partyFound ? { ...backup.settings, partyFound } : backup.settings);
  } catch (e) {
    throw isFull(e) ? new Error("There's no room left to save notes, pinned links or plays.") : e;
  }
}
