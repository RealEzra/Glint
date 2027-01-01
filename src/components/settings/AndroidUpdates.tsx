import { useRef, useState, type ReactNode } from "react";
import { ExternalLink, Loader2, RefreshCw, X } from "lucide-react";
import { version as appVersion } from "../../../package.json";
import { SettingRow, SwitchRow } from "@/components/settings/controls";
import { SettingsCard } from "@/components/settings/SettingsCard";
import { Button } from "@/components/ui/button";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { useAndroidUpdate, useAndroidUpdateChecks } from "@/hooks/useAndroidUpdate";
import { devEnabled } from "@/lib/dev/devState";
import { releasePage } from "@/lib/androidUpdates";
import { invoke } from "@/lib/ipc";
import { getAndroidBridge, openExternalUrl } from "@/lib/runtime";
import { useAppStore } from "@/store/appStore";
import { useMessageStore } from "@/store/messageStore";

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

const TAPS = 7;
const TAP_MS = 800;

/** Tapping it seven times offers the dev tools, as Android does with its own. A phone has no file to turn them on with. */
function VersionNumber() {
  const taps = useRef({ count: 0, at: 0 });
  const [asks, setAsks] = useState(false);
  const tap = () => {
    if (devEnabled() || !getAndroidBridge()?.restartApp) return;
    const now = Date.now();
    taps.current = { count: now - taps.current.at < TAP_MS ? taps.current.count + 1 : 1, at: now };
    if (taps.current.count < TAPS) return;
    taps.current.count = 0;
    setAsks(true);
  };
  const turnOn = async () => {
    try {
      await invoke("set_dev_tools", { enabled: true });
      getAndroidBridge()?.restartApp?.();
    } catch (problem) {
      console.warn("Dev tools:", problem);
      useMessageStore.getState().showError("Glint couldn't turn on the dev tools.");
    }
  };
  return (
    <>
      <span onClick={tap}>Glint {appVersion}</span>
      {asks && (
        <ConfirmDialog
          title="Turn on the dev tools?"
          description="They're for finding bugs in Glint. They can make up songs and dates, and show what Glint does inside. You find them in search. Glint restarts."
          action="Turn on"
          onConfirm={() => void turnOn()}
          onClose={() => setAsks(false)}
        />
      )}
    </>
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
        label={<VersionNumber />}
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
