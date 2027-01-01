/** Copies of the weekly backups in a folder the person picked. The app keeps the folder and writes there; pages can only ask for it. */
import { invoke } from "@tauri-apps/api/core";
import { create } from "zustand";
import { makeFirstBackup } from "@/lib/backup/ownBackups";
import { isMainWindow } from "@/lib/runtime";

export interface BackupFolder {
  folder: string | null;
  /** When the backup that was copied last was made. */
  copiedAt: number | null;
  /** Why the newest one isn't there. Glint tries again by itself. */
  problem: string | null;
}

interface BackupFolderStore {
  state: BackupFolder | null;
  busy: boolean;
  /** Something the person asked for didn't work. */
  error: string | null;
  /** The folder that was just turned off. */
  left: string | null;
  load: () => Promise<void>;
  pick: () => Promise<void>;
  /** Copies the newest backup if it isn't there yet. */
  copy: () => Promise<void>;
  turnOff: () => Promise<void>;
}

/** For when someone clears their history. Glint only deletes its own backups, not files that are the person's. */
export const historyLeftIn = (folder: string | null | undefined) =>
  folder
    ? `Glint's weekly backups are cleared too, but not the copies in ${folder}. Those still have your history until you delete them.`
    : "Backup files you keep somewhere else still have it.";

const why = (e: unknown) => (e instanceof Error ? e.message : String(e));

export const useBackupFolder = create<BackupFolderStore>((set, get) => {
  const ask = async (work: () => Promise<Partial<BackupFolderStore>>) => {
    if (!isMainWindow() || get().busy) return;
    set({ busy: true, error: null });
    try {
      set(await work());
    } catch (e) {
      console.warn("Backup folder:", e);
      set({ error: why(e) });
    } finally {
      set({ busy: false });
    }
  };
  const copy = async () => ({ state: await invoke<BackupFolder>("copy_backup_to_folder") });
  return {
    state: null,
    busy: false,
    error: null,
    left: null,
    load: async () => {
      if (!isMainWindow()) return;
      try {
        const state = await invoke<BackupFolder>("get_backup_folder");
        // Anything else that happened meanwhile is newer
        if (!get().busy) set({ state });
      } catch (e) {
        set({ error: why(e) });
      }
    },
    pick: () =>
      ask(async () => {
        const state = await invoke<BackupFolder | null>("pick_backup_folder");
        if (!state) return {};
        set({ state, left: null });
        if (state.copiedAt !== null) return {};
        // A new Glint has no backup yet, and the person wants to see that this works
        await makeFirstBackup();
        return copy();
      }),
    copy: () => ask(copy),
    turnOff: () => {
      const left = get().state?.folder ?? null;
      return ask(async () => ({ state: await invoke<BackupFolder>("leave_backup_folder"), left }));
    },
  };
});
