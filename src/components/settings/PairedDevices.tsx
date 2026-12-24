import { useCallback, useEffect, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { ShieldCheck } from "lucide-react";
import { SettingRow, SwitchRow } from "@/components/settings/controls";
import { SettingsCard } from "@/components/settings/SettingsCard";
import { Button } from "@/components/ui/button";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";

interface PairedDevice {
  id: string;
  name: string;
  addedAt: number;
  lastUsed: number;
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
    setAllowAll: (allow: boolean) => run("set_allow_all_devices", { allow }),
  };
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

const day = (ms: number) => new Date(ms).toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric" });

export function PairedDevices({ pairing: { info, error, remove, setAllowAll } }: { pairing: ReturnType<typeof usePairing> }) {
  const [asking, setAsking] = useState(false);
  const devices = info?.devices ?? [];
  return (
    <SettingsCard icon={ShieldCheck} title="Who can connect" desc="Other devices can only see and control your music after you pair them. Apps on this computer, like OBS and DeskThing, always can.">
      <SettingRow
        stacked={devices.length > 0}
        id="setting-paired-devices"
        label="Paired devices"
        desc={devices.length === 0 ? "None yet. Scan the code above with your phone to add it." : "Removed devices lose access right away and have to pair again."}
      >
        {devices.length > 0 && (
          <>
            <ul className="divide-y rounded-xl border">
              {devices.map((d) => (
                <li key={d.id} className="flex items-center justify-between gap-3 px-3 py-2">
                  <div className="min-w-0">
                    <p className="text-sm">{d.name}</p>
                    <p className="text-xs text-muted-foreground">Added {day(d.addedAt)} · Last used {day(d.lastUsed)}</p>
                  </div>
                  <Button variant="ghost" size="sm" className="shrink-0" aria-label={`Remove ${d.name}, added ${day(d.addedAt)}`} onClick={() => void remove(d.id)}>Remove</Button>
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
        desc="Anyone on your network can then see what's playing and control your music. Only turn this on if you trust everyone who uses it."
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
