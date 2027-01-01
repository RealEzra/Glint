import { useEffect, useRef, useState } from "react";
import { RestoreDialog } from "@/components/settings/BackupCard";
import type { Backup } from "@/lib/backup/backup";
import { useBackupFolder } from "@/lib/backup/backupFolder";
import { declineBackup } from "@/lib/backup/declined";
import { lookAfterBackups } from "@/lib/backup/ownBackups";
import { useExtrasStore } from "@/store/extrasStore";
import { useMessageStore } from "@/store/messageStore";

/** Once Glint has started and has less to do. */
const FIRST_LOOK_MS = 8000;
const LOOK_EVERY_MS = 6 * 3_600_000;

/** Makes a backup every week, and offers the last one when the listening history was lost. */
export function OwnBackups() {
  // Without it, nobody knows whether the history is empty or only couldn't be read
  const loaded = useExtrasStore((s) => s.historyLoaded);
  const [lost, setLost] = useState<Backup | null>(null);
  const asked = useRef(false);

  useEffect(() => {
    if (!loaded) return;
    const look = async () => {
      try {
        const { listeningHistory, leftOutPlays } = useExtrasStore.getState();
        const backup = await lookAfterBackups(listeningHistory.length + leftOutPlays.length);
        if (backup && !asked.current) setLost(backup);
        asked.current ||= backup !== null;
      } catch (e) {
        console.warn("Couldn't make a backup:", e);
      }
      // Also when there's no new one, in case the folder was gone the last time
      void useBackupFolder.getState().copy();
    };
    const first = window.setTimeout(look, FIRST_LOOK_MS);
    const timer = window.setInterval(look, LOOK_EVERY_MS);
    return () => {
      window.clearTimeout(first);
      window.clearInterval(timer);
    };
  }, [loaded]);

  if (!lost) return null;
  const close = () => setLost(null);
  return (
    <RestoreDialog
      backup={lost}
      onClose={close}
      onDone={(status) => useMessageStore.getState().show(status)}
      onDecline={() => {
        declineBackup(lost.createdAt);
        close();
      }}
    />
  );
}
