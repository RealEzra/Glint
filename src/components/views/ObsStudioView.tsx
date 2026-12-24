import { useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { Check, Copy, ExternalLink, RotateCcw, Tv } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Separator } from "@/components/ui/separator";
import { Slider } from "@/components/ui/slider";
import { Switch } from "@/components/ui/switch";
import { ObsWidgetRenderer } from "@/components/obs/ObsWidgetRenderer";
import { SettingRow } from "@/components/settings/controls";
import { isTauriRuntime, openExternalUrl } from "@/lib/runtime";
import { cn } from "@/lib/utils";
import {
  type ObsAlign,
  type ObsAnimation,
  type ObsFont,
  type ObsLayout,
  type ObsTheme,
  useAppStore,
} from "@/store/appStore";
import { usePlayerStore } from "@/store/playerStore";

const LAYOUTS: { id: ObsLayout; label: string; size: string }[] = [
  { id: "glass-pill", label: "Glass pill", size: "580 × 150" },
  { id: "material-card", label: "Material card", size: "580 × 150" },
  { id: "vinyl", label: "Spinning vinyl", size: "580 × 155" },
  { id: "compact", label: "Compact badge", size: "420 × 100" },
  { id: "lyrics-bar", label: "Karaoke lyrics", size: "740 × 180" },
  { id: "ticker", label: "Stream ticker", size: "680 × 84" },
  { id: "poster", label: "Album poster", size: "320 × 410" },
  { id: "minimal", label: "Minimal text", size: "580 × 140" },
];

const OBS_THEMES: { id: ObsTheme; label: string }[] = [
  { id: "glass", label: "Glass" },
  { id: "material", label: "Material" },
  { id: "liquid", label: "Liquid" },
  { id: "hardware", label: "Hardware" },
  { id: "brutalist", label: "Brutalist" },
  { id: "hifi", label: "Hi-Fi" },
  { id: "swiss", label: "Swiss" },
  { id: "light", label: "Light" },
];

const OBS_FONTS: { id: ObsFont; label: string }[] = [
  { id: "system", label: "Sans" },
  { id: "mono", label: "Mono" },
  { id: "serif", label: "Serif" },
  { id: "display", label: "Display" },
];

const OBS_ANIMS: { id: ObsAnimation; label: string }[] = [
  { id: "slide-up", label: "Slide up" },
  { id: "slide-left", label: "Slide in" },
  { id: "fade", label: "Fade" },
  { id: "pop", label: "Pop" },
];

type PreviewBg = "checker" | "dark" | "light" | "chroma";

export function ObsStudioView({ embedded = false }: { embedded?: boolean }) {
  const obsLayout = useAppStore((s) => s.obsLayout);
  const obsTheme = useAppStore((s) => s.obsTheme);
  const obsFont = useAppStore((s) => s.obsFont);
  const obsAnimation = useAppStore((s) => s.obsAnimation);
  const obsAutoHide = useAppStore((s) => s.obsAutoHide);
  const obsShowLyrics = useAppStore((s) => s.obsShowLyrics);
  const obsShowEq = useAppStore((s) => s.obsShowEq);
  const obsShowProgress = useAppStore((s) => s.obsShowProgress);
  const obsShowAlbum = useAppStore((s) => s.obsShowAlbum);
  const obsShowTimestamps = useAppStore((s) => s.obsShowTimestamps);
  const obsShowCover = useAppStore((s) => s.obsShowCover);
  const obsFlip = useAppStore((s) => s.obsFlip);
  const obsGlow = useAppStore((s) => s.obsGlow);
  const obsScale = useAppStore((s) => s.obsScale);
  const obsOpacity = useAppStore((s) => s.obsOpacity);
  const obsRadius = useAppStore((s) => s.obsRadius);
  const obsAccentOverride = useAppStore((s) => s.obsAccentOverride);
  const obsAlign = useAppStore((s) => s.obsAlign);
  const activeAccentHex = useAppStore((s) => s.activeAccentHex);
  const setObsConfig = useAppStore((s) => s.setObsConfig);
  const resetObsConfig = useAppStore((s) => s.resetObsConfig);

  const serverPort = usePlayerStore((s) => s.serverPort);
  const [copied, setCopied] = useState(false);
  const [remoteLink, setRemoteLink] = useState<"" | "copied" | "failed" | "offline">("");
  const [previewBg, setPreviewBg] = useState<PreviewBg>("checker");

  const params = new URLSearchParams({
    layout: obsLayout,
    theme: obsTheme,
    font: obsFont,
    anim: obsAnimation,
    autohide: obsAutoHide ? "1" : "0",
    lyrics: obsShowLyrics ? "1" : "0",
    eq: obsShowEq ? "1" : "0",
    progress: obsShowProgress ? "1" : "0",
    album: obsShowAlbum ? "1" : "0",
    time: obsShowTimestamps ? "1" : "0",
    cover: obsShowCover ? "1" : "0",
    flip: obsFlip ? "1" : "0",
    glow: obsGlow ? "1" : "0",
    scale: obsScale.toFixed(2),
    opacity: obsOpacity.toFixed(2),
    radius: String(obsRadius),
    align: obsAlign,
  });
  if (obsAccentOverride && /^#[0-9a-fA-F]{6}$/.test(obsAccentOverride)) {
    params.set("accent", obsAccentOverride);
  }

  const obsUrl = `http://127.0.0.1:${serverPort}/obs?${params.toString()}`;
  const currentLayoutMeta = LAYOUTS.find((l) => l.id === obsLayout) ?? LAYOUTS[0];

  const handleCopy = async () => {
    await navigator.clipboard.writeText(obsUrl);
    setCopied(true);
    window.setTimeout(() => setCopied(false), 2000);
  };

  /** Each copy gets its own code, since a code works once. */
  const copyRemoteLink = async () => {
    try {
      const lanIp = await invoke<string | null>("get_lan_ip");
      if (!lanIp) return setRemoteLink("offline");
      const code = await invoke<string>("create_pairing_link");
      await navigator.clipboard.writeText(`http://${lanIp}:${serverPort}/obs?${params.toString()}#pair=${code}`);
      setRemoteLink("copied");
    } catch {
      setRemoteLink("failed");
    }
  };

  const previewBgClass =
    previewBg === "chroma"
      ? "bg-[#00b140]"
      : previewBg === "light"
      ? "bg-gradient-to-br from-sky-100 via-zinc-100 to-indigo-100"
      : previewBg === "dark"
      ? "bg-gradient-to-br from-slate-950 via-zinc-900 to-neutral-950"
      : "obs-checkerboard bg-zinc-950/90";

  return (
    <div className={embedded ? "space-y-6" : "mx-auto max-w-4xl space-y-6 p-4 sm:p-6"}>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <div className="flex items-center gap-2">
            {embedded ? (
              <h2 className="text-lg font-bold tracking-tight">Stream overlay</h2>
            ) : (
              <h1 className="text-2xl sm:text-3xl font-bold tracking-tight">Stream overlay</h1>
            )}
            <Badge variant="secondary">Transparent browser source</Badge>
          </div>
          <p className="mt-1 text-sm text-muted-foreground">
            Customize your stream overlay live and paste the URL straight into an OBS Browser Source.
          </p>
        </div>
        <Button variant="outline" size="sm" onClick={resetObsConfig}>
          <RotateCcw className="h-3.5 w-3.5" />
          Reset OBS defaults
        </Button>
      </div>

      {/* Live Transparent Preview with Scene Backdrop Switcher */}
      <Card className="overflow-hidden">
        <CardHeader className="pb-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <CardTitle className="flex items-center gap-2 text-base">
              <Tv className="h-4 w-4 text-primary" />
              Live OBS preview
            </CardTitle>
            <div className="flex items-center gap-3">
              <div className="inline-flex rounded-lg bg-muted p-0.5 text-xs">
                {(
                  [
                    { id: "checker", label: "Transparent" },
                    { id: "dark", label: "Dark" },
                    { id: "light", label: "Light" },
                    { id: "chroma", label: "Chroma" },
                  ] as { id: PreviewBg; label: string }[]
                ).map((bg) => (
                  <button
                    key={bg.id}
                    type="button"
                    aria-pressed={previewBg === bg.id}
                    onClick={() => setPreviewBg(bg.id)}
                    className={cn(
                      "rounded-md px-2 py-0.5 font-medium cursor-pointer transition-colors",
                      previewBg === bg.id
                        ? "bg-background text-foreground shadow-xs"
                        : "text-muted-foreground"
                    )}
                  >
                    {bg.label}
                  </button>
                ))}
              </div>
              <span className="text-xs text-muted-foreground">
                Size: <strong>{currentLayoutMeta.size}</strong>
              </span>
            </div>
          </div>
        </CardHeader>
        <CardContent className="p-0">
          <div
            className={cn(
              "flex min-h-[220px] w-full items-center overflow-hidden border-t px-4 py-6 transition-colors",
              previewBgClass
            )}
          >
            <ObsWidgetRenderer
              layout={obsLayout}
              theme={obsTheme}
              font={obsFont}
              animation={obsAnimation}
              autoHide={obsAutoHide}
              showLyrics={obsShowLyrics}
              showEq={obsShowEq}
              showProgress={obsShowProgress}
              showAlbum={obsShowAlbum}
              showTimestamps={obsShowTimestamps}
              showCover={obsShowCover}
              flip={obsFlip}
              glow={obsGlow}
              scale={obsScale}
              opacity={obsOpacity}
              radius={obsRadius}
              accentOverride={obsAccentOverride}
              align={obsAlign}
              forceVisible
            />
          </div>
        </CardContent>
      </Card>

      {/* OBS Browser Source URL */}
      <Card>
        <CardHeader className="pb-3">
          <CardTitle className="text-base">OBS browser source URL</CardTitle>
          <CardDescription>
            Served automatically by Glint’s local server on port {serverPort}.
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
            height to <strong>{currentLayoutMeta.size}</strong>, and leave Custom CSS blank (already transparent).
          </p>
          {isTauriRuntime() && (
            <>
              <Separator />
              <SettingRow
                id="setting-obs-other-computer"
                label="OBS on another computer"
                desc="Copy this link and paste it into a Browser source there. It pairs that computer once, so use it within 10 minutes and don't share it."
              >
                <Button variant="outline" size="sm" className="shrink-0" onClick={() => void copyRemoteLink()}><Copy /> Copy link</Button>
              </SettingRow>
              <p role="status" className="text-xs text-muted-foreground empty:hidden">
                {remoteLink === "copied" && "Link copied. Copy a new one if you need to pair again."}
                {remoteLink === "failed" && "Couldn't copy the link. Try again."}
                {remoteLink === "offline" && "Connect this computer to your network first."}
              </p>
            </>
          )}
        </CardContent>
      </Card>

      {/* Customization Controls */}
      <Card>
        <CardHeader>
          <CardTitle className="text-base">Layout &amp; visual style</CardTitle>
          <CardDescription>All changes update the preview and Browser Source URL live.</CardDescription>
        </CardHeader>
        <CardContent className="space-y-5">
          {/* Layout selector */}
          <div className="space-y-2">
            <p className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
              Widget layout
            </p>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
              {LAYOUTS.map((l) => (
                <button
                  key={l.id}
                  type="button"
                  aria-pressed={obsLayout === l.id}
                  onClick={() => setObsConfig({ obsLayout: l.id })}
                  className={cn(
                    "rounded-xl border px-3 py-2 text-left transition-all cursor-pointer",
                    obsLayout === l.id
                      ? "border-primary bg-primary/15 text-foreground ring-1 ring-primary/40"
                      : "border-border/70 text-muted-foreground hover:bg-accent"
                  )}
                >
                  <p className="text-xs font-semibold">{l.label}</p>
                  <p className="text-xs opacity-70">{l.size}</p>
                </button>
              ))}
            </div>
          </div>

          <Separator />

          {/* Theme Style */}
          <div className="space-y-2">
            <p className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
              Surface theme
            </p>
            <div className="grid grid-cols-4 sm:grid-cols-8 gap-1.5">
              {OBS_THEMES.map((t) => (
                <button
                  key={t.id}
                  type="button"
                  aria-pressed={obsTheme === t.id}
                  onClick={() => setObsConfig({ obsTheme: t.id })}
                  className={cn(
                    "rounded-lg border py-1.5 text-xs font-medium cursor-pointer transition-colors",
                    obsTheme === t.id
                      ? "border-primary bg-primary/15 text-foreground"
                      : "border-border/70 text-muted-foreground hover:bg-accent"
                  )}
                >
                  {t.label}
                </button>
              ))}
            </div>
          </div>

          <Separator />

          {/* Font, Animation, Alignment */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div className="space-y-1.5">
              <p className="text-xs font-medium text-muted-foreground">Typography</p>
              <div className="grid grid-cols-4 gap-1 rounded-lg bg-muted p-1">
                {OBS_FONTS.map((f) => (
                  <button
                    key={f.id}
                    type="button"
                    aria-pressed={obsFont === f.id}
                    onClick={() => setObsConfig({ obsFont: f.id })}
                    className={cn(
                      "rounded-md py-1 text-xs font-medium cursor-pointer transition-colors",
                      obsFont === f.id ? "bg-background text-foreground shadow-xs" : "text-muted-foreground"
                    )}
                  >
                    {f.label}
                  </button>
                ))}
              </div>
            </div>

            <div className="space-y-1.5">
              <p className="text-xs font-medium text-muted-foreground">Entrance animation</p>
              <div className="grid grid-cols-4 gap-1 rounded-lg bg-muted p-1">
                {OBS_ANIMS.map((a) => (
                  <button
                    key={a.id}
                    type="button"
                    aria-pressed={obsAnimation === a.id}
                    onClick={() => setObsConfig({ obsAnimation: a.id })}
                    className={cn(
                      "rounded-md py-1 text-xs font-medium cursor-pointer transition-colors truncate px-1",
                      obsAnimation === a.id
                        ? "bg-background text-foreground shadow-xs"
                        : "text-muted-foreground"
                    )}
                  >
                    {a.label}
                  </button>
                ))}
              </div>
            </div>

            <div className="space-y-1.5">
              <p className="text-xs font-medium text-muted-foreground">Horizontal alignment</p>
              <div className="grid grid-cols-3 gap-1 rounded-lg bg-muted p-1">
                {(["left", "center", "right"] as ObsAlign[]).map((a) => (
                  <button
                    key={a}
                    type="button"
                    aria-pressed={obsAlign === a}
                    onClick={() => setObsConfig({ obsAlign: a })}
                    className={cn(
                      "rounded-md py-1 text-xs font-medium capitalize cursor-pointer transition-colors",
                      obsAlign === a ? "bg-background text-foreground shadow-xs" : "text-muted-foreground"
                    )}
                  >
                    {a}
                  </button>
                ))}
              </div>
            </div>
          </div>

          <Separator />

          {/* Fine-tuning Sliders + Accent Color */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            <div className="space-y-1.5">
              <div className="flex justify-between text-xs">
                <span className="text-muted-foreground">Scale</span>
                <span className="font-mono">{Math.round(obsScale * 100)}%</span>
              </div>
              <Slider aria-label="Scale"
                value={[Math.round(obsScale * 100)]}
                min={75}
                max={200}
                step={5}
                onValueChange={([v]) => setObsConfig({ obsScale: v / 100 })}
              />
            </div>

            <div className="space-y-1.5">
              <div className="flex justify-between text-xs">
                <span className="text-muted-foreground">Background opacity</span>
                <span className="font-mono">{Math.round(obsOpacity * 100)}%</span>
              </div>
              <Slider aria-label="Background opacity"
                value={[Math.round(obsOpacity * 100)]}
                min={0}
                max={100}
                step={5}
                onValueChange={([v]) => setObsConfig({ obsOpacity: v / 100 })}
              />
            </div>

            <div className="space-y-1.5">
              <div className="flex justify-between text-xs">
                <span className="text-muted-foreground">Corner radius</span>
                <span className="font-mono">{obsRadius}px</span>
              </div>
              <Slider aria-label="Corner radius"
                value={[obsRadius]}
                min={0}
                max={36}
                step={2}
                onValueChange={([v]) => setObsConfig({ obsRadius: v })}
              />
            </div>

            <div className="flex items-center justify-between gap-2 rounded-xl border border-border/60 bg-muted/20 px-3 py-1.5">
              <div>
                <p className="text-xs font-medium">Accent color</p>
                <p className="font-mono text-xs text-muted-foreground">
                  {obsAccentOverride || "Auto (Album)"}
                </p>
              </div>
              <div className="flex items-center gap-1">
                {obsAccentOverride && (
                  <Button
                    variant="ghost"
                    size="sm"
                    className="h-6 px-1.5 text-xs"
                    onClick={() => setObsConfig({ obsAccentOverride: "" })}
                  >
                    Auto
                  </Button>
                )}
                <input
                  type="color"
                  aria-label="OBS accent color"
                  value={obsAccentOverride || activeAccentHex || "#1db954"}
                  onChange={(e) => setObsConfig({ obsAccentOverride: e.target.value })}
                  className="h-7 w-8 cursor-pointer rounded border border-border bg-transparent p-0.5"
                />
              </div>
            </div>
          </div>

          <Separator />

          {/* Element & Behavior Toggles */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
            <div className="flex items-center justify-between gap-3">
              <div>
                <p className="text-sm font-medium">Auto-hide when paused</p>
                <p className="text-xs text-muted-foreground">Fades out when playback stops.</p>
              </div>
              <Switch aria-label="Auto-hide when paused" checked={obsAutoHide} onCheckedChange={(v) => setObsConfig({ obsAutoHide: v })} />
            </div>

            <div className="flex items-center justify-between gap-3">
              <div>
                <p className="text-sm font-medium">Live lyric line</p>
                <p className="text-xs text-muted-foreground">Displays synced LRCLIB lyrics.</p>
              </div>
              <Switch aria-label="Live lyric line" checked={obsShowLyrics} onCheckedChange={(v) => setObsConfig({ obsShowLyrics: v })} />
            </div>

            <div className="flex items-center justify-between gap-3">
              <div>
                <p className="text-sm font-medium">Animated EQ bars</p>
                <p className="text-xs text-muted-foreground">Playing indicator next to title.</p>
              </div>
              <Switch aria-label="Animated EQ bars" checked={obsShowEq} onCheckedChange={(v) => setObsConfig({ obsShowEq: v })} />
            </div>

            <div className="flex items-center justify-between gap-3">
              <div>
                <p className="text-sm font-medium">Progress bar</p>
                <p className="text-xs text-muted-foreground">Live song timeline bar.</p>
              </div>
              <Switch aria-label="Progress bar" checked={obsShowProgress} onCheckedChange={(v) => setObsConfig({ obsShowProgress: v })} />
            </div>

            <div className="flex items-center justify-between gap-3">
              <div>
                <p className="text-sm font-medium">Track timestamps</p>
                <p className="text-xs text-muted-foreground">Elapsed &amp; total duration.</p>
              </div>
              <Switch aria-label="Track timestamps" checked={obsShowTimestamps} onCheckedChange={(v) => setObsConfig({ obsShowTimestamps: v })} />
            </div>

            <div className="flex items-center justify-between gap-3">
              <div>
                <p className="text-sm font-medium">Show album name</p>
                <p className="text-xs text-muted-foreground">Appends album next to artist.</p>
              </div>
              <Switch aria-label="Show album name" checked={obsShowAlbum} onCheckedChange={(v) => setObsConfig({ obsShowAlbum: v })} />
            </div>

            <div className="flex items-center justify-between gap-3">
              <div>
                <p className="text-sm font-medium">Show cover art</p>
                <p className="text-xs text-muted-foreground">Toggle album artwork visibility.</p>
              </div>
              <Switch aria-label="Show cover art" checked={obsShowCover} onCheckedChange={(v) => setObsConfig({ obsShowCover: v })} />
            </div>

            <div className="flex items-center justify-between gap-3">
              <div>
                <p className="text-sm font-medium">Flip art to right</p>
                <p className="text-xs text-muted-foreground">Mirrors cover &amp; text alignment.</p>
              </div>
              <Switch aria-label="Flip art to right" checked={obsFlip} onCheckedChange={(v) => setObsConfig({ obsFlip: v })} />
            </div>

            <div className="flex items-center justify-between gap-3">
              <div>
                <p className="text-sm font-medium">Accent glow</p>
                <p className="text-xs text-muted-foreground">Subtle outer glow matching accent.</p>
              </div>
              <Switch aria-label="Accent glow" checked={obsGlow} onCheckedChange={(v) => setObsConfig({ obsGlow: v })} />
            </div>
          </div>
        </CardContent>
      </Card>
    </div>
  );
}
