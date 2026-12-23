import { useCallback, useEffect, useState } from "react";
import { Check, ExternalLink, Loader2, ShieldCheck, Smartphone, Volume2 } from "lucide-react";
import { Segmented, SettingRow, SliderRow, SwitchRow } from "@/components/settings/controls";
import { SettingsCard } from "@/components/settings/SettingsCard";
import { Button } from "@/components/ui/button";
import { useAudioDetails } from "@/hooks/useAudioDetails";
import {
  allowOnPhone,
  allowWithShizuku,
  getPhoneSetup,
  getShizukuStatus,
  readAppVolumes,
  setAppVolume,
  type AppVolume,
  type PhoneItem,
  type PhoneSetup,
  type ShizukuStatus,
} from "@/lib/android/phone";
import { getAndroidBridge } from "@/lib/runtime";
import { useAppStore, type DockBrightness } from "@/store/appStore";

const REFRESH_MS = 2000;

const PERMISSIONS: { id: PhoneItem; label: string; desc: string }[] = [
  { id: "notifications", label: "See what's playing", desc: "Shows and controls music from other apps. Android calls it notification access." },
  { id: "music", label: "Music on this phone", desc: "Fills your Library with the songs stored here." },
  { id: "audio", label: "React to sound", desc: "Lets the visualizer follow the music. Android calls it microphone access, but Glint doesn't record." },
  { id: "battery", label: "Stay awake in the background", desc: "Stops Android from closing Glint to save battery." },
];

const BRIGHTNESS: { id: DockBrightness; label: string }[] = [
  { id: "phone", label: "Phone's own" },
  { id: "dim", label: "Dim" },
  { id: "medium", label: "Medium" },
  { id: "bright", label: "Bright" },
];

/** Android's permissions and Shizuku, followed while the page is open because both can change outside Glint. */
function usePhoneState() {
  const read = () => ({ setup: getPhoneSetup(), shizuku: getShizukuStatus() });
  const [state, setState] = useState<{ setup: PhoneSetup | null; shizuku: ShizukuStatus | null }>(read);
  const refresh = useCallback(() => setState(read()), []);
  useEffect(() => {
    const id = window.setInterval(() => !document.hidden && refresh(), REFRESH_MS);
    return () => window.clearInterval(id);
  }, [refresh]);
  return { ...state, refresh };
}

export function PhoneCards() {
  const { setup, shizuku, refresh } = usePhoneState();
  if (!setup) return null;
  return (
    <>
      <PermissionsCard setup={setup} shizuku={shizuku} refresh={refresh} />
      <DockCard setup={setup} refresh={refresh} />
      <SoundCard shizuku={shizuku} />
    </>
  );
}

function PermissionsCard({ setup, shizuku, refresh }: { setup: PhoneSetup; shizuku: ShizukuStatus | null; refresh: () => void }) {
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const missing = PERMISSIONS.filter((p) => !setup[p.id]);

  const allowAll = async () => {
    setBusy(true);
    setMessage("");
    const failed = await allowWithShizuku(missing.map((p) => p.id)).catch(() => missing.map((p) => p.id));
    refresh();
    setBusy(false);
    const names = PERMISSIONS.filter((p) => failed.includes(p.id)).map((p) => p.label);
    setMessage(names.length === 0 ? "" : `Android didn't allow: ${names.join(", ")}. Use the Allow button beside it instead.`);
  };

  return (
    <SettingsCard icon={ShieldCheck} title="Permissions">
      <div id="setting-permissions" className="space-y-4">
        {PERMISSIONS.map((p) => (
          <SettingRow key={p.id} label={p.label} desc={p.desc}>
            {setup[p.id] ? (
              <span className="flex shrink-0 items-center gap-1 text-xs text-muted-foreground"><Check className="h-4 w-4 text-primary" /> Allowed</span>
            ) : (
              <Button variant="outline" size="sm" className="shrink-0" aria-label={`Allow: ${p.label}`} onClick={() => void allowOnPhone(p.id).then(refresh)}>Allow</Button>
            )}
          </SettingRow>
        ))}
      </div>
      <div className="space-y-3 rounded-xl border border-border/60 p-4">
        <ShizukuHelp shizuku={shizuku} done={missing.length === 0} />
        {!shizuku?.granted ? (
          <Button
            size="sm"
            variant={shizuku?.running ? "default" : "outline"}
            onClick={() => (shizuku?.running ? getAndroidBridge()?.requestShizukuPermission?.() : getAndroidBridge()?.openShizuku?.())}
          >
            {shizuku?.running ? <ShieldCheck /> : <ExternalLink />}
            {shizuku?.running ? "Connect Shizuku" : shizuku?.installed ? "Open Shizuku" : "Get Shizuku"}
          </Button>
        ) : (
          missing.length > 0 && (
            <Button size="sm" disabled={busy} onClick={() => void allowAll()}>
              {busy ? <Loader2 className="animate-spin" /> : <ShieldCheck />} Allow all {missing.length}
            </Button>
          )
        )}
        <p role="status" className="text-xs text-muted-foreground empty:hidden">{message}</p>
      </div>
    </SettingsCard>
  );
}

function ShizukuHelp({ shizuku, done }: { shizuku: ShizukuStatus | null; done: boolean }) {
  const text = shizuku?.granted
    ? done ? "Connected. Everything above is allowed." : "Connected. Glint can allow everything above in one tap."
    : shizuku?.running
      ? "Shizuku is running. Connect it to allow everything in one tap."
      : shizuku?.installed
        ? "Shizuku isn't running. Open it and tap Start. Android stops it whenever the phone restarts."
        : "A free app that lets Glint allow everything in one tap and set the volume of each app. No root needed.";
  return (
    <div>
      <p className="text-sm font-medium">Shizuku <span className="font-normal text-muted-foreground">(optional)</span></p>
      <p role="status" className="text-xs text-muted-foreground">{text}</p>
    </div>
  );
}

function DockCard({ setup, refresh }: { setup: PhoneSetup; refresh: () => void }) {
  const dockMode = useAppStore((s) => s.shizukuDockMode);
  const setDockMode = useAppStore((s) => s.setShizukuDockMode);
  const quiet = useAppStore((s) => s.shizukuDockDnd);
  const setQuiet = useAppStore((s) => s.setShizukuDockDnd);
  const onCharge = useAppStore((s) => s.dockOnCharge);
  const setOnCharge = useAppStore((s) => s.setDockOnCharge);
  const landscape = useAppStore((s) => s.dockLandscape);
  const setLandscape = useAppStore((s) => s.setDockLandscape);
  const brightness = useAppStore((s) => s.dockBrightness);
  const setBrightness = useAppStore((s) => s.setDockBrightness);

  const change = (set: (on: boolean) => void, needs: PhoneItem) => (on: boolean) => {
    set(on);
    if (on && !setup[needs]) void allowOnPhone(needs).then(refresh);
  };
  const needs = (item: PhoneItem, text: string) => (
    <div className="flex items-center justify-between gap-3 rounded-lg bg-muted/40 px-3 py-2 text-xs">
      <span>{text}</span>
      <Button variant="outline" size="sm" className="shrink-0" onClick={() => void allowOnPhone(item).then(refresh)}>Allow</Button>
    </div>
  );

  return (
    <SettingsCard icon={Smartphone} title="Dock mode">
      <SwitchRow
        id="setting-dock-mode"
        label="Use dock mode"
        desc="Keeps the screen on and hides Android's bars while the Ambient player is open."
        checked={dockMode}
        onChange={setDockMode}
      />
      {dockMode && (
        <>
          <SwitchRow
            label="Open when charging starts"
            desc="Opens the Ambient player, and closes it again when you unplug. If the phone is locked, it's there once you unlock."
            checked={onCharge}
            onChange={change(setOnCharge, "overlay")}
          />
          {onCharge && !setup.overlay && needs("overlay", "To open over other apps, Glint needs to be allowed to display over them.")}
          <SwitchRow
            label="Do Not Disturb"
            desc="Silences notifications while docked. If yours was already on, it stays on afterwards."
            checked={quiet}
            onChange={change(setQuiet, "dnd")}
          />
          {quiet && !setup.dnd && needs("dnd", "Android needs you to let Glint use Do Not Disturb.")}
          <SwitchRow label="Keep sideways" desc="Turns the screen to landscape, even if rotation is locked." checked={landscape} onChange={setLandscape} />
          <SettingRow label="Screen brightness" stacked>
            <Segmented label="Screen brightness" options={BRIGHTNESS} value={brightness} onChange={setBrightness} />
          </SettingRow>
        </>
      )}
    </SettingsCard>
  );
}

function SoundCard({ shizuku }: { shizuku: ShizukuStatus | null }) {
  const details = useAudioDetails(true);
  const available = Boolean(shizuku?.appVolume);
  const [apps, setApps] = useState<AppVolume[]>([]);

  useEffect(() => {
    if (!available) return;
    let stopped = false;
    const read = () =>
      void readAppVolumes().then((next) => {
        if (stopped) return;
        // Keep the slider where the finger is; only the list of apps comes from Android
        setApps((now) => next.map((a) => now.find((n) => n.app === a.app) ?? a));
      }).catch(() => {});
    read();
    const id = window.setInterval(() => !document.hidden && read(), REFRESH_MS * 2);
    return () => {
      stopped = true;
      window.clearInterval(id);
    };
  }, [available]);

  return (
    <SettingsCard icon={Volume2} title="Sound">
      {details && (
        <SettingRow label="Playing through" desc={details.outputDevice}>
          <span className="shrink-0 text-right text-xs tabular-nums text-muted-foreground">{details.badge.replace(`${details.outputDevice} · `, "")}</span>
        </SettingRow>
      )}
      <SettingRow
        id="setting-app-volume"
        label="Volume of each app"
        desc={
          !available
            ? shizuku?.granted ? "Needs Android 13 or newer." : "Turn one app down and leave the rest alone. Needs Shizuku and Android 13 or newer."
            : apps.length === 0 ? "Play something, and its app shows up here." : "Goes back to normal when Glint closes."
        }
        stacked
      >
        {available && apps.length > 0 && (
          <div className="space-y-3">
            {apps.map((a) => (
              <SliderRow
                key={a.app}
                label={a.label}
                value={Math.round(a.volume * 100)}
                shown={`${Math.round(a.volume * 100)}%`}
                min={0}
                max={100}
                step={5}
                onChange={(v) => {
                  setApps((now) => now.map((n) => (n.app === a.app ? { ...n, volume: v / 100 } : n)));
                  void setAppVolume(a.app, v / 100).catch(() => {});
                }}
              />
            ))}
          </div>
        )}
      </SettingRow>
    </SettingsCard>
  );
}
