import { useEffect, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { Check, Copy, ExternalLink, Globe, Tablet } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { DeskThingPlayer } from "@/components/deskthing/DeskThingPlayer";
import { isTauriRuntime, openExternalUrl } from "@/lib/runtime";
import { usePlayerStore } from "@/store/playerStore";

export function DeskThingView({ embedded = false }: { embedded?: boolean }) {
  const serverPort = usePlayerStore((s) => s.serverPort);
  const [lanIp, setLanIp] = useState<string | null>(null);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  useEffect(() => {
    if (!isTauriRuntime()) return;
    invoke<string | null>("get_lan_ip")
      .then((ip) => setLanIp(ip))
      .catch(() => {});
  }, []);

  const hostForLan = lanIp || window.location.hostname || "127.0.0.1";
  const webPlayerUrl = `http://${hostForLan}:${serverPort}/`;
  const companionLanUrl = `http://${hostForLan}:${serverPort}/deskthing`;
  const stateApiUrl = `http://${hostForLan}:${serverPort}/api/state`;
  const controlApiUrl = `http://${hostForLan}:${serverPort}/api/control`;

  const copy = async (key: string, val: string) => {
    await navigator.clipboard.writeText(val);
    setCopiedKey(key);
    window.setTimeout(() => setCopiedKey(null), 2000);
  };

  return (
    <div className={embedded ? "space-y-6" : "mx-auto max-w-4xl space-y-6 p-4 sm:p-6"}>
      <div>
        <div className="flex items-center gap-2">
          {embedded ? (
            <h2 className="text-lg font-bold tracking-tight">DeskThing &amp; Network Display</h2>
          ) : (
            <h1 className="text-2xl sm:text-3xl font-bold tracking-tight">
              DeskThing &amp; Network Display
            </h1>
          )}
          <Badge variant="secondary">800 × 480 + Mobile LAN</Badge>
        </div>
        <p className="mt-1 text-sm text-muted-foreground">
          Open the standalone mobile/LAN web interface on any device on your Wi-Fi, or import{" "}
          <code>glint-deskthing.zip</code> into DeskThing Server v0.11+ for Spotify Car Thing.
        </p>
      </div>

      {/* Standalone LAN Web Mode (Mobile & Network Devices) */}
      <Card>
        <CardHeader className="pb-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <CardTitle className="flex items-center gap-2 text-base">
              <Globe className="h-4 w-4 text-primary" />
              Standalone Network Web Mode
            </CardTitle>
            <Badge variant={lanIp ? "default" : "secondary"} className="font-mono">
              {lanIp ? `LAN IP: ${lanIp}` : "Localhost"}
            </Badge>
          </div>
          <CardDescription>
            Open this URL on phones, tablets, or another PC on the same network. Mobile devices
            automatically launch in the touch-friendly DeskThing view.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-3">
          <div className="space-y-1">
            <p className="text-xs font-medium text-muted-foreground">
              Ambient Web Player (Auto Desktop Ambient ↔ Mobile View)
            </p>
            <div className="flex items-center gap-2 rounded-xl border bg-muted/40 px-3 py-1.5">
              <code className="flex-1 truncate text-xs font-mono">{webPlayerUrl}</code>
              <Button variant="ghost" size="icon-sm" onClick={() => copy("web-lan", webPlayerUrl)} title="Copy URL">
                {copiedKey === "web-lan" ? (
                  <Check className="h-3.5 w-3.5 text-primary" />
                ) : (
                  <Copy className="h-3.5 w-3.5" />
                )}
              </Button>
              <Button size="sm" variant="secondary" onClick={() => openExternalUrl(webPlayerUrl)}>
                <ExternalLink className="h-3.5 w-3.5" />
                Open Web Player
              </Button>
            </div>
          </div>

          <div className="space-y-1">
            <p className="text-xs font-medium text-muted-foreground">
              DeskThing-Optimized Widget (Lightweight 800×480 + All Themes)
            </p>
            <div className="flex items-center gap-2 rounded-xl border bg-muted/40 px-3 py-1.5">
              <code className="flex-1 truncate text-xs font-mono">{companionLanUrl}</code>
              <Button variant="ghost" size="icon-sm" onClick={() => copy("comp-lan", companionLanUrl)} title="Copy URL">
                {copiedKey === "comp-lan" ? (
                  <Check className="h-3.5 w-3.5 text-primary" />
                ) : (
                  <Copy className="h-3.5 w-3.5" />
                )}
              </Button>
              <Button size="sm" variant="outline" onClick={() => openExternalUrl(companionLanUrl)}>
                <ExternalLink className="h-3.5 w-3.5" />
                Open DeskThing
              </Button>
            </div>
          </div>
        </CardContent>
      </Card>

      {/* Interactive 800x480 Car Thing Hardware Preview */}
      <Card className="overflow-hidden">
        <CardHeader className="pb-3">
          <div className="flex items-center justify-between">
            <CardTitle className="flex items-center gap-2 text-base">
              <Tablet className="h-4 w-4 text-primary" />
              Live 800 × 480 DeskThing Preview
            </CardTitle>
            <Button variant="outline" size="sm" onClick={() => openExternalUrl(companionLanUrl)}>
              <ExternalLink className="h-3.5 w-3.5" />
              Open Standalone
            </Button>
          </div>
          <CardDescription>
            Scroll your mouse wheel over the screen below to test rotary dial skip, or use the
            palette icon to switch themes and layouts.
          </CardDescription>
        </CardHeader>
        <CardContent className="flex justify-center bg-zinc-950/70 p-4 sm:p-6">
          <div className="relative aspect-[800/480] w-full max-w-[800px] overflow-hidden rounded-[28px] border-4 border-zinc-800 bg-background shadow-2xl">
            <DeskThingPlayer />
          </div>
        </CardContent>
      </Card>

      {/* Local DeskThing / Car Thing Endpoints */}
      <Card>
        <CardHeader>
          <CardTitle className="text-base">Local Companion API Endpoints</CardTitle>
          <CardDescription>
            Used automatically as DeskThing’s fallback bridge when Spotify Soloist is offline (CORS
            enabled, zero rate limits).
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-3">
          {[
            { key: "state", label: "Live Media + Lyrics JSON (GET)", url: stateApiUrl },
            { key: "control", label: "Playback Control Endpoint (POST)", url: controlApiUrl },
          ].map((ep) => (
            <div key={ep.key} className="space-y-1">
              <p className="text-xs font-medium text-muted-foreground">{ep.label}</p>
              <div className="flex items-center gap-2 rounded-xl border bg-muted/40 px-3 py-1.5">
                <code className="flex-1 truncate text-xs font-mono">{ep.url}</code>
                <Button title="Copy address" variant="ghost" size="icon-sm" onClick={() => copy(ep.key, ep.url)}>
                  {copiedKey === ep.key ? (
                    <Check className="h-3.5 w-3.5 text-primary" />
                  ) : (
                    <Copy className="h-3.5 w-3.5" />
                  )}
                </Button>
              </div>
            </div>
          ))}
        </CardContent>
      </Card>
    </div>
  );
}
