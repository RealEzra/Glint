import { useCallback, useEffect, useState } from "react";
import { invoke } from "@/lib/ipc";
import { Check, ShieldCheck } from "lucide-react";
import { SettingRow, SwitchRow } from "@/components/settings/controls";
import { SettingsCard } from "@/components/settings/SettingsCard";
import { Button } from "@/components/ui/button";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { cn } from "@/lib/utils";

interface Permissions {
  requests: boolean;
  lights: boolean;
  effects: boolean;
}

interface PairedDevice {
  id: string;
  name: string;
  addedAt: number;
  lastUsed: number;
  /** What it can do besides playing music. */
  may: Permissions;
}

export interface PairingInfo {
  allowAll: boolean;
  devices: PairedDevice[];
  /** Goes in the code to scan. Works once. */
  link: string;
  /** Six digits to type. Null for a few minutes after too many wrong tries. */
  code: string | null;
}

const REFRESH_MS = 2000;

/** Keeps the shown code and the list of devices up to date while Settings is open. */
export function usePairing(enabled: boolean) {
  const [info, setInfo] = useState<PairingInfo | null>(null);
  const [error, setError] = useState("");

  const refresh = useCallback(async () => {
    try {
      const next = await invoke<PairingInfo | null>("get_pairing");
      setInfo((old) => (JSON.stringify(old) === JSON.stringify(next) ? old : next));
    } catch (e) {
      setInfo(null);
      setError(String(e));
    }
  }, []);

  useEffect(() => {
    if (!enabled) return;
    void refresh();
    const id = window.setInterval(() => !document.hidden && void refresh(), REFRESH_MS);
    return () => window.clearInterval(id);
  }, [enabled, refresh]);

  const run = async (command: string, args: Record<string, unknown>) => {
    setError("");
    await invoke(command, args).catch((e) => setError(String(e)));
    await refresh();
  };
  return {
    info,
    error,
    /** Without an ID, removes every device. */
    remove: (id: string | null) => run("remove_paired_devices", { id }),
    setMay: (id: string, may: Permissions) => run("set_device_permissions", { id, may }),
    setAllowAll: (allow: boolean) => run("set_allow_all_devices", { allow }),
  };
}

/** Whether other screens can connect. `reason` is only there for unusual errors. */
export interface ServerInfo {
  state: "starting" | "running" | "thisComputerOnly" | "portTaken" | "failed";
  reason?: string;
}

/** Null until Glint knows, and in the browser. */
export function useServerInfo(enabled: boolean) {
  const [info, setInfo] = useState<ServerInfo | null>(null);

  const refresh = useCallback(async () => {
    const next = await invoke<ServerInfo>("get_server_status").catch(() => null);
    setInfo((old) => (old?.state === next?.state && old?.reason === next?.reason ? old : next));
  }, []);

  useEffect(() => {
    if (!enabled) return;
    void refresh();
    const id = window.setInterval(() => !document.hidden && void refresh(), REFRESH_MS);
    return () => window.clearInterval(id);
  }, [enabled, refresh]);

  const retry = async () => {
    await invoke("retry_server").catch(() => {});
    window.setTimeout(() => void refresh(), 300);
  };
  return { info, retry };
}

const serverProblem = ({ state, reason }: ServerInfo, port: number): string | null => {
  if (state === "thisComputerOnly") return `Another app is using port ${port}, so other devices can't connect. Close it, then try again.`;
  if (state === "portTaken") return `Another app is using port ${port}, so nothing can connect. Close it, and Glint connects by itself.`;
  if (state === "failed") return `Glint couldn't start its local server on port ${port}. ${reason ?? ""}`.trim();
  return null;
};

/** Says whether phones, OBS and the Car Thing can connect to this computer. */
export function ServerStatusRow({ server: { info, retry }, port, onlyProblems }: { server: ReturnType<typeof useServerInfo>; port: number; onlyProblems?: boolean }) {
  if (!info) return null;
  const problem = serverProblem(info, port);
  if (onlyProblems && !problem) return null;
  return (
    <div id="setting-local-server" role="status" className={cn("flex flex-wrap items-center gap-x-3 gap-y-2 rounded-xl border p-3 text-sm", problem && "border-destructive/50 bg-destructive/10")}>
      <span aria-hidden className={cn("h-2 w-2 shrink-0 rounded-full", problem ? "bg-destructive" : info.state === "running" ? "bg-primary" : "bg-muted-foreground")} />
      <span className="min-w-0 flex-1">{problem ?? (info.state === "running" ? "Ready for other devices to connect." : "Getting ready…")}</span>
      {problem && <Button variant="outline" size="sm" onClick={() => void retry()}>Try again</Button>}
    </div>
  );
}

/** The code for people who typed the address. */
export function PairingCode({ info }: { info: PairingInfo | null }) {
  if (!info || info.allowAll) return null;
  if (!info.code) {
    return <p role="status" className="text-sm">Too many wrong codes were tried. Scan the code instead, or wait a few minutes for new digits to type.</p>;
  }
  return (
    <p className="text-sm">
      If the device asks for a code, type{" "}
      <strong className="whitespace-nowrap font-mono text-lg tabular-nums tracking-wider">{info.code.slice(0, 3)} {info.code.slice(3)}</strong>
    </p>
  );
}

/** Things only some devices should do, each with its own switch. */
const EXTRAS: { key: keyof Permissions; label: string }[] = [
  { key: "requests", label: "Approve song requests" },
  { key: "lights", label: "Turn the lights on or off" },
  { key: "effects", label: "Play with the effects and pads" },
];

const day = (ms: number) => new Date(ms).toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric" });

export function PairedDevices({ pairing: { info, error, remove, setMay, setAllowAll } }: { pairing: ReturnType<typeof usePairing> }) {
  const [asking, setAsking] = useState(false);
  const devices = info?.devices ?? [];
  return (
    <SettingsCard icon={ShieldCheck} title="Who can connect" desc="Other devices can only see your library and control your music after you pair them. Apps on this computer, like OBS and DeskThing, always can.">
      <SettingRow
        stacked={devices.length > 0}
        id="setting-paired-devices"
        label="Paired devices"
        desc={devices.length === 0 ? "None yet. Scan the code above with your phone to add it." : "Choose what else a device can do. Removed ones lose access right away and have to pair again."}
      >
        {devices.length > 0 && (
          <>
            <ul className="divide-y rounded-xl border">
              {devices.map((d) => (
                <li key={d.id} className="space-y-2 px-3 py-2">
                  <div className="flex items-center justify-between gap-3">
                  <div className="min-w-0">
                    <p className="text-sm">{d.name}</p>
                    <p className="text-xs text-muted-foreground">Added {day(d.addedAt)} · Last used {day(d.lastUsed)}</p>
                  </div>
                  <Button variant="ghost" size="sm" className="shrink-0" aria-label={`Remove ${d.name}, added ${day(d.addedAt)}`} onClick={() => void remove(d.id)}>Remove</Button>
                  </div>
                  <div role="group" aria-label={`${d.name} can also`} className="flex flex-wrap items-center gap-1.5 text-xs text-muted-foreground">
                    Can also
                    {EXTRAS.map(({ key, label }) => (
                      <button
                        key={key}
                        type="button"
                        aria-pressed={d.may[key]}
                        onClick={() => void setMay(d.id, { ...d.may, [key]: !d.may[key] })}
                        className={cn(
                          "inline-flex min-h-7 cursor-pointer items-center gap-1 rounded-full border px-2.5 font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                          d.may[key] ? "border-primary bg-primary/12 text-foreground" : "border-border/70 hover:bg-accent/60 hover:text-foreground"
                        )}
                      >
                        {d.may[key] && <Check aria-hidden className="h-3 w-3 text-primary" />}
                        {label}
                      </button>
                    ))}
                  </div>
                </li>
              ))}
            </ul>
            {devices.length > 1 && <Button variant="outline" size="sm" onClick={() => setAsking(true)}>Remove all</Button>}
          </>
        )}
      </SettingRow>
      <SwitchRow
        id="setting-allow-all-devices"
        label="Allow all devices without pairing"
        desc="Anyone on your network can then see what's playing, browse your library and control your music. Only turn this on if you trust everyone who uses it."
        checked={info?.allowAll ?? false}
        disabled={!info}
        onChange={(allow) => void setAllowAll(allow)}
      />
      {error && <p role="alert" className="text-xs text-destructive">{error}</p>}
      {asking && (
        <ConfirmDialog
          title="Remove all devices?"
          description="Every phone, tablet and other computer loses access right away. You can pair them again."
          action="Remove all"
          onConfirm={() => void remove(null)}
          onClose={() => setAsking(false)}
        />
      )}
    </SettingsCard>
  );
}
