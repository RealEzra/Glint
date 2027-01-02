import { useEffect, useState } from "react";
import { DemoNote } from "@/components/demo/DemoNote";
import { invoke } from "@/lib/ipc";
import { Check, Copy, ExternalLink, Play, Tv } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Separator } from "@/components/ui/separator";
import { Slider } from "@/components/ui/slider";
import { Switch } from "@/components/ui/switch";
import { ObsWidgetRenderer } from "@/components/obs/ObsWidgetRenderer";
import { FitPreview } from "@/components/obs/FitPreview";
import { ObsPresets } from "@/components/obs/ObsPresets";
import { SettingRow, SliderRow, SwitchRow } from "@/components/settings/controls";
import { ServerStatusRow, useServerInfo } from "@/components/settings/PairedDevices";
import { SectionReset } from "@/components/settings/SettingsCard";
import { getLanIp } from "@/lib/lanAddress";
import { lookLink, OBS_CHANGE_SECONDS, overlaySize, overlayWidth, readChangeMs, readObsConfig } from "@/lib/obs";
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

const LAYOUTS: { id: ObsLayout; label: string }[] = [
  { id: "glass-pill", label: "Glass pill" },
  { id: "material-card", label: "Material card" },
  { id: "vinyl", label: "Spinning vinyl" },
  { id: "compact", label: "Compact badge" },
  { id: "lyrics-bar", label: "Karaoke lyrics" },
  { id: "ticker", label: "Stream ticker" },
  { id: "poster", label: "Album poster" },
  { id: "minimal", label: "Minimal text" },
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

export function ObsStudioView() {
  const obsLayout = useAppStore((s) => s.obsLayout);
  const obsTheme = useAppStore((s) => s.obsTheme);
  const obsFont = useAppStore((s) => s.obsFont);
  const obsAnimation = useAppStore((s) => s.obsAnimation);
  const obsAutoHide = useAppStore((s) => s.obsAutoHide);
  const obsChangeOnly = useAppStore((s) => s.obsChangeOnly);
  const obsChangeSeconds = useAppStore((s) => s.obsChangeSeconds);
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
  const obsBeat = useAppStore((s) => s.obsBeat);
  const activeAccentHex = useAppStore((s) => s.activeAccentHex);
  const setObsConfig = useAppStore((s) => s.setObsConfig);

  const serverPort = usePlayerStore((s) => s.serverPort);
  const [copied, setCopied] = useState(false);
  const [remoteLink, setRemoteLink] = useState<"" | "copied" | "failed" | "offline">("");
  const [previewBg, setPreviewBg] = useState<PreviewBg>("checker");
  // Leaves and comes back once, since the preview is always there
  const [previewHidden, setPreviewHidden] = useState(false);
  useEffect(() => {
    if (!previewHidden) return;
    const timer = window.setTimeout(() => setPreviewHidden(false), 1000);
    return () => window.clearTimeout(timer);
  }, [previewHidden]);

  const server = useServerInfo(isTauriRuntime());
  const config = readObsConfig(useAppStore.getState());
  const linkFor = (presetId?: string) => `http://127.0.0.1:${serverPort}/obs?${lookLink(presetId)}`;
  const obsUrl = linkFor();
  const size = overlaySize(obsLayout, obsScale);

  const handleCopy = async () => {
    await navigator.clipboard.writeText(obsUrl);
    setCopied(true);
    window.setTimeout(() => setCopied(false), 2000);
  };

  /** Each copy gets its own code, since a code works once. */
  const createRemoteLink = async (presetId?: string): Promise<string | "offline" | "failed"> => {
    try {
      const lanIp = await getLanIp();
      if (!lanIp) return "offline";
      const code = await invoke<string>("create_pairing_link");
      return `http://${lanIp}:${serverPort}/obs?${lookLink(presetId)}#pair=${code}`;
    } catch {
      return "failed";
    }
  };

  const copyRemoteLink = async () => {
    const result = await createRemoteLink();
    if (result === "offline" || result === "failed") return setRemoteLink(result);
    try {
      await navigator.clipboard.writeText(result);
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
    <>
      <SectionReset section="obs" name="Stream overlay" />
      <DemoNote>You can design an overlay here. Its address for OBS only works in the desktop app.</DemoNote>

      {/* Stays in view while the design changes, where there's room */}
      <Card data-sticky-preview className="overflow-hidden [@media(min-width:640px)_and_(min-height:640px)]:sticky [@media(min-width:640px)_and_(min-height:640px)]:top-3 [@media(min-width:640px)_and_(min-height:640px)]:z-10">
        <CardHeader className="px-4 py-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <CardTitle className="flex items-center gap-2 text-base">
              <Tv className="h-4 w-4 text-primary" />
              Preview
            </CardTitle>
            <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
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
              <Button variant="ghost" size="icon-sm" disabled={previewHidden} onClick={() => setPreviewHidden(true)} title="Play the entrance animation" aria-label="Play the entrance animation">
                <Play />
              </Button>
              <span className="whitespace-nowrap text-xs text-muted-foreground">
                Size: <strong>{size}</strong>
              </span>
            </div>
          </div>
        </CardHeader>
        <CardContent className="p-0">
          <div
            className={cn(
              "flex max-h-[38vh] min-h-[170px] w-full overflow-auto border-t px-4 py-4 transition-colors",
              previewBgClass
            )}
          >
            <FitPreview width={overlayWidth(obsLayout, obsScale)}>
            <ObsWidgetRenderer
              layout={obsLayout}
              theme={obsTheme}
              font={obsFont}
              animation={obsAnimation}
              autoHide={obsAutoHide}
              changeMs={obsChangeOnly ? readChangeMs(String(obsChangeSeconds)) : 0}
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
              pulse={obsBeat}
              align={obsAlign}
              preview
              forceVisible
              forceHidden={previewHidden}
            />
            </FitPreview>
          </div>
        </CardContent>
      </Card>

      {/* OBS Browser Source URL */}
      <Card>
        <CardHeader className="pb-3">
          <CardTitle className="text-base">OBS browser source URL</CardTitle>
          <CardDescription>Works while Glint is open.</CardDescription>
        </CardHeader>
        <CardContent className="space-y-3">
          <ServerStatusRow server={server} port={serverPort} onlyProblems />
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
          <ol className="list-decimal space-y-1.5 pl-5 text-sm">
            <li>In OBS Studio, choose <strong>Sources → + → Browser</strong> and paste the URL above.</li>
            <li>Set the width and height to <strong>{size}</strong>. Custom CSS can stay as it is.</li>
            <li>
              Play a song to see it.
              {obsAutoHide && " The overlay hides while music is paused."}
              {obsChangeOnly && ` It only shows for ${obsChangeSeconds} seconds after each song change.`}
            </li>
          </ol>
          <p className="text-xs text-muted-foreground">
            The overlay in OBS follows what you change here. To give scenes different looks, save presets and use their links.
            Long links from earlier versions of Glint keep their look, so replace them once.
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

      <ObsPresets config={config} linkFor={linkFor} remoteLinkFor={isTauriRuntime() ? createRemoteLink : undefined} />

      {/* Customization Controls */}
      <Card>
        <CardHeader>
          <CardTitle className="text-base">Layout &amp; visual style</CardTitle>
          <CardDescription>Changes show in the preview right away, and in OBS a moment later. After choosing another layout or scale, set its size in OBS.</CardDescription>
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
                  <p className="text-xs opacity-70">{overlaySize(l.id, obsScale)}</p>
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

          {/* Only when the song changes */}
          <div className="space-y-3">
            <SwitchRow
              id="setting-obs-song-change"
              label="Only show when the song changes"
              desc="Comes in with each new song and leaves again by itself."
              checked={obsChangeOnly}
              onChange={(v) => setObsConfig({ obsChangeOnly: v })}
            />
            {obsChangeOnly && (
              <div className="flex flex-wrap items-end gap-4">
                <div className="min-w-48 flex-1">
                  <SliderRow
                    label="Show it for"
                    value={obsChangeSeconds}
                    shown={`${obsChangeSeconds} seconds`}
                    min={OBS_CHANGE_SECONDS.min}
                    max={OBS_CHANGE_SECONDS.max}
                    step={1}
                    onChange={(v) => setObsConfig({ obsChangeSeconds: v })}
                  />
                </div>
              </div>
            )}
          </div>

          <Separator />

          <SwitchRow
            id="setting-obs-beat"
            label="Pulse with the music"
            desc="The overlay moves and lights up a little on the beat, at most three times a second. Glint listens to this computer's sound while the overlay is open, and your system may ask you to allow that. The preview only shows an example."
            checked={obsBeat}
            onChange={(v) => setObsConfig({ obsBeat: v })}
          />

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
    </>
  );
}
