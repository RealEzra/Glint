import { useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { relaunch } from "@tauri-apps/plugin-process";
import { ChartNoAxesColumn, Download, Loader2, Maximize2, RefreshCw, ScrollText, Sparkles } from "lucide-react";
import { version as appVersion } from "../../../package.json";
import { SettingRow, SwitchRow } from "@/components/settings/controls";
import { SectionReset, SettingsCard } from "@/components/settings/SettingsCard";
import { AndroidUpdatesCard } from "@/components/settings/AndroidUpdates";
import { StartupCard } from "@/components/settings/StartupCard";
import { PhoneCards } from "@/components/settings/PhoneCards";
import { ProblemReportCard } from "@/components/settings/ProblemReportCard";
import { FullChangelog } from "@/components/shared/ChangelogDialog";
import { Button } from "@/components/ui/button";
import { canLookUpCredits } from "@/hooks/useOnlineCredits";
import { hasDesktopPages, isAndroidRuntime, isTauriRuntime } from "@/lib/runtime";
import { useAppStore } from "@/store/appStore";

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
      {isAndroid ? <AndroidUpdatesCard><ChangelogRow /></AndroidUpdatesCard> : <UpdatesCard />}
      {!isAndroid && <StartupCard />}
      {canLookUpCredits() && <CreditsCard />}
      <NerdCard />
      {(isAndroid || hasDesktopPages()) && <ProblemReportCard />}
      <SectionReset section="system" name="General" />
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

function CreditsCard() {
  const on = useAppStore((s) => s.onlineCredits);
  const setOn = useAppStore((s) => s.setOnlineCredits);
  return (
    <SettingsCard icon={ScrollText} title="Credits">
      <SwitchRow
        id="setting-online-credits"
        label="Look up credits online"
        desc="Works for songs from any app. Opening Credits in the player sends the title, the artist and the song's code to credits.fm. Without this, Credits shows what the music file says."
        checked={on}
        onChange={setOn}
      />
    </SettingsCard>
  );
}

function NerdCard() {
  const on = useAppStore((s) => s.nerdStats);
  const setOn = useAppStore((s) => s.setNerdStats);
  const fps = useAppStore((s) => s.nerdFps);
  const setFps = useAppStore((s) => s.setNerdFps);
  const bpm = useAppStore((s) => s.nerdCredits);
  const setBpm = useAppStore((s) => s.setNerdCredits);
  return (
    <SettingsCard icon={ChartNoAxesColumn} title="Stats for nerds">
      <SwitchRow
        id="setting-nerd-stats"
        label="Show technical details"
        desc="Adds Song details to the player, with audio quality, and BPM and key when the music file has them."
        checked={on}
        onChange={setOn}
      />
      {on && canLookUpCredits() && (
        <SwitchRow
          label="Look up BPM and key online"
          desc="Works for songs from any app. Opening Song details sends the title and artist to credits.fm to find the song's code, and the code to ReccoBeats."
          checked={bpm}
          onChange={setBpm}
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
