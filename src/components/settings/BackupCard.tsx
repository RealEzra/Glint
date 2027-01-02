import { useEffect, useRef, useState } from "react";
import { Archive, Loader2, RotateCcw, Save, Upload } from "lucide-react";
import { version as appVersion } from "../../../package.json";
import { BackupFolderRow } from "@/components/settings/BackupFolderRow";
import { SettingRow, SwitchRow } from "@/components/settings/controls";
import { SettingsCard } from "@/components/settings/SettingsCard";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { type Backup, backupContents, parseBackup } from "@/lib/backup/backup";
import { restoreBackup, saveBackup } from "@/lib/backup/backupFile";
import { listOwnBackups, makesOwnBackups, readOwnBackup, type SavedBackup } from "@/lib/backup/ownBackups";
import { isAndroidRuntime, isMainWindow } from "@/lib/runtime";

const messageOf = (err: unknown) => (err instanceof Error ? err.message : String(err)).replace(/\.?$/, ".");

export function BackupCard() {
  const input = useRef<HTMLInputElement>(null);
  const [saving, setSaving] = useState(false);
  const [saveStatus, setSaveStatus] = useState<string | null>(null);
  const [restoreStatus, setRestoreStatus] = useState<string | null>(null);
  const [opened, setOpened] = useState<Backup | null>(null);

  const save = async () => {
    setSaving(true);
    setSaveStatus(null);
    try {
      if (await saveBackup()) setSaveStatus("Backup saved.");
    } catch (err) {
      console.warn("Backup failed:", err);
      setSaveStatus(`The backup wasn't saved. ${messageOf(err)}`);
    } finally {
      setSaving(false);
    }
  };

  const open = async (file: File) => {
    setRestoreStatus(null);
    try {
      setOpened(parseBackup(await file.text(), appVersion));
    } catch (err) {
      setRestoreStatus(messageOf(err));
    }
  };

  return (
    <SettingsCard icon={Archive} title="Backup">
      <SettingRow
        id="setting-backup"
        label="Save a backup"
        desc={<span role="status">{saveStatus ?? "Puts your settings, playlists, favorites, stars, notes, changed lyrics, best results, alarm and listening history in one file. Music files, Soloist and ListenBrainz logins, and whether Glint uses Discord or looks up credits online aren't included."}</span>}
      >
        <Button variant="outline" size="sm" className="shrink-0" onClick={() => void save()} disabled={saving}>
          {saving ? <Loader2 className="animate-spin" /> : <Save />} Save
        </Button>
      </SettingRow>
      <SettingRow
        id="setting-restore"
        label="Restore a backup"
        desc={<span role="status">{restoreStatus ?? "Adds what's in the file to what you have now. You can check it first."}</span>}
      >
        <Button variant="outline" size="sm" className="shrink-0" onClick={() => input.current?.click()}><Upload /> Choose file</Button>
        <input
          ref={input}
          type="file"
          // Android hides backups from some file apps when this is set
          accept={isAndroidRuntime() ? undefined : ".json,application/json"}
          className="hidden"
          aria-label="Backup file"
          onChange={(e) => {
            const file = e.target.files?.[0];
            e.target.value = ""; // so the same file can be chosen again
            if (file) void open(file);
          }}
        />
      </SettingRow>
      {makesOwnBackups() && <WeeklyBackups onOpen={setOpened} />}
      {isMainWindow() && <BackupFolderRow />}
      {opened && <RestoreDialog backup={opened} onClose={() => setOpened(null)} onDone={setRestoreStatus} />}
    </SettingsCard>
  );
}

/** The backups Glint made by itself, to go back to any of them. */
function WeeklyBackups({ onOpen }: { onOpen: (backup: Backup) => void }) {
  const [saved, setSaved] = useState<SavedBackup[] | null>(null);
  const [reading, setReading] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    listOwnBackups().then(setSaved, (e) => {
      console.warn("Couldn't list the backups:", e);
      setError("Glint couldn't look for its backups.");
    });
  }, []);

  const open = async ({ name }: SavedBackup) => {
    setReading(name);
    setError(null);
    try {
      onOpen(await readOwnBackup(name));
    } catch (e) {
      console.warn("Couldn't read a backup:", e);
      setError(`This backup can't be opened. ${messageOf(e)}`);
    } finally {
      setReading(null);
    }
  };

  return (
    <SettingRow
      id="setting-weekly-backups"
      label="Weekly backups"
      desc={<span role="status">{error ?? (saved?.length === 0 ? "Glint makes one every week by itself and keeps the last three on this device. There are none yet." : "Glint makes one every week by itself and keeps the last three on this device.")}</span>}
      stacked
    >
      {saved && saved.length > 0 && (
        <ul className="space-y-1">
          {saved.map((backup) => {
            const date = new Date(backup.createdAt).toLocaleDateString(undefined, { dateStyle: "long" });
            return (
              <li key={backup.name} className="flex items-center gap-3 rounded-xl bg-muted/50 py-1.5 pl-3 pr-1.5 text-sm">
                <p className="min-w-0 flex-1">
                  {date}
                  <span className="block text-xs tabular-nums text-muted-foreground">{backup.plays.toLocaleString()} {backup.plays === 1 ? "play" : "plays"}</span>
                </p>
                <Button variant="ghost" size="sm" className="shrink-0" aria-label={`Restore the backup from ${date}`} disabled={reading !== null} onClick={() => void open(backup)}>
                  {reading === backup.name ? <Loader2 className="animate-spin" /> : <RotateCcw />} Restore
                </Button>
              </li>
            );
          })}
        </ul>
      )}
    </SettingRow>
  );
}

interface RestoreDialogProps {
  backup: Backup;
  onClose: () => void;
  onDone: (status: string) => void;
  /** For a backup that Glint made by itself and offers because the history was lost. Called to not offer it again. */
  onDecline?: () => void;
}

export function RestoreDialog({ backup, onClose, onDone, onDecline }: RestoreDialogProps) {
  const [withSettings, setWithSettings] = useState(backup.settings !== null);
  const [restoring, setRestoring] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const contents = backupContents(backup);
  const date = backup.createdAt ? new Date(backup.createdAt).toLocaleDateString(undefined, { dateStyle: "long" }) : null;

  const restore = async () => {
    setRestoring(true);
    setError(null);
    try {
      await restoreBackup(backup, withSettings);
      onDone(isAndroidRuntime() ? "Backup restored." : "Backup restored. If playlist songs are missing, add your music folders in Library.");
      onClose();
    } catch (err) {
      console.warn("Restore failed:", err);
      setError(`Not everything was restored. ${messageOf(err)} You can safely try again.`);
      setRestoring(false);
    }
  };

  return (
    <Dialog open onOpenChange={(open) => !open && !restoring && onClose()}>
      <DialogContent className="max-w-sm">
        <DialogHeader>
          <DialogTitle>{onDecline ? "Your listening history is missing" : date ? `Restore the backup from ${date}?` : "Restore this backup?"}</DialogTitle>
          <DialogDescription>
            {onDecline && `Glint made a backup by itself on ${date}. Do you want it back? `}
            {contents.length > 0 ? "These are added to what you have now. Nothing is deleted." : "This backup only has settings."}
          </DialogDescription>
        </DialogHeader>
        {contents.length > 0 && (
          <ul className="list-disc space-y-1 pl-5 text-sm">
            {contents.map((item) => <li key={item}>{item}</li>)}
          </ul>
        )}
        {backup.settings && (
          <SwitchRow
            label="Restore settings too"
            desc="Replaces your current settings, shortcuts and custom visualizers."
            checked={withSettings}
            disabled={restoring}
            onChange={setWithSettings}
          />
        )}
        {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
        <div className="flex justify-end gap-2">
          {onDecline && <Button variant="ghost" size="sm" className="mr-auto" onClick={onDecline} disabled={restoring}>Don't ask again</Button>}
          <Button variant="ghost" size="sm" onClick={onClose} disabled={restoring}>{onDecline ? "Not now" : "Cancel"}</Button>
          <Button size="sm" autoFocus onClick={() => void restore()} disabled={restoring || (contents.length === 0 && !withSettings)}>
            {restoring && <Loader2 className="animate-spin" />} Restore
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
