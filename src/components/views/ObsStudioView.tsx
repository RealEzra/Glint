import { useState } from "react";
import { Check, Copy, ExternalLink, Tv } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Separator } from "@/components/ui/separator";
import { Switch } from "@/components/ui/switch";
import { ObsWidgetRenderer } from "@/components/obs/ObsWidgetRenderer";
import { openExternalUrl } from "@/lib/runtime";
import { cn } from "@/lib/utils";
import { type ObsAlign, type ObsLayout, useAppStore } from "@/store/appStore";
import { usePlayerStore } from "@/store/playerStore";

const LAYOUTS: { id: ObsLayout; label: string; size: string }[] = [
  { id: "glass-pill", label: "Glass Pill", size: "540 × 130" },
  { id: "material-card", label: "Material Card", size: "540 × 130" },
  { id: "vinyl", label: "Spinning Vinyl", size: "540 × 130" },
  { id: "compact", label: "Compact Badge", size: "380 × 90" },
  { id: "lyrics-bar", label: "Karaoke Lyrics", size: "700 × 160" },
];

export function ObsStudioView() {
  const obsLayout = useAppStore((s) => s.obsLayout);
  const obsAutoHide = useAppStore((s) => s.obsAutoHide);
  const obsShowLyrics = useAppStore((s) => s.obsShowLyrics);
  const obsShowEq = useAppStore((s) => s.obsShowEq);
  const obsShowProgress = useAppStore((s) => s.obsShowProgress);
  const obsAlign = useAppStore((s) => s.obsAlign);
  const activeAccentHex = useAppStore((s) => s.activeAccentHex);
  const setObsConfig = useAppStore((s) => s.setObsConfig);

  const serverPort = usePlayerStore((s) => s.serverPort);
  const [copied, setCopied] = useState(false);

  const params = new URLSearchParams({
    layout: obsLayout,
    autohide: obsAutoHide ? "1" : "0",
    lyrics: obsShowLyrics ? "1" : "0",
    eq: obsShowEq ? "1" : "0",
    progress: obsShowProgress ? "1" : "0",
    align: obsAlign,
    accent: activeAccentHex,
  });

  const obsUrl = `http://127.0.0.1:${serverPort}/obs?${params.toString()}`;
  const currentLayoutMeta = LAYOUTS.find((l) => l.id === obsLayout) ?? LAYOUTS[0];

  const handleCopy = async () => {
    await navigator.clipboard.writeText(obsUrl);
    setCopied(true);
    window.setTimeout(() => setCopied(false), 2000);
  };

  return (
    <div className="mx-auto max-w-4xl space-y-6 p-4 sm:p-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <div className="flex items-center gap-2">
            <h1 className="text-2xl sm:text-3xl font-bold tracking-tight">OBS Widget Studio</h1>
            <Badge variant="secondary">Transparent Browser Source</Badge>
          </div>
          <p className="mt-1 text-sm text-muted-foreground">
            Customize your stream overlay live and paste the URL straight into an OBS Browser
            Source.
          </p>
        </div>
      </div>

      {/* Live Transparent Checkerboard Preview */}
      <Card className="overflow-hidden">
        <CardHeader className="pb-3">
          <div className="flex items-center justify-between">
            <CardTitle className="flex items-center gap-2 text-base">
              <Tv className="h-4 w-4 text-primary" />
              Live OBS Preview
            </CardTitle>
            <span className="text-xs text-muted-foreground">
              Recommended OBS Size: <strong>{currentLayoutMeta.size}</strong>
            </span>
          </div>
        </CardHeader>
        <CardContent className="p-0">
          <div className="obs-checkerboard flex min-h-[190px] w-full items-center border-t bg-zinc-950/90 px-4 py-6">
            <ObsWidgetRenderer
              layout={obsLayout}
              autoHide={obsAutoHide}
              showLyrics={obsShowLyrics}
              showEq={obsShowEq}
              showProgress={obsShowProgress}
              align={obsAlign}
              forceVisible
            />
          </div>
        </CardContent>
      </Card>

      {/* OBS Browser Source URL */}
      <Card>
        <CardHeader className="pb-3">
          <CardTitle className="text-base">OBS Browser Source URL</CardTitle>
          <CardDescription>
            Served automatically by Glint’s built-in local server on port {serverPort}.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-3">
          <div className="flex items-center gap-2 rounded-xl border bg-muted/40 px-3 py-2">
            <code className="flex-1 truncate text-xs font-mono text-foreground">{obsUrl}</code>
            <Button size="sm" onClick={handleCopy}>
              {copied ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
              {copied ? "Copied" : "Copy URL"}
            </Button>
            <Button variant="outline" size="icon-sm" onClick={() => openExternalUrl(obsUrl)} title="Open in browser">
              <ExternalLink className="h-3.5 w-3.5" />
            </Button>
          </div>
          <p className="text-xs text-muted-foreground">
            In OBS Studio: <strong>Sources → + → Browser</strong> → paste the URL above, set width &amp;
            height to <strong>{currentLayoutMeta.size}</strong>, and leave Custom CSS blank (the
            background is already 100% transparent).
          </p>
        </CardContent>
      </Card>

      {/* Customization Controls */}
      <Card>
        <CardHeader>
          <CardTitle className="text-base">Overlay Customization</CardTitle>
          <CardDescription>Changes update the URL and preview automatically.</CardDescription>
        </CardHeader>
        <CardContent className="space-y-5">
          {/* Layout selector */}
          <div className="space-y-2">
            <p className="text-xs font-medium text-muted-foreground">Widget Style</p>
            <div className="grid grid-cols-2 sm:grid-cols-5 gap-2">
              {LAYOUTS.map((l) => (
                <button
                  key={l.id}
                  type="button"
                  onClick={() => setObsConfig({ obsLayout: l.id })}
                  className={cn(
                    "rounded-xl border px-3 py-2.5 text-center text-xs font-medium transition-all cursor-pointer",
                    obsLayout === l.id
                      ? "border-primary bg-primary/15 text-foreground ring-1 ring-primary/40"
                      : "border-border/70 text-muted-foreground hover:bg-accent"
                  )}
                >
                  {l.label}
                </button>
              ))}
            </div>
          </div>

          <Separator />

          {/* Alignment */}
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div>
              <p className="text-sm font-medium">Horizontal Alignment</p>
              <p className="text-xs text-muted-foreground">Anchor the widget inside your OBS source box.</p>
            </div>
            <div className="inline-flex rounded-lg bg-muted p-1">
              {(["left", "center", "right"] as ObsAlign[]).map((a) => (
                <button
                  key={a}
                  type="button"
                  onClick={() => setObsConfig({ obsAlign: a })}
                  className={cn(
                    "rounded-md px-3 py-1 text-xs font-medium capitalize transition-all cursor-pointer",
                    obsAlign === a ? "bg-background text-foreground shadow-xs" : "text-muted-foreground"
                  )}
                >
                  {a}
                </button>
              ))}
            </div>
          </div>

          <Separator />

          {/* Toggles */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div className="flex items-center justify-between gap-3">
              <div>
                <p className="text-sm font-medium">Auto-Hide When Paused</p>
                <p className="text-xs text-muted-foreground">Smoothly fades out when music stops.</p>
              </div>
              <Switch checked={obsAutoHide} onCheckedChange={(v) => setObsConfig({ obsAutoHide: v })} />
            </div>

            <div className="flex items-center justify-between gap-3">
              <div>
                <p className="text-sm font-medium">Show Live Lyric Line</p>
                <p className="text-xs text-muted-foreground">Displays current LRCLIB synced lyric.</p>
              </div>
              <Switch checked={obsShowLyrics} onCheckedChange={(v) => setObsConfig({ obsShowLyrics: v })} />
            </div>

            <div className="flex items-center justify-between gap-3">
              <div>
                <p className="text-sm font-medium">Animated EQ Bars</p>
                <p className="text-xs text-muted-foreground">Playing equalizer indicator next to title.</p>
              </div>
              <Switch checked={obsShowEq} onCheckedChange={(v) => setObsConfig({ obsShowEq: v })} />
            </div>

            <div className="flex items-center justify-between gap-3">
              <div>
                <p className="text-sm font-medium">Progress Bar</p>
                <p className="text-xs text-muted-foreground">Live song timeline bar at the bottom.</p>
              </div>
              <Switch checked={obsShowProgress} onCheckedChange={(v) => setObsConfig({ obsShowProgress: v })} />
            </div>
          </div>
        </CardContent>
      </Card>
    </div>
  );
}
