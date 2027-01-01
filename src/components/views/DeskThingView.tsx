import { Car, ChevronDown, ExternalLink, MonitorSmartphone } from "lucide-react";
import { DemoNote } from "@/components/demo/DemoNote";
import { DeskThingPlayer } from "@/components/deskthing/DeskThingPlayer";
import { AddressRow } from "@/components/settings/AddressRow";
import { ChoiceGrid, SettingRow, SwitchRow } from "@/components/settings/controls";
import { DEVICE_LAYOUT_OPTIONS } from "@/components/settings/options";
import { PairedDevices, PairingCode, ServerStatusRow, usePairing, useServerInfo } from "@/components/settings/PairedDevices";
import { LayoutPreview } from "@/components/settings/previews";
import { SectionReset, SettingsCard } from "@/components/settings/SettingsCard";
import { TvCard } from "@/components/settings/TvCard";
import { QrCode } from "@/components/shared/QrCode";
import { Button } from "@/components/ui/button";
import { DropdownMenu, DropdownMenuContent, DropdownMenuRadioGroup, DropdownMenuRadioItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { MoreOptions } from "@/components/ui/more-options";
import { useLanAddress } from "@/lib/lanAddress";
import { isTauriRuntime, openExternalUrl } from "@/lib/runtime";
import { useAppStore } from "@/store/appStore";
import { usePlayerStore } from "@/store/playerStore";

export function DeskThingView() {
  const serverPort = usePlayerStore((s) => s.serverPort);
  const layout = useAppStore((s) => s.deskThingLayout);
  const setLayout = useAppStore((s) => s.setDeskThingLayout);
  const showControls = useAppStore((s) => s.showDeskThingControls);
  const setShowControls = useAppStore((s) => s.setShowDeskThingControls);
  const inApp = isTauriRuntime();
  const { all: addresses, address, lanIp, choose } = useLanAddress(inApp);
  const pairing = usePairing(inApp);
  const server = useServerInfo(inApp);
  // The address would open the app that has the port
  const reachable = !server.info || server.info.state === "running" || server.info.state === "starting";

  const base = `http://${lanIp ?? "127.0.0.1"}:${serverPort}`;

  return (
    <>
      <DemoNote>The addresses here only work in the desktop app, which shows Glint on your other devices.</DemoNote>
      <SettingsCard icon={MonitorSmartphone} title="Phone or tablet" desc="Show Glint on any device on the same Wi-Fi. There's nothing to install, and you pair each device once.">
        <ServerStatusRow server={server} port={serverPort} />
        {!reachable ? null : lanIp ? (
          <div className="flex flex-col items-center gap-5 sm:flex-row sm:items-start">
            <QrCode value={pairing.info && !pairing.info.allowAll ? `${base}/#pair=${pairing.info.link}` : `${base}/`} label="Code that opens Glint on your phone" className="h-40 w-40 shrink-0 rounded-xl" />
            <div className="w-full min-w-0 space-y-3">
              <p className="text-sm">Scan this with the device's camera, or type the address into its browser.</p>
              <AddressRow label="the address" url={`${base}/`} canOpen />
              <PairingCode info={pairing.info} />
              <p className="text-xs text-muted-foreground">
                If it doesn't load, check that both devices are on the same Wi-Fi and that your firewall allows Glint.
                {addresses.length > 1 && " If you use a VPN or more than one network, try another address."}
              </p>
              {addresses.length > 1 && (
                <DropdownMenu>
                  <DropdownMenuTrigger asChild>
                    <Button variant="outline" size="sm">Address: {address?.name} <ChevronDown /></Button>
                  </DropdownMenuTrigger>
                  <DropdownMenuContent align="start">
                    <DropdownMenuRadioGroup value={address?.name} onValueChange={choose}>
                      {addresses.map((a) => (
                        <DropdownMenuRadioItem key={a.name + a.ip} value={a.name}>{a.name} · {a.ip}</DropdownMenuRadioItem>
                      ))}
                    </DropdownMenuRadioGroup>
                  </DropdownMenuContent>
                </DropdownMenu>
              )}
            </div>
          </div>
        ) : (
          <p className="rounded-xl border border-border/60 bg-muted/30 p-4 text-sm text-muted-foreground">
            {inApp ? "Connect this computer to your network, and a code to scan appears here." : "In the desktop app, a code to scan with your phone appears here."}
          </p>
        )}
      </SettingsCard>

      <TvCard base={reachable && lanIp ? base : null} pairing={pairing.info} />

      {inApp && <PairedDevices pairing={pairing} />}

      <SettingsCard icon={Car} title="Car Thing" desc="Needs DeskThing 0.11 or newer on this computer. You don't have to pair it.">
        <ol className="list-decimal space-y-1.5 pl-5 text-sm">
          <li>Download <code className="text-xs">glint-deskthing.zip</code> from Glint's releases.</li>
          <li>In DeskThing, add it as an app.</li>
          <li>Open Glint on the Car Thing.</li>
        </ol>
        <Button variant="outline" size="sm" onClick={() => openExternalUrl("https://github.com/RealEzra/Glint/releases/latest")}><ExternalLink /> Open releases</Button>
        <MoreOptions label="Preview at the Car Thing's size">
          <p className="text-xs text-muted-foreground">Every screen keeps its own theme and layout, so change those on the screen itself: open the arrow at the top, then Theme and layout.</p>
          <div className="relative mx-auto aspect-[800/480] w-full max-w-[800px] overflow-hidden rounded-[28px] border-4 border-zinc-800 bg-background shadow-2xl">
            <DeskThingPlayer carThing wheelSkips={false} />
          </div>
          <SettingRow stacked id="setting-deskthing-layout" label="Preview layout">
            <ChoiceGrid label="Preview layout" options={DEVICE_LAYOUT_OPTIONS} value={layout} onChange={setLayout} picture={(id) => <LayoutPreview layout={id} />} className="grid-cols-2 sm:grid-cols-5" />
          </SettingRow>
          <SwitchRow
            id="setting-deskthing-playback-buttons"
            label="Playback buttons in the preview"
            desc="Off by default, because the Car Thing has its own buttons."
            checked={showControls}
            onChange={setShowControls}
          />
        </MoreOptions>
      </SettingsCard>

      <MoreOptions label="Advanced">
        <SettingRow stacked label="Landscape view" desc="A light 800 × 480 page for small screens.">
          <AddressRow label="the landscape view address" url={`${base}/deskthing`} canOpen />
        </SettingRow>
        <SettingRow stacked label="Current song and lyrics (GET)" desc="JSON for your own tools on this computer. The DeskThing app uses it when Soloist isn't running.">
          <AddressRow label="the current song address" url={`${base}/api/state`} />
        </SettingRow>
        <SettingRow stacked label="Playback control (POST)">
          <AddressRow label="the playback control address" url={`${base}/api/control`} />
        </SettingRow>
      </MoreOptions>
      <SectionReset section="deskthing" name="Phones and TVs" />
    </>
  );
}
