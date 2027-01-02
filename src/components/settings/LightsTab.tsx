import { useCallback, useEffect, useRef, useState } from "react";
import { KeyRound, Lightbulb, Loader2, Network, Plus, RefreshCw, Search, Trash2, Zap } from "lucide-react";
import { Segmented, SettingRow, SliderRow, SwitchRow } from "@/components/settings/controls";
import { DemoNote } from "@/components/demo/DemoNote";
import { ResetButton, SettingsCard } from "@/components/settings/SettingsCard";
import { Button } from "@/components/ui/button";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import { setListening, useAudioVisualizerStore } from "@/lib/audio/systemAudioVisualizer";
import {
  canUse, type FoundLight, isHub, type LightDevice, type LightIdle, type LightKind, type LightMode, type LightPart, type Lights, shownState, togglePart, usedParts,
} from "@/lib/lights/lights";
import { useReducedMotion } from "@/lib/motion";
import { invoke, listen } from "@/lib/native";
import { hasDesktopPages, openExternalUrl } from "@/lib/runtime";
import { cn } from "@/lib/utils";
import { useMessageStore } from "@/store/messageStore";

const messageOf = (err: unknown) => (err instanceof Error ? err.message : String(err));

const MODES: { id: LightMode; label: string; desc: string }[] = [
  { id: "calm", label: "Calm", desc: "Album colors that fade slowly." },
  { id: "beat", label: "Beat", desc: "Album colors that pulse gently on the beat." },
  { id: "spectrum", label: "Spectrum", desc: "Bass to treble along each strip or zone." },
];

/** For one device. */
const OWN_MODES: { id: LightMode | "shared"; label: string }[] = [{ id: "shared", label: "Shared" }, ...MODES];

const IDLE: { id: LightIdle; label: string }[] = [
  { id: "normal", label: "Back to normal" },
  { id: "dim", label: "Dim colors" },
  { id: "dark", label: "Dark" },
];

const KINDS: Record<LightKind, { name: string; placeholder: string; help: string }> = {
  openrgb: {
    name: "PC lights (OpenRGB)",
    placeholder: "127.0.0.1",
    help: "For RAM, coolers, motherboards, graphics cards and strips in your PC. Open OpenRGB and start the server in its SDK Server tab. Close iCUE, MSI Center and similar apps, because they change the same lights and the two will fight.",
  },
  hass: {
    name: "Home Assistant",
    placeholder: "http://homeassistant.local:8123",
    help: "For smart bulbs of almost any brand. In Home Assistant, open your profile, then Security, and create a long-lived access token.",
  },
  wled: { name: "WLED", placeholder: "192.168.1.50 or wled.local", help: "For LED strips and bulbs that run WLED. Lights that are off stay off." },
  lifx: {
    name: "LIFX",
    placeholder: "192.168.1.50",
    help: "Strips show a color for each zone, other lights one color. Lights that are off stay off. If the light runs one of its own effects, choose it again in the LIFX app afterward.",
  },
  govee: {
    name: "Govee",
    placeholder: "192.168.1.50",
    help: "In the Govee Home app, open the light's settings and turn on LAN Control. Models without that setting don't work. The whole light shows one color, at the brightness you set in the app. If it runs a scene, choose it again in the app afterward.",
  },
  hue: { name: "Philips Hue", placeholder: "192.168.1.50", help: "Choose Pair, then press the button on your Hue Bridge within a minute." },
  dirigera: { name: "IKEA DIRIGERA", placeholder: "192.168.1.50", help: "Choose Pair, then press the action button on the bottom of your hub within a minute. IKEA has no official way to do this, so an update could break it." },
};

const NOTES: Record<LightPart["note"], string> = {
  "": "",
  "no-size": "Has no size yet, so nothing can light up. In OpenRGB, set how many LEDs are on this header, then check again here.",
  "no-direct": "Has no mode that is safe for constant changes, so Glint leaves it alone.",
  "no-dim": "Can only turn on and off, so Glint leaves it alone.",
  warmth: "White only. Follows how warm and bright the colors are.",
  brightness: "One color only. Follows how bright the colors are.",
};

const STATES: Record<ReturnType<typeof shownState>, string> = {
  "": "",
  "all-off": "Lights are turned off",
  choose: "Choose which lights to use",
  off: "Off",
  waiting: "Waiting for music",
  connecting: "Connecting…",
  on: "Connected",
  problem: "",
};

export function LightsTab() {
  if (!hasDesktopPages()) {
    return (
      <SettingsCard icon={Lightbulb} title="Lights">
        <SettingRow id="setting-lights" label="Lights that follow the music" desc="Set this up in Glint's desktop app." children={null} />
      </SettingsCard>
    );
  }
  return <Setup />;
}

const SAVE_AFTER_MS = 250;
const LOOK_EVERY_MS = 2000;

/** The lights as Rust knows them. Changes show right away and are saved a moment later. */
function useLights() {
  const [lights, setLights] = useState<Lights | null>(null);
  const [error, setError] = useState<string | null>(null);
  const timer = useRef<number | undefined>(undefined);
  const latest = useRef<Lights | null>(null);
  const version = useRef(0);

  const take = useCallback((next: Lights) => {
    latest.current = next;
    setLights(next);
  }, []);
  const save = useCallback(async () => {
    window.clearTimeout(timer.current);
    if (timer.current === undefined || !latest.current) return;
    const mine = ++version.current;
    try {
      const saved = await invoke<Lights>("save_lights", { changes: latest.current });
      setError(null);
      if (version.current === mine) {
        timer.current = undefined;
        take(saved);
      }
    } catch (err) {
      if (version.current === mine) timer.current = undefined;
      setError(messageOf(err));
    }
  }, [take]);
  const change = useCallback((patch: Partial<Lights>) => {
    if (!latest.current) return;
    version.current++;
    take({ ...latest.current, ...patch });
    window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => void save(), SAVE_AFTER_MS);
  }, [save, take]);

  useEffect(() => {
    const look = async () => {
      const before = version.current;
      const next = await invoke<Lights>("get_lights").catch(() => null);
      // Not over something that was just changed
      if (next && timer.current === undefined && version.current === before) take(next);
    };
    void look();
    const id = window.setInterval(() => void look(), LOOK_EVERY_MS);
    return () => {
      window.clearInterval(id);
      void save();
    };
  }, [save, take]);

  return { lights, error, take, change, save };
}

/** As in the native app. Turning lights off, and the lights themselves, isn't part of a reset. */
const USUAL = { mode: "calm", idle: "normal", brightness: 0.7 } as const satisfies Partial<Lights>;

function Setup() {
  const { lights, error, take, change, save } = useLights();
  const [adding, setAdding] = useState(false);
  const reducedMotion = useReducedMotion();
  if (!lights) return null;
  const { devices, mode } = lights;
  const reset = () => {
    const { mode, idle, brightness } = lights;
    change(USUAL);
    return () => change({ mode, idle, brightness });
  };
  const changeDevice = (id: string, patch: Partial<LightDevice>) =>
    change({ devices: devices.map((d) => (d.id === id ? { ...d, ...patch } : d)) });

  return (
    <>
      <ResetButton name="Lights" reset={reset} />
      <DemoNote>These lights are made up, so you can try everything here. In the app, Glint finds the ones you have.</DemoNote>
      <SettingsCard icon={Lightbulb} title="Lights">
        <SwitchRow
          id="setting-lights"
          label="Lights that follow the music"
          desc="RAM, coolers, LED strips and smart bulbs take the colors of the album cover. Your lights go back to normal when you turn this off or quit Glint."
          checked={lights.enabled}
          onChange={(enabled) => change({ enabled })}
        />
        <Preview />
        <SettingRow stacked id="setting-lights-mode" label="Style" desc={MODES.find((m) => m.id === mode)?.desc}>
          <Segmented label="Style" options={MODES} value={mode} onChange={(m) => change({ mode: m })} />
        </SettingRow>
        {[mode, ...devices.map((d) => d.mode)].some((m) => m && m !== "calm") && <SoundHint reducedMotion={reducedMotion} />}
        <SliderRow id="setting-lights-brightness" label="Brightness" value={lights.brightness} shown={`${Math.round(lights.brightness * 100)}%`} min={0.05} max={1} step={0.05} onChange={(brightness) => change({ brightness })} />
        <SettingRow stacked id="setting-lights-idle" label="While music is paused">
          <Segmented label="While music is paused" options={IDLE} value={lights.idle} onChange={(idle) => change({ idle })} />
        </SettingRow>
        <p className="text-xs text-muted-foreground">
          Glint limits flashes, sudden changes and strong reds to be easier on people with photosensitive epilepsy, but it can't promise that lights are safe for everyone.
          {reducedMotion && " Your system asks for less motion, so lights only fade."}
        </p>
        {error && <p role="alert" className="text-xs text-destructive">{error}</p>}
      </SettingsCard>

      <SettingsCard
        icon={Zap}
        title="Your lights"
        aside={!adding && <Button variant="outline" size="sm" onClick={() => setAdding(true)}><Plus /> Add lights</Button>}
      >
        {adding && <ConnectLights known={devices} beforeAdding={save} onAdded={(next) => { take(next); setAdding(false); }} onClose={() => setAdding(false)} />}
        {devices.map((device) => (
          <DeviceRow key={device.id} device={device} known={devices} enabled={lights.enabled} onTurnOn={() => change({ enabled: true })} onChange={(patch) => changeDevice(device.id, patch)} beforeAction={save} onNew={take} />
        ))}
        {devices.length === 0 && !adding && (
          <p className="text-sm text-muted-foreground">No lights yet. The preview above shows what they would do.</p>
        )}
      </SettingsCard>
    </>
  );
}

function SoundHint({ reducedMotion }: { reducedMotion: boolean }) {
  const { active, error } = useAudioVisualizerStore();
  if (reducedMotion) return <p className="text-xs text-muted-foreground">With reduced motion, lights stay in the calm style.</p>;
  if (active && !error) return null;
  return (
    <div className="flex flex-wrap items-center gap-3 rounded-xl border border-border/70 p-3">
      <p role="status" className="min-w-40 flex-1 text-xs text-muted-foreground">
        {error ?? "This style needs “React to the music”, so Glint can hear it. Until then, lights stay calm."}
      </p>
      {!active && <Button size="sm" variant="outline" onClick={() => void setListening(true)}>React to the music</Button>}
    </div>
  );
}

/** The same colors that the lights get, so it works without any. */
function Preview() {
  const row = useRef<HTMLDivElement | null>(null);
  useEffect(() => {
    const stop = listen<[number, number, number][]>("lights-preview", ({ payload }) => {
      payload.forEach((color, i) => {
        const led = row.current?.children[i] as HTMLElement | undefined;
        if (led) led.style.backgroundColor = `rgb(${color.join(",")})`;
      });
    });
    // A Mac can say that the window is hidden when it isn't, so this also looks at the focus, and looks again
    const show = () => void invoke("preview_lights", { on: !document.hidden || document.hasFocus() }).catch((e) => console.warn("Lights preview:", e));
    show();
    const again = window.setInterval(show, 1000);
    document.addEventListener("visibilitychange", show);
    return () => {
      window.clearInterval(again);
      document.removeEventListener("visibilitychange", show);
      void invoke("preview_lights", { on: false }).catch(() => {});
      void stop.then((off) => off());
    };
  }, []);
  return (
    <div className="space-y-1.5">
      <div ref={row} role="img" aria-label="Preview of your lights" className="flex gap-1 rounded-xl bg-black p-3">
        {Array.from({ length: 24 }, (_, i) => <span key={i} className="h-5 min-w-0 flex-1 rounded-full" />)}
      </div>
      <p className="text-xs text-muted-foreground">Preview. It also runs while music is paused.</p>
    </div>
  );
}

function DeviceRow({ device, known, enabled, onTurnOn, onChange, beforeAction, onNew }: {
  device: LightDevice; known: LightDevice[]; enabled: boolean; onTurnOn: () => void; onChange: (patch: Partial<LightDevice>) => void; beforeAction: () => Promise<void>; onNew: (lights: Lights) => void;
}) {
  const [busy, setBusy] = useState(false);
  const [testing, setTesting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [removing, setRemoving] = useState(false);
  const [connecting, setConnecting] = useState<"key" | "address" | null>(null);
  const testTimer = useRef<number | undefined>(undefined);
  const { status, parts } = device;
  const usable = parts.filter(canUse);
  const used = usedParts(device);
  const hub = isHub(device.kind);
  const state = shownState(device, enabled);

  useEffect(() => () => window.clearTimeout(testTimer.current), []);

  const run = async (command: string) => {
    setBusy(true);
    setError(null);
    try {
      await beforeAction();
      onNew(await invoke<Lights>(command, { id: device.id }));
    } catch (err) {
      setError(messageOf(err));
    } finally {
      setBusy(false);
    }
  };
  const testDevice = async () => {
    if (testing) return;
    setTesting(true);
    setError(null);
    window.clearTimeout(testTimer.current);
    try {
      await beforeAction();
      await invoke("test_light", { id: device.id });
      useMessageStore.getState().show(`Testing ${device.name}…`);
    } catch (err) {
      const msg = messageOf(err);
      setError(msg);
      useMessageStore.getState().showError(msg);
    } finally {
      testTimer.current = window.setTimeout(() => setTesting(false), 1200);
    }
  };

  return (
    <div className="space-y-3 rounded-xl border border-border/70 p-4">
      <div className="flex items-center justify-between gap-4">
        <div className="min-w-0">
          <p className="truncate text-sm font-medium">{device.name}</p>
          <p role="status" className={cn("text-xs", status.message ? "text-destructive" : "text-muted-foreground")}>
            {status.message ?? ([STATES[state], device.address].filter(Boolean).join(" · "))}
          </p>
        </div>
        <div className="flex shrink-0 items-center gap-3">
          {state === "all-off" && <Button size="sm" variant="outline" onClick={onTurnOn}>Turn on</Button>}
          <Switch aria-label={`Use ${device.name}`} checked={device.on} onCheckedChange={(on) => onChange({ on })} />
        </div>
      </div>
      <SliderRow label="Brightness limit" value={device.brightness} shown={`${Math.round(device.brightness * 100)}%`} min={0.05} max={1} step={0.05} onChange={(brightness) => onChange({ brightness })} />
      {!hub && (device.mode !== null || known.filter((d) => !isHub(d.kind)).length > 1) && (
        <SettingRow stacked label="Style" desc={MODES.find((m) => m.id === device.mode)?.desc ?? "The one you chose for all lights."}>
          <Segmented label={`Style of ${device.name}`} options={OWN_MODES} value={device.mode ?? "shared"} onChange={(m) => onChange({ mode: m === "shared" ? null : m })} />
        </SettingRow>
      )}
      {hub && (
        <p className="text-xs text-muted-foreground">
          Bulbs always use the calm style and change every few seconds, because the network between smart bulbs is slow. Bulbs that are off stay off.
        </p>
      )}
      {(hub || parts.length > 1 || parts.some((p) => p.note)) && (
        <div role="group" aria-label={`Lights of ${device.name}`} className="max-h-72 space-y-2 overflow-y-auto">
          {hub && usable.length > 1 ? (
            <div className="flex items-center justify-between gap-2 pb-0.5">
              <span className="text-xs font-medium text-muted-foreground">
                {used.length === 0 ? "Choose which lights to use:" : `${used.length} of ${usable.length} selected`}
              </span>
              <div className="flex items-center gap-1">
                <Button
                  type="button"
                  size="sm"
                  variant="ghost"
                  className="h-6 px-2 text-xs"
                  disabled={used.length === usable.length}
                  onClick={() => onChange({ used: usable.map((p) => p.id) })}
                >
                  Select all
                </Button>
                <Button
                  type="button"
                  size="sm"
                  variant="ghost"
                  className="h-6 px-2 text-xs"
                  disabled={used.length === 0}
                  onClick={() => onChange({ used: [] })}
                >
                  None
                </Button>
              </div>
            </div>
          ) : (
            hub && used.length === 0 && <p className="text-xs font-medium">Choose which lights to use:</p>
          )}
          {parts.length === 0 && <p className="text-xs text-muted-foreground">There are no lights here yet.</p>}
          {parts.map((part) => (
            <label key={part.id} className={cn("flex items-start gap-2.5 text-xs", canUse(part) ? "cursor-pointer" : "text-muted-foreground")}>
              <input
                type="checkbox"
                className="mt-0.5 accent-primary"
                disabled={!canUse(part)}
                checked={used.includes(part.id)}
                onChange={(e) => onChange({ used: togglePart(device, part.id, e.target.checked) })}
              />
              <span className="min-w-0">
                {part.name}
                {!hub && part.leds > 1 && <span className="text-muted-foreground"> · {part.leds} LEDs</span>}
                {NOTES[part.note] && <span className="block text-muted-foreground">{NOTES[part.note]}</span>}
              </span>
            </label>
          ))}
        </div>
      )}
      {device.kind === "openrgb" && (
        <p className="text-xs text-muted-foreground">
          If colors flicker or change back, close iCUE, MSI Center or other lighting apps. Some effects are saved in the device itself. Those don't come back when Glint stops, only their colors, until you choose them again in OpenRGB.
        </p>
      )}
      {error && <p role="alert" className="text-xs text-destructive">{error}</p>}
      <div className="flex flex-wrap gap-2">
        <Button
          size="sm"
          variant={testing ? "secondary" : "outline"}
          disabled={testing || busy || (hub && used.length === 0)}
          onClick={() => void testDevice()}
        >
          {testing ? <Loader2 className="animate-spin" /> : <Lightbulb />} {testing ? "Testing…" : "Test"}
        </Button>
        <Button size="sm" variant="outline" disabled={busy} onClick={() => void run("refresh_light")}>{busy ? <Loader2 className="animate-spin" /> : <RefreshCw />} Check again</Button>
        {hub && (
          <Button size="sm" variant="outline" disabled={busy} aria-expanded={connecting === "key"} onClick={() => setConnecting(connecting === "key" ? null : "key")}>
            <KeyRound /> {device.kind === "hass" ? "Enter a new token" : "Pair again"}
          </Button>
        )}
        <Button size="sm" variant="outline" disabled={busy} aria-expanded={connecting === "address"} onClick={() => setConnecting(connecting === "address" ? null : "address")}><Network /> Change address</Button>
        <Button size="sm" variant="ghost" disabled={busy} onClick={() => setRemoving(true)}><Trash2 /> Remove</Button>
      </div>
      {connecting && (
        <ConnectLights
          key={connecting}
          known={known}
          again={device}
          start={connecting}
          beforeAdding={beforeAction}
          onAdded={(next) => { onNew(next); setError(null); setConnecting(null); }}
          onClose={() => setConnecting(null)}
        />
      )}
      {removing && (
        <ConfirmDialog
          title={`Remove ${device.name}?`}
          description={hub ? "Glint forgets its key and which lights you chose." : "Glint forgets which lights you chose."}
          action="Remove"
          onConfirm={() => void run("remove_light")}
          onClose={() => setRemoving(false)}
        />
      )}
    </div>
  );
}

/** Adds lights, or connects ones again that were reset or moved. Those keep what was chosen for them. */
function ConnectLights({ known, again, start, beforeAdding, onAdded, onClose }: {
  known: LightDevice[]; again?: LightDevice; start?: "key" | "address"; beforeAdding: () => Promise<void>; onAdded: (lights: Lights) => void; onClose: () => void;
}) {
  const [kind, setKind] = useState<LightKind>(again?.kind ?? "openrgb");
  const [address, setAddress] = useState(again?.address ?? "127.0.0.1");
  const [token, setToken] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [found, setFound] = useState<FoundLight[] | null>(null);
  const [searching, setSearching] = useState(false);
  const autoScanned = useRef(false);
  const pairs = kind === "hue" || kind === "dirigera";
  // Leaving the page stops waiting for the button
  useEffect(() => () => void invoke("cancel_add_light").catch(() => {}), []);

  const choose = (next: LightKind, at: string) => {
    if (busy) void invoke("cancel_add_light").catch(() => {});
    setKind(next);
    setAddress(at);
    setToken("");
    setError(null);
  };
  const add = async () => {
    if (busy || !address.trim()) return;
    setBusy(true);
    setError(null);
    try {
      await beforeAdding();
      onAdded(await invoke<Lights>("add_light", { kind, address, token: kind === "hass" ? token : null, again: again?.id ?? null }));
    } catch (err) {
      if (messageOf(err) !== "canceled") setError(messageOf(err));
    } finally {
      setBusy(false);
    }
  };
  const search = useCallback(async () => {
    setSearching(true);
    setError(null);
    try {
      const all = await invoke<FoundLight[]>("find_lights");
      setFound(again ? all.filter((f) => f.kind === again.kind) : all);
    } catch (err) {
      setError(messageOf(err));
    } finally {
      setSearching(false);
    }
  }, [again]);

  // Auto-scan once when opening the Add lights panel. For a new key the address is known.
  useEffect(() => {
    if (autoScanned.current || start === "key") return;
    autoScanned.current = true;
    void search();
  }, [search, start]);

  return (
    <form className="space-y-3 rounded-xl border border-border/70 p-4" onSubmit={(e) => { e.preventDefault(); void add(); }}>
      <div className="flex flex-wrap items-center gap-2">
        <Button type="button" size="sm" variant="outline" disabled={searching} onClick={() => void search()}>
          {searching ? <Loader2 className="animate-spin" /> : <Search />} Find devices
        </Button>
        <span className="min-w-40 flex-1 text-xs text-muted-foreground">
          {searching ? "Scanning your local network…" : "Searches your local network for supported lights."}
        </span>
      </div>
      {found && (
        <div role="status" className="flex flex-wrap gap-2">
          {found.length === 0 && <p className="text-xs text-muted-foreground">Nothing found. You can still type an address.</p>}
          {found.map((f) => (
            <Button key={`${f.kind} ${f.address}`} type="button" size="sm" variant="secondary" onClick={() => choose(f.kind, f.address)}>
              {f.name}{known.some((d) => d.kind === f.kind && d.address.endsWith(f.address)) && " (added)"}
            </Button>
          ))}
        </div>
      )}
      {!again && <select
        aria-label="Kind of lights"
        value={kind}
        onChange={(e) => choose(e.target.value as LightKind, e.target.value === "openrgb" ? "127.0.0.1" : "")}
        className="h-9 w-full rounded-lg border border-border bg-background px-2 text-sm"
      >
        {Object.entries(KINDS).map(([id, { name }]) => <option key={id} value={id}>{name}</option>)}
      </select>}
      <p className="text-xs text-muted-foreground">{KINDS[kind].help}</p>
      {kind === "hass" && !again && (
        <div className="space-y-1.5 text-xs text-muted-foreground">
          <p>
            Bulbs in Google Home, such as IKEA Matter bulbs, can be in both. In the Home Assistant app, go to Settings, Connectivity, Matter, then Add device. Choose that it's already in use, then Google Home.
          </p>
          <Button type="button" size="sm" variant="link" className="h-auto p-0" onClick={() => void openExternalUrl("https://www.home-assistant.io/integrations/matter/")}>How to share a Matter bulb</Button>
        </div>
      )}
      <Input aria-label="Address" autoFocus={start === "address"} value={address} onChange={(e) => setAddress(e.target.value)} placeholder={KINDS[kind].placeholder} disabled={busy} className="font-mono text-xs" />
      {kind === "hass" && (
        <Input type="password" autoComplete="off" autoFocus={start === "key"} aria-label="Long-lived access token" value={token} onChange={(e) => setToken(e.target.value)} placeholder="Long-lived access token" disabled={busy} className="font-mono text-xs" />
      )}
      {(kind === "hass" || pairs) && <p className="text-xs text-muted-foreground">The key is saved on this computer only and isn't in backups.</p>}
      {busy && pairs && <p role="status" className="text-xs font-medium">Press the button on your hub now.</p>}
      {error && <p role="alert" className="text-xs text-destructive">{error}</p>}
      <div className="flex gap-2">
        <Button type="submit" size="sm" disabled={busy || !address.trim() || (kind === "hass" && !token.trim())}>
          {busy && <Loader2 className="animate-spin" />} {pairs ? "Pair" : again ? "Save" : "Add"}
        </Button>
        <Button type="button" size="sm" variant="ghost" onClick={onClose}>Cancel</Button>
      </div>
    </form>
  );
}
