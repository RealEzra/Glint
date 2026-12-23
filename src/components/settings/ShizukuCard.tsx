import { useCallback, useEffect, useState } from "react";
import { RefreshCw, ShieldCheck } from "lucide-react";
import { SwitchRow } from "@/components/settings/controls";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Separator } from "@/components/ui/separator";
import {
  getAndroidAudioHud,
  getAndroidBridge,
  getShizukuStatus,
  parseShizukuExec,
  type AndroidAudioHud,
  type ShizukuStatus,
} from "@/lib/runtime";
import { useAppStore } from "@/store/appStore";

export function ShizukuCard() {
  const shizukuDockMode = useAppStore((s) => s.shizukuDockMode);
  const setShizukuDockMode = useAppStore((s) => s.setShizukuDockMode);
  const shizukuDockDnd = useAppStore((s) => s.shizukuDockDnd);
  const setShizukuDockDnd = useAppStore((s) => s.setShizukuDockDnd);
  const [shizukuStatus, setShizukuStatus] = useState<ShizukuStatus | null>(null);
  const [audioHud, setAudioHud] = useState<AndroidAudioHud | null>(null);
  const [shizukuMsg, setShizukuMsg] = useState<string | null>(null);

  const refreshShizuku = useCallback(() => {
    setShizukuStatus(getShizukuStatus());
    setAudioHud(getAndroidAudioHud());
  }, []);

  useEffect(() => {
    refreshShizuku();
    const id = window.setInterval(refreshShizuku, 4000);
    return () => window.clearInterval(id);
  }, [refreshShizuku]);

  return (
    <Card>
      <CardHeader>
        <div className="flex items-center justify-between gap-2">
          <div>
            <CardTitle className="flex items-center gap-2 text-base">
              <ShieldCheck className="h-4 w-4 text-primary" />
              Shizuku
            </CardTitle>
            <CardDescription>
              Unlock 1-tap media permission grant, live Bluetooth/DAC codec HUD, battery whitelist, and Dock Mode Do Not Disturb without root.
            </CardDescription>
          </div>
          <Badge
            variant={shizukuStatus?.granted ? "default" : "secondary"}
            className="shrink-0 text-xs uppercase"
          >
            {shizukuStatus?.granted
              ? shizukuStatus.mode === "root"
                ? "Root · UID 0"
                : "ADB · UID 2000"
              : shizukuStatus?.binderReady
              ? "Authorize"
              : shizukuStatus?.installed
              ? "Not Running"
              : "Not Installed"}
          </Badge>
        </div>
      </CardHeader>
      <CardContent className="space-y-4">
        <div className="flex flex-wrap items-center gap-2">
          {!shizukuStatus?.granted ? (
            <Button
              size="sm"
              disabled={!shizukuStatus?.binderReady}
              onClick={() => {
                const ok = getAndroidBridge()?.requestShizukuPermission?.();
                setShizukuMsg(
                  ok
                    ? "Requested Shizuku authorization — approve the system prompt."
                    : "Start Shizuku first via Wireless Debugging or ADB."
                );
                window.setTimeout(refreshShizuku, 1200);
              }}
            >
              <ShieldCheck className="h-3.5 w-3.5" />
              Authorize Shizuku
            </Button>
          ) : (
            <>
              <Button
                size="sm"
                variant="outline"
                onClick={() => {
                  const res = parseShizukuExec(
                    getAndroidBridge()?.shizukuGrantNotificationAccess?.()
                  );
                  setShizukuMsg(
                    res.ok
                      ? "Media Listener access granted via Shizuku."
                      : `Failed: ${res.stderr || "unknown error"}`
                  );
                  refreshShizuku();
                }}
              >
                1-Tap Media Access
              </Button>
              <Button
                size="sm"
                variant="outline"
                onClick={() => {
                  const res = parseShizukuExec(
                    getAndroidBridge()?.shizukuWhitelistBattery?.()
                  );
                  setShizukuMsg(
                    res.ok
                      ? "Glint whitelisted from Android battery optimization."
                      : `Failed: ${res.stderr || "unknown error"}`
                  );
                }}
              >
                Whitelist Battery
              </Button>
              <Button
                size="sm"
                variant="outline"
                onClick={() => {
                  const res = parseShizukuExec(
                    getAndroidBridge()?.shizukuGrantOverlayPermission?.()
                  );
                  setShizukuMsg(
                    res.ok
                      ? "Overlay permission granted via Shizuku."
                      : `Failed: ${res.stderr || "unknown error"}`
                  );
                  refreshShizuku();
                }}
              >
                Grant Overlay
              </Button>
            </>
          )}
          <Button size="sm" variant="ghost" onClick={refreshShizuku}>
            <RefreshCw className="h-3.5 w-3.5" />
            Refresh
          </Button>
        </div>

        {shizukuMsg && (
          <p className="rounded-lg border border-border/60 bg-muted/40 px-3 py-2 text-xs text-foreground/85">
            {shizukuMsg}
          </p>
        )}

        {audioHud && (
          <div className="flex items-center justify-between gap-3 rounded-xl border border-border/60 bg-muted/25 px-3 py-2.5 text-xs">
            <div>
              <p className="font-medium text-foreground">Live Audio Signal HUD</p>
              <p className="text-xs text-muted-foreground">
                Output: {audioHud.outputDevice}
                {audioHud.privileged ? " · Shizuku Hardware Readout" : " · Basic Output"}
              </p>
            </div>
            <Badge variant="outline" className="font-mono text-xs">
              {audioHud.badge}
            </Badge>
          </div>
        )}

        <Separator />

        <SwitchRow
          id="setting-immersive-dock-mode"
          label="Dock mode"
          desc="Hides Android's bars and keeps the screen on while the Ambient player is open. Works without Shizuku."
          checked={shizukuDockMode}
          onChange={setShizukuDockMode}
        />
        <SwitchRow
          id="setting-auto-do-not-disturb-in-dock-mode"
          label="Do Not Disturb while docked"
          desc="Uses Shizuku to silence notifications, and turns Do Not Disturb off again when you leave."
          checked={shizukuDockDnd}
          disabled={!shizukuStatus?.granted}
          onChange={setShizukuDockDnd}
        />
      </CardContent>
    </Card>
  );
}
