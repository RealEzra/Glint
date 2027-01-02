import { useCallback, useEffect, useState } from "react";
import { invoke } from "@/lib/ipc";
import { Check, Copy, Download, ExternalLink, Loader2, Play, RefreshCw, Square, Zap } from "lucide-react";
import { SettingRow, SwitchRow } from "@/components/settings/controls";
import { SectionReset, SettingsCard } from "@/components/settings/SettingsCard";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { MoreOptions } from "@/components/ui/more-options";
import { isAndroidRuntime, isTauriRuntime, openExternalUrl } from "@/lib/runtime";
import { soloistStep, type ManagedSoloistStatus } from "@/lib/soloist/setupStep";
import { startCommand } from "@/lib/soloist/startCommand";
import { cn } from "@/lib/utils";
import { useAppStore } from "@/store/appStore";
import { usePlayerStore } from "@/store/playerStore";

const DEFAULT_WS = "ws://127.0.0.1:9090";
const errorText = (err: unknown) => (err instanceof Error ? err.message : String(err));

export function SoloistTab() {
  const enabled = useAppStore((s) => s.soloistEnabled);
  const setEnabled = useAppStore((s) => s.setSoloistEnabled);
  const wsUrl = useAppStore((s) => s.soloistWsUrl);
  const setWsUrl = useAppStore((s) => s.setSoloistWsUrl);
  const apiKey = useAppStore((s) => s.soloistApiKey);
  const setApiKey = useAppStore((s) => s.setSoloistApiKey);
  const rememberKey = useAppStore((s) => s.soloistRememberKey);
  const setRememberKey = useAppStore((s) => s.setSoloistRememberKey);
  const autoStart = useAppStore((s) => s.soloistAutoStart);
  const setAutoStart = useAppStore((s) => s.setSoloistAutoStart);
  const deviceName = useAppStore((s) => s.soloistDeviceName);
  const setDeviceName = useAppStore((s) => s.setSoloistDeviceName);
  const connection = usePlayerStore((s) => s.soloistStatus);
  const connectionError = usePlayerStore((s) => s.soloistError);
  const connect = usePlayerStore((s) => s.connectSoloist);

  const managesSoloist = isTauriRuntime() && !isAndroidRuntime();
  const [managed, setManaged] = useState<ManagedSoloistStatus | null>(null);
  const [busy, setBusy] = useState<"download" | "start" | "stop" | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [customUrl, setCustomUrl] = useState("");
  const [wsInput, setWsInput] = useState(wsUrl);
  const [copied, setCopied] = useState(false);
  useEffect(() => setWsInput(wsUrl), [wsUrl]);

  const refresh = useCallback(async () => {
    try {
      setManaged(await invoke<ManagedSoloistStatus>("get_soloist_status"));
    } catch {
      // Keep the last known status
    }
  }, []);
  useEffect(() => {
    if (!managesSoloist) return;
    void refresh();
    const id = window.setInterval(() => void refresh(), 2500);
    return () => window.clearInterval(id);
  }, [managesSoloist, refresh]);

  const run = async (action: "download" | "start" | "stop") => {
    setBusy(action);
    setError(null);
    try {
      if (action === "download") {
        setManaged(await invoke<ManagedSoloistStatus>("download_soloist", { customUrl: customUrl.trim() || null }));
      } else if (action === "stop") {
        setManaged(await invoke<ManagedSoloistStatus>("stop_soloist"));
      } else {
        const wsAddr = wsInput.trim() || DEFAULT_WS;
        setWsUrl(wsAddr);
        setManaged(await invoke<ManagedSoloistStatus>("start_soloist", { apiKey, deviceName: deviceName || "Glint", wsAddr }));
        setEnabled(true);
        window.setTimeout(() => connect(wsAddr), 600);
      }
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusy(null);
    }
  };

  const reconnect = () => {
    const url = wsInput.trim() || DEFAULT_WS;
    setWsUrl(url);
    if (enabled) connect(url);
  };

  const step = soloistStep(managed, connection === "connected", apiKey.trim() !== "");
  const windows = /^Win/.test(navigator.platform);
  const command = startCommand({
    program: managed?.binaryPath || "soloist",
    deviceName: deviceName || "Glint",
    address: (wsInput.trim() || DEFAULT_WS).replace(/^wss?:\/\//, ""),
    windows,
  });
  const problem = error || managed?.lastError || (step.tone !== "good" ? connectionError : null);

  return (
    <>
      <SettingsCard
        icon={Zap}
        title="Spotify Soloist"
        desc="Spotify's own small player for your computer. With it, Glint can show and change your Spotify queue, and control shuffle, repeat and volume. Lyrics and basic controls work without it."
      >
        <div className="flex flex-wrap items-center justify-between gap-4 rounded-xl border border-border/60 bg-muted/30 p-4">
          <div role="status" className="flex min-w-0 items-start gap-3">
            <span
              aria-hidden
              className={cn("mt-1.5 h-2.5 w-2.5 shrink-0 rounded-full", step.tone === "good" ? "bg-emerald-500" : step.tone === "waiting" ? "bg-amber-500" : "bg-muted-foreground/50")}
            />
            <div>
              <p className="font-semibold">{step.title}</p>
              <p className="text-xs text-muted-foreground">{step.detail}</p>
            </div>
          </div>
          {managesSoloist && step.action !== "none" && (
            <Button
              variant={step.action === "stop" ? "outline" : "default"}
              disabled={busy !== null || (step.action === "start" && !apiKey.trim())}
              onClick={() => void run(step.action as "download" | "start" | "stop")}
            >
              {busy ? <Loader2 className="animate-spin" /> : step.action === "download" ? <Download /> : step.action === "start" ? <Play /> : <Square />}
              {step.action === "download"
                ? busy ? "Downloading..." : managed?.expired ? "Update Soloist" : "Download Soloist"
                : step.action === "start"
                ? busy ? "Starting..." : "Start Soloist"
                : busy ? "Stopping..." : "Stop"}
            </Button>
          )}
        </div>
        {problem && <p role="alert" className="text-xs text-amber-500">{problem}</p>}

        {managesSoloist && (
          <>
            <SettingRow stacked id="setting-soloist-key" label="Spotify API key" desc="Create one in Spotify's developer dashboard, then paste it here.">
              <div className="flex gap-2">
                <Input type="password" aria-label="Spotify API key" value={apiKey} onChange={(e) => setApiKey(e.target.value)} placeholder="spak_..." className="font-mono text-xs" />
                <Button variant="outline" onClick={() => openExternalUrl("https://developer.spotify.com/dashboard")}><ExternalLink /> Get a key</Button>
              </div>
            </SettingRow>
            <SwitchRow label="Remember the key" desc="Saved on this computer." checked={rememberKey} onChange={setRememberKey} />
            <SwitchRow
              id="setting-soloist-auto-start"
              label="Start with Glint"
              desc={!managed?.installed || !apiKey.trim() ? "Download Soloist and add your key first." : undefined}
              checked={autoStart}
              disabled={!managed?.installed || !apiKey.trim()}
              onChange={setAutoStart}
            />
          </>
        )}
      </SettingsCard>

      <MoreOptions label="Advanced">
        <SwitchRow id="setting-auto-connect-to-soloist" label="Connect automatically" desc="Without Soloist, Glint follows whichever app is playing." checked={enabled} onChange={setEnabled} />
        <SettingRow stacked label="Connection address">
          <div className="flex gap-2">
            <Input aria-label="Connection address" value={wsInput} onChange={(e) => setWsInput(e.target.value)} onKeyDown={(e) => e.key === "Enter" && reconnect()} placeholder={DEFAULT_WS} className="font-mono text-xs" />
            <Button variant="outline" onClick={reconnect} disabled={!enabled}><RefreshCw /> Reconnect</Button>
          </div>
        </SettingRow>
        {managesSoloist && (
          <>
            <SettingRow stacked label="Device name" desc="How this computer shows up in Spotify.">
              <Input aria-label="Device name" value={deviceName} onChange={(e) => setDeviceName(e.target.value)} placeholder="Glint" className="text-xs" />
            </SettingRow>
            <SettingRow stacked label="Download again" desc={managed?.binaryPath ? <span className="break-all">Installed at {managed.binaryPath}</span> : "Comes straight from Spotify's servers."}>
              <div className="flex gap-2">
                <Input aria-label="Other download address" value={customUrl} onChange={(e) => setCustomUrl(e.target.value)} placeholder={managed?.defaultDownloadUrl || "Other download address (optional)"} className="font-mono text-xs" />
                <Button variant="outline" disabled={busy !== null} onClick={() => void run("download")}><Download /> Download</Button>
              </div>
            </SettingRow>
          </>
        )}
        <SettingRow stacked label="Start it yourself" desc={`Put your key in the variable SOLOIST_API_KEY, then run this in ${windows ? "PowerShell" : "a terminal"} instead of using the button above.`}>
          <div className="flex items-start gap-2 rounded-xl border bg-muted/40 p-3">
            <pre className="min-w-0 flex-1 whitespace-pre-wrap break-all font-mono text-xs">{command}</pre>
            <Button
              variant="ghost"
              size="icon-sm"
              aria-label={copied ? "Copied" : "Copy command"}
              onClick={() => {
                void navigator.clipboard.writeText(command).then(() => {
                  setCopied(true);
                  window.setTimeout(() => setCopied(false), 1800);
                }, () => {});
              }}
            >
              {copied ? <Check /> : <Copy />}
            </Button>
          </div>
        </SettingRow>
        {managesSoloist && (
          <SettingRow stacked label="Log">
            <div tabIndex={0} role="region" aria-label="Soloist log" className="max-h-44 overflow-y-auto rounded-xl border bg-zinc-950/90 p-3 font-mono text-xs text-zinc-300">
              {managed?.logs.length ? managed.logs.map((line, i) => <div key={i}>{line}</div>) : <span className="text-zinc-400">Nothing yet.</span>}
            </div>
          </SettingRow>
        )}
      </MoreOptions>
      <SectionReset section="soloist" name="Soloist" />
    </>
  );
}
