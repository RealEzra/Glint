import { useState } from "react";
import { Check, Copy, ExternalLink, Tablet } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { DeskThingPlayer } from "@/components/deskthing/DeskThingPlayer";
import { isTauriRuntime, openExternalUrl } from "@/lib/runtime";
import { usePlayerStore } from "@/store/playerStore";

export function DeskThingView() {
  const serverPort = usePlayerStore((s) => s.serverPort);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  const deskThingUrl = isTauriRuntime()
    ? `http://127.0.0.1:${serverPort}/deskthing`
    : `${window.location.origin}/?mode=deskthing`;
  const stateApiUrl = `http://127.0.0.1:${serverPort}/api/state`;
  const controlApiUrl = `http://127.0.0.1:${serverPort}/api/control`;

  const copy = async (key: string, val: string) => {
    await navigator.clipboard.writeText(val);
    setCopiedKey(key);
    window.setTimeout(() => setCopiedKey(null), 2000);
  };

  return (
    <div className="mx-auto max-w-4xl space-y-6 p-4 sm:p-6">
      <div>
        <div className="flex items-center gap-2">
          <h1 className="text-2xl sm:text-3xl font-bold tracking-tight">
            DeskThing / Car Thing Display
          </h1>
          <Badge variant="secondary">800 × 480 Touch + Dial</Badge>
        </div>
        <p className="mt-1 text-sm text-muted-foreground">
          Geared for Spotify Car Thing running DeskThing (or any mini desk screen) with touch
          controls, rotary-wheel track switching, and a local JSON/Control API.
        </p>
      </div>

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
            Scroll your mouse wheel over the screen below to test rotary dial skip, or click the
            touch buttons.
          </CardDescription>
        </CardHeader>
        <CardContent className="flex justify-center bg-zinc-950/70 p-4 sm:p-6">
          {/* Car Thing Bezel */}
          <div className="relative aspect-[800/480] w-full max-w-[800px] overflow-hidden rounded-[28px] border-4 border-zinc-800 bg-background shadow-2xl">
            <DeskThingPlayer />
          </div>
        </CardContent>
      </Card>

      {/* Local DeskThing / Car Thing Endpoints */}
      <Card>
        <CardHeader>
          <CardTitle className="text-base">DeskThing &amp; Local API Endpoints</CardTitle>
          <CardDescription>
            Point DeskThing’s WebApp view or custom Car Thing scripts at these local endpoints (CORS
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
