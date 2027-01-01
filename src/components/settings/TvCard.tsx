import { useCallback, useEffect, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { Tv } from "lucide-react";
import { AddressRow } from "@/components/settings/AddressRow";
import { ChoiceGrid, SettingRow, SwitchRow } from "@/components/settings/controls";
import { PairingCode, type PairingInfo } from "@/components/settings/PairedDevices";
import { SettingsCard } from "@/components/settings/SettingsCard";
import { QrCode } from "@/components/shared/QrCode";
import { Button } from "@/components/ui/button";
import { MoreOptions } from "@/components/ui/more-options";
import { useJukebox } from "@/hooks/useJukebox";
import { isMainWindow } from "@/lib/runtime";
import { TV_LAYOUTS, type TvLayout, tvSearch } from "@/lib/tv";
import { useAppStore } from "@/store/appStore";

interface Displays {
  displays: { id: string; width: number; height: number; main: boolean }[];
  /** The one that shows Glint now. */
  shownOn: string | null;
}

const REFRESH_MS = 2000;

/** The displays connected to this computer, kept up to date while Settings is open. */
function useDisplays() {
  const [found, setFound] = useState<Displays | null>(null);
  const refresh = useCallback(async () => {
    const next = await invoke<Displays>("get_displays").catch(() => null);
    setFound((old) => (JSON.stringify(old) === JSON.stringify(next) ? old : next));
  }, []);
  useEffect(() => {
    if (!isMainWindow()) return;
    void refresh();
    const id = window.setInterval(() => !document.hidden && void refresh(), REFRESH_MS);
    return () => window.clearInterval(id);
  }, [refresh]);
  return { found, refresh };
}

function TvPicture({ layout }: { layout: TvLayout }) {
  const text = (x: number, y: number, w: number, faint = false) => <rect x={x} y={y} width={w} height="3" rx="1.5" opacity={faint ? 0.35 : 0.8} />;
  const cover = (x: number, y: number, size: number) => <rect x={x} y={y} width={size} height={size} rx="3" className="text-primary" fill="currentColor" />;
  return (
    <svg aria-hidden viewBox="0 0 80 46" className="h-14 w-full rounded-md bg-muted/60" fill="currentColor">
      {layout === "cover" && <>{cover(7, 7, 32)}{text(45, 14, 28)}{text(45, 21, 18, true)}{text(45, 32, 28, true)}</>}
      {layout === "lyrics" && <>{cover(6, 9, 17)}{text(6, 30, 17)}{text(6, 36, 11, true)}{text(32, 8, 34, true)}{text(32, 21, 42)}{text(32, 34, 30, true)}</>}
      {layout === "visualizer" && (
        <>
          {[14, 22, 30, 24, 34, 18, 27, 32, 20, 25, 15].map((h, i) => <rect key={i} x={6 + i * 6.3} y={40 - h} width="4" height={h} rx="1" opacity=".3" />)}
          {cover(6, 30, 10)}{text(20, 32, 26)}
        </>
      )}
    </svg>
  );
}

/** Glint on a TV, a spare tablet, or another display of this computer. */
export function TvCard({ base, pairing }: { base: string | null; pairing: PairingInfo | null }) {
  const tv = useAppStore((s) => s.tv);
  const setTv = useAppStore((s) => s.setTv);
  const jukebox = useJukebox();
  const { found, refresh } = useDisplays();
  const [error, setError] = useState("");
  const address = base && `${base}/${tvSearch(tv)}`;

  const run = async (command: string, args?: Record<string, unknown>) => {
    setError("");
    await invoke(command, args).catch((e) => setError(String(e)));
    await refresh();
  };

  return (
    <SettingsCard icon={Tv} title="TV or wall display" desc="What's playing, big enough to see across a room. It moves a little and dims when the music stops, so nothing burns into the screen.">
      <SettingRow stacked id="setting-tv-layout" label="What to show">
        <ChoiceGrid label="What to show" options={TV_LAYOUTS} value={tv.layout} onChange={(layout) => setTv({ layout })} picture={(id) => <TvPicture layout={id} />} className="grid-cols-3" />
      </SettingRow>
      <SwitchRow id="setting-tv-light" label="For slow devices" desc="Draws less, for older tablets and small computers like a Raspberry Pi." checked={tv.light} onChange={(light) => setTv({ light })} />
      <SwitchRow
        id="setting-tv-jukebox-qr"
        label="Party Jukebox QR"
        desc={`Shows a code on your TVs that guests can scan to add songs from your library, without pairing. They can't do anything else. It works while Glint plays music from your library, and the code changes each time you turn this on.${pairing?.allowAll ? " Because you allow all devices without pairing, guests can still open the full player at its own address." : ""}`}
        checked={jukebox.on}
        onChange={jukebox.turn}
      />

      <SettingRow stacked id="setting-tv-display" label="Open on another display" desc={found ? "Fills a display connected to this computer. Press Esc there to close it." : "In the desktop app, this fills a TV or monitor connected to your computer."}>
        {found && (
          <div className="flex flex-wrap gap-2">
            {found.displays.map((d, i) => (
              <Button key={d.id} variant={found.shownOn === d.id ? "secondary" : "outline"} size="sm" aria-pressed={found.shownOn === d.id} onClick={() => void run(found.shownOn === d.id ? "close_tv" : "open_tv", { display: d.id })}>
                {found.shownOn === d.id ? "Close on" : "Open on"} {d.main ? "main display" : `display ${i + 1}`} · {d.width} × {d.height}
              </Button>
            ))}
          </div>
        )}
        {error && <p role="alert" className="text-xs text-destructive">{error}</p>}
      </SettingRow>

      {address && (
        <SettingRow stacked label="On a TV, tablet or Raspberry Pi">
          <div className="flex flex-col items-center gap-5 sm:flex-row sm:items-start">
            <QrCode value={pairing && !pairing.allowAll ? `${address}#pair=${pairing.link}` : address} label="Code that opens the TV view" className="h-40 w-40 shrink-0 rounded-xl" />
            <div className="w-full min-w-0 space-y-3">
              <ol className="list-decimal space-y-1.5 pl-5 text-sm">
                <li>Open the web browser on that device.</li>
                <li>Scan this code, or type the address. On most TVs, <code className="text-xs">{base}</code> is enough.</li>
                <li>Press OK on the remote, or tap the screen, for controls, layouts and Guess the song, a game for everyone with a phone.</li>
              </ol>
              <AddressRow label="the TV address" url={address} canOpen />
              <PairingCode info={pairing} />
            </div>
          </div>
        </SettingRow>
      )}

      <MoreOptions label="Screens that stay on, Raspberry Pi and older TVs">
        <SettingRow stacked label="If the screen turns off" desc="Browsers only let pages on secure addresses keep the screen on, and an address on your own network isn't one. Glint plays an invisible video there instead, which works in most browsers based on Chrome. If your device still goes to sleep, turn off its sleep timer or screen saver in its own settings.">{null}</SettingRow>
        <SettingRow stacked label="Raspberry Pi that starts with Glint" desc="With Raspberry Pi OS and its desktop:">
          <ol className="list-decimal space-y-2 pl-5 text-sm">
            <li>Open the address in Chromium once and pair it, then close Chromium.</li>
            <li>Turn off <strong>Screen Blanking</strong> in Raspberry Pi Configuration, under Display.</li>
            <li>
              Add this line to <code className="text-xs">~/.config/labwc/autostart</code>, then restart. It waits until Glint can be reached:
              <AddressRow label="the line for the Raspberry Pi" url={kioskLine(address ?? `http://<computer address>:4190/${tvSearch(tv)}`)} />
            </li>
          </ol>
        </SettingRow>
        <SettingRow stacked label="Older TVs" desc="The TV's browser has to be based on Chrome 111, Safari 16.4 or newer. Many TVs made before 2025 have an older one that can't be updated. A streaming stick, or a Raspberry Pi on the TV's HDMI port, works there.">{null}</SettingRow>
        <SettingRow stacked label="Visualizers on other devices" desc="They move with the song, but can't hear it. On a display connected to this computer they react to the sound while “React to the music” is on.">{null}</SettingRow>
      </MoreOptions>
    </SettingsCard>
  );
}

/** Any answer will do, since an unpaired device gets one too. */
const kioskLine = (address: string) =>
  `(until curl -s -o /dev/null "${address}"; do sleep 3; done; chromium "${address}" --kiosk --noerrdialogs --disable-infobars --no-first-run) &`;
