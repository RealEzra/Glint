import { useRef, useState } from "react";
import { Archive, Loader2, Save, Upload } from "lucide-react";
import { version as appVersion } from "../../../package.json";
import { SettingRow, SwitchRow } from "@/components/settings/controls";
import { SettingsCard } from "@/components/settings/SettingsCard";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { type Backup, backupContents, parseBackup } from "@/lib/backup/backup";
import { restoreBackup, saveBackup } from "@/lib/backup/backupFile";
import { isAndroidRuntime } from "@/lib/runtime";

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
        desc={<span role="status">{saveStatus ?? "Puts your settings, playlists, favorites, notes, changed lyrics and listening history in one file. Music files, your Soloist key and your ListenBrainz token aren't included."}</span>}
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
      {opened && <RestoreDialog backup={opened} onClose={() => setOpened(null)} onDone={setRestoreStatus} />}
    </SettingsCard>
  );
}

function RestoreDialog({ backup, onClose, onDone }: { backup: Backup; onClose: () => void; onDone: (status: string) => void }) {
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
          <DialogTitle>{date ? `Restore the backup from ${date}?` : "Restore this backup?"}</DialogTitle>
          <DialogDescription>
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
          <Button variant="ghost" size="sm" onClick={onClose} disabled={restoring}>Cancel</Button>
          <Button size="sm" autoFocus onClick={() => void restore()} disabled={restoring || (contents.length === 0 && !withSettings)}>
            {restoring && <Loader2 className="animate-spin" />} Restore
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
