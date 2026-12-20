import { useState } from "react";
import { Check, Copy, ExternalLink, Radio, RefreshCw, Tablet, Terminal } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Separator } from "@/components/ui/separator";
import { Switch } from "@/components/ui/switch";
import { DeskThingPlayer } from "@/components/deskthing/DeskThingPlayer";
import { isTauriRuntime, openExternalUrl } from "@/lib/runtime";
import { useAppStore } from "@/store/appStore";
import { usePlayerStore } from "@/store/playerStore";

export function DeskThingView() {
  const serverPort = usePlayerStore((s) => s.serverPort);
  const soloistStatus = usePlayerStore((s) => s.soloistStatus);
  const soloistError = usePlayerStore((s) => s.soloistError);
  const connectSoloist = usePlayerStore((s) => s.connectSoloist);

  const soloistEnabled = useAppStore((s) => s.soloistEnabled);
  const setSoloistEnabled = useAppStore((s) => s.setSoloistEnabled);
  const soloistWsUrl = useAppStore((s) => s.soloistWsUrl);
  const setSoloistWsUrl = useAppStore((s) => s.setSoloistWsUrl);

  const [wsDraft, setWsDraft] = useState(soloistWsUrl);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  const deskThingUrl = isTauriRuntime()
    ? `http://127.0.0.1:${serverPort}/deskthing`
    : `${window.location.origin}/?mode=deskthing`;
  const stateApiUrl = `http://127.0.0.1:${serverPort}/api/state`;
  const controlApiUrl = `http://127.0.0.1:${serverPort}/api/control`;
  const soloistLaunchCmd = `.\\soloist.exe --device-name "Glint" --api-key "YOUR_SOLOIST_API_KEY" --ws 127.0.0.1:9090`;

  const copy = async (key: string, val: string) => {
    await navigator.clipboard.writeText(val);
    setCopiedKey(key);
    window.setTimeout(() => setCopiedKey(null), 2000);
  };

  const applySoloistUrl = () => {
    const cleaned = wsDraft.trim() || "ws://127.0.0.1:9090";
    setWsDraft(cleaned);
    setSoloistWsUrl(cleaned);
    if (soloistEnabled) connectSoloist(cleaned);
  };

  return (
    <div className="mx-auto max-w-4xl space-y-6 p-4 sm:p-6">
      <div>
        <div className="flex items-center gap-2">
          <h1 className="text-2xl sm:text-3xl font-bold tracking-tight">
            DeskThing &amp; Soloist Bridge
          </h1>
          <Badge variant="secondary">800 × 480 Touch + Dial</Badge>
        </div>
        <p className="mt-1 text-sm text-muted-foreground">
          Built for Spotify Car Thing running DeskThing v0.11+ with live Spotify Soloist sync,
          automatic Glint Companion fallback, and mappable hardware buttons.
        </p>
      </div>

      {/* Live Spotify Soloist + DeskThing Bridge Status */}
      <Card>
        <CardHeader className="pb-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <CardTitle className="flex items-center gap-2 text-base">
              <Radio className="h-4 w-4 text-primary" />
              Spotify Soloist &amp; Companion Bridge
            </CardTitle>
            <div className="flex items-center gap-2">
              <Badge
                variant={soloistStatus === "connected" ? "default" : "secondary"}
                className="capitalize"
              >
                Soloist: {soloistStatus}
              </Badge>
              <Badge variant="outline">Companion :{serverPort}</Badge>
            </div>
          </div>
          <CardDescription>
            DeskThing connects directly to Spotify Soloist for instant queue, volume, shuffle, and
            repeat—and automatically falls back to Glint Desktop ({`127.0.0.1:${serverPort}`}) if
            Soloist is offline.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <p className="text-sm font-medium">Enable Spotify Soloist WebSocket</p>
              <p className="text-xs text-muted-foreground">
                Zero Spotify Web API rate limits using official local Soloist playback events.
              </p>
            </div>
            <Switch checked={soloistEnabled} onCheckedChange={setSoloistEnabled} />
          </div>

          <div className="flex items-center gap-2">
            <Input
              value={wsDraft}
              onChange={(e) => setWsDraft(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter") applySoloistUrl();
              }}
              placeholder="ws://127.0.0.1:9090"
              className="font-mono text-xs"
            />
            <Button size="sm" variant="secondary" onClick={applySoloistUrl}>
              <RefreshCw className="h-3.5 w-3.5" />
              Connect
            </Button>
          </div>

          {soloistError && <p className="text-xs text-amber-500">{soloistError}</p>}

          <Separator />

          <div className="space-y-1.5">
            <p className="flex items-center gap-1.5 text-xs font-medium text-muted-foreground">
              <Terminal className="h-3.5 w-3.5" />
              Launch Soloist Locally (Windows)
            </p>
            <div className="flex items-center gap-2 rounded-xl border bg-muted/40 px-3 py-1.5">
              <code className="flex-1 truncate text-xs font-mono">{soloistLaunchCmd}</code>
              <Button
                variant="ghost"
                size="icon-sm"
                onClick={() => copy("soloist", soloistLaunchCmd)}
                title="Copy Soloist command"
              >
                {copiedKey === "soloist" ? (
                  <Check className="h-3.5 w-3.5 text-primary" />
                ) : (
                  <Copy className="h-3.5 w-3.5" />
                )}
              </Button>
            </div>
            <p className="text-[11px] text-muted-foreground">
              Select <strong>Glint</strong> once in Spotify’s Device Picker to pair. In DeskThing
              Server v0.11+, import <code>glint-deskthing.zip</code> and select{" "}
              <strong>Glint Karaoke</strong> as your Audio Source.
            </p>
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
            <Button variant="outline" size="sm" onClick={() => openExternalUrl(deskThingUrl)}>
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
            Used automatically as DeskThing’s fallback bridge when Soloist is offline (CORS
            enabled, zero rate limits).
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-3">
          {[
            { key: "ui", label: "DeskThing 800×480 Web View", url: deskThingUrl },
            { key: "state", label: "Live Media + Lyrics JSON (GET)", url: stateApiUrl },
            { key: "control", label: "Playback Control Endpoint (POST)", url: controlApiUrl },
          ].map((ep) => (
            <div key={ep.key} className="space-y-1">
              <p className="text-xs font-medium text-muted-foreground">{ep.label}</p>
              <div className="flex items-center gap-2 rounded-xl border bg-muted/40 px-3 py-1.5">
                <code className="flex-1 truncate text-xs font-mono">{ep.url}</code>
                <Button variant="ghost" size="icon-sm" onClick={() => copy(ep.key, ep.url)}>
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
