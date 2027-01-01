import { useEffect } from "react";
import { FolderOpen, Loader2, RotateCcw } from "lucide-react";
import { SettingRow } from "@/components/settings/controls";
import { Button } from "@/components/ui/button";
import { useBackupFolder } from "@/lib/backup/backupFolder";

/** A folder that gets a copy of each weekly backup. */
export function BackupFolderRow() {
  const { state, busy, error, left, load, pick, copy, turnOff } = useBackupFolder();
  useEffect(() => void load(), [load]);

  const folder = state?.folder;
  const problem = error ?? state?.problem;
  const date = state?.copiedAt ? new Date(state.copiedAt).toLocaleDateString(undefined, { dateStyle: "long" }) : null;
  return (
    <SettingRow
      id="setting-backup-folder"
      label="Copies in a folder of yours"
      desc="Glint also puts each weekly backup there and keeps the last three, for example in a synced folder or on another disk."
      stacked
    >
      <div className="space-y-2">
        {folder && (
          <div className="rounded-xl bg-muted/50 px-3 py-2 text-sm">
            <p className="select-text wrap-anywhere">{folder}</p>
            <p className="text-xs text-muted-foreground">{date ? `The newest copy is from ${date}.` : "The first copy comes with the first backup."}</p>
          </div>
        )}
        <div role="status" className="space-y-1 text-xs empty:hidden">
          {problem && (
            <p className="text-destructive">
              {problem.replace(/\.?$/, ".")}
              {!error && " Your usual backups are fine, and Glint tries again by itself."}
            </p>
          )}
          {!folder && left && <p className="text-muted-foreground wrap-anywhere">Turned off. The copies in {left} are still there, with your listening history in them. Delete them yourself if you don't want to keep them.</p>}
        </div>
        <div className="flex flex-wrap gap-2">
          <Button variant="outline" size="sm" disabled={busy} onClick={() => void pick()}>
            {busy ? <Loader2 className="animate-spin" /> : <FolderOpen />} {folder ? "Change folder" : "Choose folder"}
          </Button>
          {folder && state?.problem && <Button variant="outline" size="sm" disabled={busy} onClick={() => void copy()}><RotateCcw /> Try again</Button>}
          {folder && <Button variant="ghost" size="sm" disabled={busy} onClick={() => void turnOff()}>Turn off</Button>}
        </div>
      </div>
    </SettingRow>
  );
}
