import { useEffect, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { Database, Loader2, RotateCcw, Save, Trash2 } from "lucide-react";
import { BackupCard } from "@/components/settings/BackupCard";
import { SettingRow } from "@/components/settings/controls";
import { SettingsCard } from "@/components/settings/SettingsCard";
import { Button } from "@/components/ui/button";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { MoreOptions } from "@/components/ui/more-options";
import { saveBackup } from "@/lib/backup/backupFile";
import { clearPersistedCache, getPersistedCacheCount } from "@/lib/cache/queryCachePersistence";
import { clearWords, countWords } from "@/lib/lyrics/wordStore";
import { isAndroidRuntime } from "@/lib/runtime";
import { useAppStore } from "@/store/appStore";
import { useMessageStore } from "@/store/messageStore";
import { usePlayerStore } from "@/store/playerStore";

export function BackupTab() {
  return (
    <>
      <BackupCard />
      <StorageCard />
      <ResetAllCard />
    </>
  );
}

function ResetAllCard() {
  const resetCustomizations = useAppStore((s) => s.resetCustomizations);
  const [asking, setAsking] = useState(false);
  const reset = () => {
    const { currentPrefs, applyPrefs } = useAppStore.getState();
    const before = currentPrefs();
    resetCustomizations();
    useMessageStore.getState().show("All settings were reset", { undo: () => applyPrefs(before) });
  };
  return (
    <SettingsCard icon={RotateCcw} title="Start over">
      <SettingRow id="setting-reset-all" label="Reset all settings" desc="Your music, playlists and stats stay. To reset one page, use Reset at its top.">
        <Button variant="outline" size="sm" className="shrink-0" onClick={() => setAsking(true)}><RotateCcw /> Reset all</Button>
      </SettingRow>
      {asking && (
        <ConfirmDialog
          title="Reset all settings?"
          description="Themes, saved looks, visualizers you built, overlay settings and presets, and your saved Soloist key go back to how they started. A backup keeps everything except how Soloist connects, Discord status and online credits."
          action="Reset settings"
          permanent
          onConfirm={reset}
          onClose={() => setAsking(false)}
        >
          <SaveFirst />
        </ConfirmDialog>
      )}
    </SettingsCard>
  );
}

function SaveFirst() {
  const [state, setState] = useState<"idle" | "saving" | "saved" | "failed">("idle");
  const save = async () => {
    setState("saving");
    try {
      setState((await saveBackup()) ? "saved" : "idle");
    } catch (err) {
      console.warn("Backup failed:", err);
      setState("failed");
    }
  };
  return (
    <div className="flex flex-wrap items-center gap-3">
      <Button variant="outline" size="sm" disabled={state === "saving"} onClick={() => void save()}>
        {state === "saving" ? <Loader2 className="animate-spin" /> : <Save />} Save a backup first
      </Button>
      <span role="status" className="text-xs text-muted-foreground">{state === "saved" ? "Backup saved." : state === "failed" ? "The backup wasn't saved. Try again." : ""}</span>
    </div>
  );
}

function StorageCard() {
  const queryClient = useQueryClient();
  const [cached, setCached] = useState(0);
  const sourceLabel = usePlayerStore((s) => s.sourceLabel);
  const isNativeBridge = usePlayerStore((s) => s.isNativeBridge);
  const serverPort = usePlayerStore((s) => s.serverPort);

  useEffect(() => {
    void Promise.all([getPersistedCacheCount(), countWords()]).then(([saved, words]) => setCached(saved + words));
  }, []);

  return (
    <SettingsCard icon={Database} title="Storage and connections">
      <SettingRow id="setting-clear-cached-lyrics" label="Saved lyrics and credits" desc={`${cached} ${cached === 1 ? "item" : "items"} kept so they load faster and search finds songs by their words. Clearing them keeps your notes, bookmarks and stats.`}>
        <Button
          variant="outline"
          size="sm"
          className="shrink-0"
          disabled={cached === 0}
          onClick={async () => {
            await Promise.all([clearPersistedCache(), clearWords()]);
            queryClient.clear();
            setCached(0);
          }}
        >
          <Trash2 /> Clear
        </Button>
      </SettingRow>
      <MoreOptions label="Connection details">
        <dl id="setting-media-bridge" className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 text-xs">
          <dt className="text-muted-foreground">Music source</dt>
          <dd>{sourceLabel}</dd>
          <dt className="text-muted-foreground">Local server</dt>
          <dd>{isNativeBridge && !isAndroidRuntime() ? `Running on port ${serverPort}` : "Only runs in the desktop app"}</dd>
        </dl>
      </MoreOptions>
    </SettingsCard>
  );
}
