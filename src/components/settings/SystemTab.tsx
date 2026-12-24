import { useEffect, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { relaunch } from "@tauri-apps/plugin-process";
import { useQueryClient } from "@tanstack/react-query";
import { ChartNoAxesColumn, Database, Download, Loader2, Maximize2, RefreshCw, Sparkles, Trash2 } from "lucide-react";
import { version as appVersion } from "../../../package.json";
import { SettingRow, SwitchRow } from "@/components/settings/controls";
import { SectionReset, SettingsCard } from "@/components/settings/SettingsCard";
import { BackupCard } from "@/components/settings/BackupCard";
import { DiscordCard } from "@/components/settings/DiscordCard";
import { ScrobbleCard } from "@/components/settings/ScrobbleCard";
import { ShortcutsCard } from "@/components/settings/ShortcutsCard";
import { StartupCard } from "@/components/settings/StartupCard";
import { PhoneCards } from "@/components/settings/PhoneCards";
import { FullChangelog } from "@/components/shared/ChangelogDialog";
import { Button } from "@/components/ui/button";
import { MoreOptions } from "@/components/ui/more-options";
import { canLookUpCredits } from "@/hooks/useOnlineCredits";
import { clearPersistedCache, getPersistedCacheCount } from "@/lib/cache/queryCachePersistence";
import { isAndroidRuntime, isTauriRuntime } from "@/lib/runtime";
import { useAppStore } from "@/store/appStore";
import { usePlayerStore } from "@/store/playerStore";

export function SystemTab() {
  const isAndroid = isAndroidRuntime();
  const androidFullscreen = useAppStore((s) => s.androidFullscreen);
  const setAndroidFullscreen = useAppStore((s) => s.setAndroidFullscreen);
  return (
    <>
      {isAndroid && (
        <SettingsCard icon={Maximize2} title="Display">
          <SwitchRow
            id="setting-full-screen"
            label="Full screen"
            desc="Hide the status and navigation bars. Swipe from the top or bottom edge to show them."
            checked={androidFullscreen}
            onChange={setAndroidFullscreen}
          />
        </SettingsCard>
      )}
      {isAndroid && <PhoneCards />}
      {!isAndroid && <UpdatesCard />}
      {!isAndroid && <StartupCard />}
      {!isAndroid && <ShortcutsCard />}
      <NerdCard />
      <ScrobbleCard />
      {!isAndroid && <DiscordCard />}
      <BackupCard />
      <StorageCard />
      {isAndroid && <SettingsCard icon={Sparkles} title={`Glint ${appVersion}`}><ChangelogRow /></SettingsCard>}
      <SectionReset section="system" name="System" />
    </>
  );
}

function ChangelogRow() {
  const [open, setOpen] = useState(false);
  return (
    <SettingRow id="setting-changelog" label="Changelog" desc="What's new in this version and the ones before it.">
      <Button variant="outline" size="sm" className="shrink-0" onClick={() => setOpen(true)}><Sparkles /> See what's new</Button>
      {open && <FullChangelog onClose={() => setOpen(false)} />}
    </SettingRow>
  );
}

function NerdCard() {
  const on = useAppStore((s) => s.nerdStats);
  const setOn = useAppStore((s) => s.setNerdStats);
  const fps = useAppStore((s) => s.nerdFps);
  const setFps = useAppStore((s) => s.setNerdFps);
  const credits = useAppStore((s) => s.nerdCredits);
  const setCredits = useAppStore((s) => s.setNerdCredits);
  return (
    <SettingsCard icon={ChartNoAxesColumn} title="Stats for nerds">
      <SwitchRow
        id="setting-nerd-stats"
        label="Show technical details"
        desc="Adds Song details to the player, with audio quality, BPM, key and credits when the music file has them."
        checked={on}
        onChange={setOn}
      />
      {on && canLookUpCredits() && (
        <SwitchRow
          label="Look up BPM, key and credits online"
          desc="Works for songs from any app. Opening Song details sends the title and artist to GetSongBPM through Glint's website, and those plus the album, length and ISRC code to MusicBrainz."
          checked={credits}
          onChange={setCredits}
        />
      )}
      {on && (
        <SwitchRow
          label="Frame rate counter"
          desc="Shows in the corner of the Ambient player while a visualizer other than Aurora is on."
          checked={fps}
          onChange={setFps}
        />
      )}
    </SettingsCard>
  );
}

function UpdatesCard() {
  const devUpdates = useAppStore((s) => s.enableDevUpdates);
  const setDevUpdates = useAppStore((s) => s.setEnableDevUpdates);
  const [status, setStatus] = useState<string | null>(null);
  const [checking, setChecking] = useState(false);

  const check = async () => {
    if (!isTauriRuntime()) {
      setStatus("Updates are for the desktop app.");
      return;
    }
    const channel = devUpdates ? "dev" : "stable";
    let found: string | null = null;
    setChecking(true);
    setStatus("Checking for updates...");
    try {
      const version = await invoke<string | null>("check_for_update", { channel });
      if (!version) {
        setStatus(`You have the latest ${channel === "dev" ? "test" : "stable"} version.`);
        return;
      }
      found = version;
      setStatus(`Downloading version ${version}...`);
      if (await invoke<boolean>("install_update", { channel })) {
        setStatus(`Installed version ${version}. Restarting...`);
        await relaunch();
      }
    } catch (err) {
      console.warn("Update failed:", err);
      setStatus(found ? `Version ${found} couldn't be installed. Try again in a few minutes.` : "Couldn't reach the update server. Glint will try again by itself.");
    } finally {
      setChecking(false);
    }
  };

  return (
    <SettingsCard icon={RefreshCw} title="Updates">
      <SettingRow id="setting-automatic-updates" label={`Glint ${appVersion}`} desc={<span role="status">{status ?? "Glint also checks by itself while it's open."}</span>}>
        <Button variant="outline" size="sm" className="shrink-0" onClick={() => void check()} disabled={checking}>
          {checking ? <Loader2 className="animate-spin" /> : <Download />}
          Check now
        </Button>
      </SettingRow>
      <SwitchRow
        id="setting-include-dev-prereleases"
        label="Get test versions"
        desc="New features sooner, with more bugs."
        checked={devUpdates}
        onChange={setDevUpdates}
      />
      <ChangelogRow />
    </SettingsCard>
  );
}

function StorageCard() {
  const queryClient = useQueryClient();
  const [cached, setCached] = useState(0);
  const sourceLabel = usePlayerStore((s) => s.sourceLabel);
  const isNativeBridge = usePlayerStore((s) => s.isNativeBridge);
  const serverPort = usePlayerStore((s) => s.serverPort);

  useEffect(() => {
    void getPersistedCacheCount().then(setCached);
  }, []);

  return (
    <SettingsCard icon={Database} title="Storage and connections">
      <SettingRow id="setting-clear-cached-lyrics" label="Saved lyrics" desc={`${cached} ${cached === 1 ? "item" : "items"} kept so they load faster. Clearing them keeps your notes, bookmarks and stats.`}>
        <Button
          variant="outline"
          size="sm"
          className="shrink-0"
          disabled={cached === 0}
          onClick={async () => {
            await clearPersistedCache();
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
          <dd>{isNativeBridge ? `Running on port ${serverPort}` : "Only runs in the desktop app"}</dd>
        </dl>
      </MoreOptions>
    </SettingsCard>
  );
}
