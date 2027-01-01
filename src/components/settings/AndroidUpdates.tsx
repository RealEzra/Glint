import { useState, type ReactNode } from "react";
import { ExternalLink, Loader2, RefreshCw, X } from "lucide-react";
import { version as appVersion } from "../../../package.json";
import { SettingRow, SwitchRow } from "@/components/settings/controls";
import { SettingsCard } from "@/components/settings/SettingsCard";
import { Button } from "@/components/ui/button";
import { useAndroidUpdate, useAndroidUpdateChecks } from "@/hooks/useAndroidUpdate";
import { releasePage } from "@/lib/androidUpdates";
import { openExternalUrl } from "@/lib/runtime";
import { useAppStore } from "@/store/appStore";

function ReleaseButton({ version }: { version: string }) {
  return (
    <Button size="sm" className="shrink-0" onClick={() => void openExternalUrl(releasePage(version)).catch(() => {})}><ExternalLink /> See release</Button>
  );
}

/** A quiet line above the page when there's a newer version for Android. */
export function AndroidUpdateNotice() {
  useAndroidUpdateChecks();
  const { version, dismissed, dismiss } = useAndroidUpdate();
  if (!version || dismissed) return null;
  return (
    <div role="status" className="flex items-center gap-2 border-b bg-card px-4 py-2 text-sm">
      <span className="min-w-0 flex-1">Glint {version} is available.</span>
      <ReleaseButton version={version} />
      <Button variant="ghost" size="icon-sm" aria-label="Dismiss until the next version" onClick={dismiss}><X /></Button>
    </div>
  );
}

export function AndroidUpdatesCard({ children }: { children: ReactNode }) {
  const devUpdates = useAppStore((s) => s.enableDevUpdates);
  const setDevUpdates = useAppStore((s) => s.setEnableDevUpdates);
  const { version, check } = useAndroidUpdate();
  const [checking, setChecking] = useState(false);
  const [status, setStatus] = useState<string | null>(null);

  const checkNow = async () => {
    setChecking(true);
    setStatus("Checking for updates...");
    try {
      setStatus((await check()) ? null : `You have the latest ${devUpdates ? "test" : "stable"} version.`);
    } catch {
      setStatus("Couldn't check for updates. Try again later.");
    } finally {
      setChecking(false);
    }
  };

  return (
    <SettingsCard icon={RefreshCw} title="Updates">
      <SettingRow
        id="setting-android-updates"
        label={`Glint ${appVersion}`}
        desc={<span role="status">{status ?? (version ? `Version ${version} is available. Download it from its release page.` : "Glint looks for new versions on GitHub once a day.")}</span>}
      >
        {version && !status ? (
          <ReleaseButton version={version} />
        ) : (
          <Button variant="outline" size="sm" className="shrink-0" disabled={checking} onClick={() => void checkNow()}>
            {checking ? <Loader2 className="animate-spin" /> : <RefreshCw />}
            Check now
          </Button>
        )}
      </SettingRow>
      <SwitchRow
        label="Get test versions"
        desc="New features sooner, with more bugs."
        checked={devUpdates}
        onChange={(on) => {
          setStatus(null);
          setDevUpdates(on);
        }}
      />
      {children}
    </SettingsCard>
  );
}
