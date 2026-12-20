import { useState } from "react";
import {
  Palette,
  Repeat,
  Repeat1,
  Shuffle,
  SkipBack,
  SkipForward,
  Volume2,
  VolumeX,
  X,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { ScrollArea } from "@/components/ui/scroll-area";
import { Slider } from "@/components/ui/slider";
import { PlayPauseButton } from "@/components/player/PlayPauseButton";
import { AmbientBackdrop } from "@/components/shared/AmbientBackdrop";
import { EqualizerBars } from "@/components/shared/EqualizerBars";
import { SingleLineKaraoke } from "@/components/shared/SingleLineKaraoke";
import { SyncedLyrics } from "@/components/shared/SyncedLyrics";
import { VinylRecord } from "@/components/shared/VinylRecord";
import { getCoverShapeClass } from "@/lib/coverShape";
import { cn, formatDuration } from "@/lib/utils";
import {
  UI_STYLE_OPTIONS,
  type AnimationPreset,
  type CoverShape,
  type IdleIndicator,
  type WidgetLayout,
  useAppStore,
} from "@/store/appStore";
import { usePlayerStore } from "@/store/playerStore";

interface DeskThingPlayerProps {
  className?: string;
}

export function DeskThingPlayer({ className }: DeskThingPlayerProps) {
  const uiStyle = useAppStore((s) => s.uiStyle);
  const setUiStyle = useAppStore((s) => s.setUiStyle);
  const coverShape = useAppStore((s) => s.coverShape);
  const setCoverShape = useAppStore((s) => s.setCoverShape);
  const widgetLayout = useAppStore((s) => s.widgetLayout);
  const setWidgetLayout = useAppStore((s) => s.setWidgetLayout);
  const pillSingleLyric = useAppStore((s) => s.pillSingleLyric);
  const setPillSingleLyric = useAppStore((s) => s.setPillSingleLyric);
  const animateWidgetLyrics = useAppStore((s) => s.animateWidgetLyrics);
  const setAnimateWidgetLyrics = useAppStore((s) => s.setAnimateWidgetLyrics);
  const idleIndicator = useAppStore((s) => s.idleIndicator);
  const setIdleIndicator = useAppStore((s) => s.setIdleIndicator);
  const showDeskThingControls = useAppStore((s) => s.showDeskThingControls);
  const setShowDeskThingControls = useAppStore((s) => s.setShowDeskThingControls);
  const animationPreset = useAppStore((s) => s.animationPreset);
  const setAnimationPreset = useAppStore((s) => s.setAnimationPreset);

  const track = usePlayerStore((s) => s.track);
  const isPlaying = usePlayerStore((s) => s.isPlaying);
  const progressMs = usePlayerStore((s) => s.progressMs);
  const volumePercent = usePlayerStore((s) => s.volumePercent);
  const shuffle = usePlayerStore((s) => s.shuffle);
  const repeat = usePlayerStore((s) => s.repeat);
  const sourceLabel = usePlayerStore((s) => s.sourceLabel);
  const togglePlay = usePlayerStore((s) => s.togglePlay);
  const nextTrack = usePlayerStore((s) => s.nextTrack);
  const previousTrack = usePlayerStore((s) => s.previousTrack);
  const seek = usePlayerStore((s) => s.seek);
  const setProgressPreview = usePlayerStore((s) => s.setProgressPreview);
  const setVolume = usePlayerStore((s) => s.setVolume);
  const setVolumePreview = usePlayerStore((s) => s.setVolumePreview);
  const toggleMute = usePlayerStore((s) => s.toggleMute);
  const toggleShuffle = usePlayerStore((s) => s.toggleShuffle);
  const cycleRepeat = usePlayerStore((s) => s.cycleRepeat);

  const [showVolume, setShowVolume] = useState(false);
  const [customizeOpen, setCustomizeOpen] = useState(false);

  const effectiveShape: CoverShape = widgetLayout === "vinyl-card" ? "vinyl" : coverShape;
  const coverClass = getCoverShapeClass(effectiveShape, isPlaying);
  const progressRatio =
    track && track.durationMs > 0 ? Math.min(1, Math.max(0, progressMs / track.durationMs)) : 0;

  const renderArtwork = (sizeClass: string) =>
    effectiveShape === "vinyl" ? (
      <VinylRecord
        coverUrl={track?.coverUrl}
        isPlaying={isPlaying}
        progressRatio={progressRatio}
        showNeedle={widgetLayout === "vinyl-card"}
        onScrubPreview={
          track && track.durationMs > 0
            ? (r) => setProgressPreview(Math.round(r * track.durationMs))
            : undefined
        }
        onScrubCommit={
          track && track.durationMs > 0
            ? (r) => void seek(Math.round(r * track.durationMs))
            : undefined
        }
        compact={widgetLayout === "pill-player"}
        className={cn("shrink-0", widgetLayout === "vinyl-card" && "pr-3")}
        discClassName={sizeClass}
      />
    ) : (
      <div
        className={cn(
          "relative shrink-0 overflow-hidden bg-muted/40 shadow-xl ring-1 ring-white/15 transition-all duration-500 ease-[cubic-bezier(0.34,1.56,0.64,1)]",
          sizeClass,
          coverClass,
          isPlaying ? "scale-100 saturate-100" : "scale-[0.93] saturate-75"
        )}
      >
        {track?.coverUrl ? (
          <img src={track.coverUrl} alt="" className="h-full w-full object-cover" />
        ) : (
          <div className="flex h-full w-full items-center justify-center text-3xl text-muted-foreground">
            ♪
          </div>
        )}
      </div>
    );

  const renderTransport = (compactBtns = false) => (
    <div className="flex items-center justify-center gap-2">
      <Button
        variant="ghost"
        size="icon-sm"
        data-active={shuffle ? "true" : "false"}
        className={cn("m3-toggle-btn h-8 w-8 rounded-full", shuffle && "text-primary")}
        onClick={toggleShuffle}
      >
        <Shuffle className="h-3.5 w-3.5" />
      </Button>
      <Button
        variant="secondary"
        size="icon"
        className={cn("m3-tonal-btn rounded-full", compactBtns ? "h-9 w-9" : "h-11 w-11")}
        onClick={previousTrack}
      >
        <SkipBack className={compactBtns ? "h-4 w-4" : "h-5 w-5"} />
      </Button>
      <PlayPauseButton
        isPlaying={isPlaying}
        onClick={togglePlay}
        size={compactBtns ? "md" : "lg"}
        className="shadow-lg"
      />
      <Button
        variant="secondary"
        size="icon"
        className={cn("m3-tonal-btn rounded-full", compactBtns ? "h-9 w-9" : "h-11 w-11")}
        onClick={nextTrack}
      >
        <SkipForward className={compactBtns ? "h-4 w-4" : "h-5 w-5"} />
      </Button>
      <Button
        variant="ghost"
        size="icon-sm"
        data-active={repeat !== "off" ? "true" : "false"}
        className={cn("m3-toggle-btn h-8 w-8 rounded-full", repeat !== "off" && "text-primary")}
        onClick={cycleRepeat}
      >
        {repeat === "track" ? (
          <Repeat1 className="h-3.5 w-3.5" />
        ) : (
          <Repeat className="h-3.5 w-3.5" />
        )}
      </Button>
    </div>
  );

  const renderTimeline = () => (
    <div className="w-full space-y-1">
      <Slider
        wavy={isPlaying}
        value={[progressMs]}
        max={track?.durationMs || 100}
        step={1000}
        onValueChange={([v]) => setProgressPreview(v)}
        onValueCommit={([v]) => seek(v)}
      />
      <div className="flex justify-between text-[11px] tabular-nums text-foreground/65">
        <span>{formatDuration(progressMs)}</span>
        <span>{formatDuration(track?.durationMs)}</span>
      </div>
    </div>
  );

  return (
    <div
      onWheel={(e) => {
        if (customizeOpen) return;
        if (e.deltaY > 0) nextTrack();
        else if (e.deltaY < 0) previousTrack();
      }}
      className={cn(
        "relative h-full w-full overflow-hidden bg-background text-foreground select-none",
        className
      )}
    >
      <AmbientBackdrop coverUrl={track?.coverUrl} isPlaying={isPlaying} />

      <div className="relative z-10 flex h-full w-full flex-col p-4">
        {/* Top Bar */}
        <div className="mb-3 flex items-center justify-between gap-2">
          <div className="glass-panel flex items-center gap-2 rounded-full px-3 py-1 text-[11px] font-semibold uppercase tracking-wider text-primary">
            <EqualizerBars playing={isPlaying} bars={3} className="h-2.5" />
            <span className="truncate max-w-[180px]">{sourceLabel}</span>
          </div>

          <div className="flex items-center gap-1.5">
            {showDeskThingControls && showVolume && (
              <div className="glass-panel flex w-32 items-center gap-2 rounded-full px-3 py-1">
                <button
                  type="button"
                  onClick={toggleMute}
                  className="text-foreground/80 hover:text-foreground cursor-pointer"
                >
                  {volumePercent === 0 ? (
                    <VolumeX className="h-3.5 w-3.5" />
                  ) : (
                    <Volume2 className="h-3.5 w-3.5" />
                  )}
                </button>
                <Slider
                  value={[volumePercent]}
                  max={100}
                  step={1}
                  onValueChange={([v]) => setVolumePreview(v)}
                  onValueCommit={([v]) => setVolume(v)}
                />
              </div>
            )}
            {showDeskThingControls && (
              <Button
                variant={showVolume ? "secondary" : "ghost"}
                size="icon-sm"
                className="glass-panel h-7 w-7 rounded-full"
                onClick={() => setShowVolume((v) => !v)}
                title="Volume"
              >
                {volumePercent === 0 ? (
                  <VolumeX className="h-3.5 w-3.5" />
                ) : (
                  <Volume2 className="h-3.5 w-3.5" />
                )}
              </Button>
            )}
            <Button
              variant={customizeOpen ? "secondary" : "ghost"}
              size="sm"
              className="glass-panel h-7 rounded-full px-3 text-[11px]"
              onClick={() => setCustomizeOpen((v) => !v)}
            >
              <Palette className="h-3 w-3" />
              Theme
            </Button>
          </div>
        </div>

        {/* Main Responsive DeskThing Widget Content (800x480 Car Thing + Mobile/Tablet Portrait & Landscape) */}
        {widgetLayout === "pill-player" ? (
          <div className="flex min-h-0 flex-1 flex-col items-center justify-center gap-3 px-1 sm:px-4">
            <div className="glass-panel flex w-full max-w-[700px] flex-col sm:flex-row items-center gap-3 sm:gap-4 rounded-3xl sm:rounded-full px-4 sm:px-5 py-3.5 shadow-2xl">
              {renderArtwork("h-20 w-20")}
              <div className="flex w-full min-w-0 flex-1 flex-col gap-1.5">
                <div className="flex flex-col sm:flex-row items-center sm:justify-between gap-2 sm:gap-3 text-center sm:text-left">
                  <div className="min-w-0 w-full">
                    <h1 className="truncate text-lg font-extrabold tracking-tight leading-tight">
                      {track?.title ?? "Waiting for Spotify..."}
                    </h1>
                    <p className="truncate text-xs text-foreground/75">
                      {track?.artist ?? "Play a song on your PC"}
                    </p>
                  </div>
                  {showDeskThingControls && renderTransport(true)}
                </div>
                {renderTimeline()}
              </div>
            </div>

            {pillSingleLyric && (
              <div className="glass-panel flex w-full max-w-[680px] min-h-[44px] items-center justify-center rounded-3xl px-5 sm:px-6 py-2.5 text-center shadow-lg">
                <SingleLineKaraoke
                  animate={animateWidgetLyrics}
                  className="text-sm font-bold text-foreground/95"
                />
              </div>
            )}
          </div>
        ) : widgetLayout === "big-art" || widgetLayout === "vinyl-card" ? (
          <div className="flex min-h-0 flex-1 items-center justify-center">
            <div className="glass-panel grid h-full max-h-[640px] sm:max-h-[380px] w-full max-w-[720px] grid-cols-1 sm:grid-cols-[auto_1fr] items-center gap-4 sm:gap-6 rounded-3xl p-4 sm:p-5 overflow-y-auto">
              <div className="flex justify-center">{renderArtwork("h-44 w-44 sm:h-56 sm:w-56")}</div>
              <div className="flex h-full min-w-0 flex-col justify-between gap-3 py-1 text-center sm:text-left">
                <div className="min-w-0">
                  <h1 className="truncate text-xl sm:text-2xl font-extrabold tracking-tight">
                    {track?.title ?? "Waiting for Spotify..."}
                  </h1>
                  <p className="truncate text-sm sm:text-base text-foreground/75 mt-0.5">
                    {track?.artist ?? "Play a song on your PC"}
                  </p>
                  {track?.album && (
                    <p className="truncate text-xs text-muted-foreground mt-0.5">{track.album}</p>
                  )}
                </div>

                {pillSingleLyric && (
                  <div className="rounded-2xl bg-white/5 px-3.5 py-2">
                    <SingleLineKaraoke
                      animate={animateWidgetLyrics}
                      className="text-xs font-bold text-foreground/90 justify-center sm:justify-start"
                    />
                  </div>
                )}

                <div className="mt-auto space-y-3">
                  {renderTimeline()}
                  {showDeskThingControls && renderTransport(false)}
                </div>
              </div>
            </div>
          </div>
        ) : (
          /* Default: Split Karaoke — side-by-side on Car Thing/landscape, stacked vertically on mobile portrait */
          <div className="grid min-h-0 flex-1 grid-cols-1 grid-rows-[auto_1fr] sm:grid-cols-[46%_1fr] sm:grid-rows-1 items-stretch gap-3 sm:gap-4">
            <div className="glass-panel flex h-full min-h-0 flex-col rounded-2xl p-3.5 sm:p-4">
              <div className="flex items-center gap-3.5">
                {renderArtwork("h-16 w-16 sm:h-24 sm:w-24")}
                <div className="min-w-0 flex-1">
                  <h1 className="truncate text-base sm:text-lg font-extrabold tracking-tight leading-tight">
                    {track?.title ?? "Waiting for Spotify..."}
                  </h1>
                  <p className="truncate text-xs sm:text-sm text-foreground/75 mt-0.5">
                    {track?.artist ?? "Play a song on your PC"}
                  </p>
                  {track?.album && (
                    <p className="truncate text-[11px] text-muted-foreground mt-0.5">
                      {track.album}
                    </p>
                  )}
                </div>
              </div>

              <div className="mt-auto space-y-2.5 sm:space-y-3 pt-3 sm:pt-4">
                {renderTimeline()}
                {showDeskThingControls && renderTransport(false)}
              </div>
            </div>

            <div className="glass-panel relative h-full min-h-0 overflow-hidden rounded-2xl">
              <ScrollArea className="h-full pl-4 sm:pl-5 pr-6 sm:pr-8">
                <SyncedLyrics compact className="py-6 sm:py-10" />
              </ScrollArea>
            </div>
          </div>
        )}
      </div>

      {/* On-Screen Quick Theme & Widget Customizer Drawer */}
      {customizeOpen && (
        <div className="absolute inset-0 z-30 flex items-center justify-center bg-black/55 p-4 backdrop-blur-sm">
          <div className="glass-panel w-full max-w-[600px] space-y-3.5 rounded-2xl p-4 shadow-2xl">
            <div className="flex items-center justify-between">
              <span className="text-sm font-bold">Customize Theme &amp; Widget</span>
              <Button
                variant="ghost"
                size="icon-sm"
                className="h-7 w-7 rounded-full"
                onClick={() => setCustomizeOpen(false)}
              >
                <X className="h-4 w-4" />
              </Button>
            </div>

            <div className="grid grid-cols-2 gap-3 text-xs">
              <div className="space-y-1.5">
                <p className="font-semibold text-muted-foreground">Theme</p>
                <div className="grid grid-cols-3 gap-1">
                  {UI_STYLE_OPTIONS.map((t) => (
                    <button
                      key={t.id}
                      type="button"
                      onClick={() => setUiStyle(t.id)}
                      className={cn(
                        "rounded-lg border px-2 py-1 text-[11px] font-medium cursor-pointer truncate",
                        uiStyle === t.id
                          ? "border-primary bg-primary/15 text-foreground"
                          : "border-white/10 text-muted-foreground"
                      )}
                    >
                      {t.shortLabel}
                    </button>
                  ))}
                </div>
              </div>

              <div className="space-y-1.5">
                <p className="font-semibold text-muted-foreground">Animations</p>
                <div className="grid grid-cols-3 gap-1.5">
                  {(["expressive", "smooth", "minimal"] as AnimationPreset[]).map((p) => (
                    <button
                      key={p}
                      type="button"
                      onClick={() => setAnimationPreset(p)}
                      className={cn(
                        "rounded-xl border px-2 py-1.5 font-medium capitalize cursor-pointer",
                        animationPreset === p
                          ? "border-primary bg-primary/15 text-foreground"
                          : "border-white/10 text-muted-foreground"
                      )}
                    >
                      {p}
                    </button>
                  ))}
                </div>
              </div>
            </div>

            <div className="space-y-1.5 text-xs">
              <p className="font-semibold text-muted-foreground">Widget Style</p>
              <div className="grid grid-cols-4 gap-1.5">
                {(
                  [
                    { id: "split-karaoke", label: "Split Karaoke" },
                    { id: "pill-player", label: "Pill Player" },
                    { id: "big-art", label: "Big Art" },
                    { id: "vinyl-card", label: "Vinyl Card" },
                  ] as { id: WidgetLayout; label: string }[]
                ).map((w) => (
                  <button
                    key={w.id}
                    type="button"
                    onClick={() => setWidgetLayout(w.id)}
                    className={cn(
                      "rounded-xl border px-2 py-1.5 font-medium cursor-pointer",
                      widgetLayout === w.id
                        ? "border-primary bg-primary/15 text-foreground"
                        : "border-white/10 text-muted-foreground"
                    )}
                  >
                    {w.label}
                  </button>
                ))}
              </div>
            </div>

            <div className="space-y-1.5 text-xs">
              <p className="font-semibold text-muted-foreground">Album Cover Shape</p>
              <div className="grid grid-cols-5 gap-1.5">
                {(["rounded", "square", "squircle", "circle", "vinyl"] as CoverShape[]).map((s) => (
                  <button
                    key={s}
                    type="button"
                    onClick={() => setCoverShape(s)}
                    className={cn(
                      "rounded-xl border px-2 py-1.5 font-medium capitalize cursor-pointer",
                      coverShape === s
                        ? "border-primary bg-primary/15 text-foreground"
                        : "border-white/10 text-muted-foreground"
                    )}
                  >
                    {s}
                  </button>
                ))}
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 pt-1 text-xs">
              <button
                type="button"
                onClick={() => setPillSingleLyric(!pillSingleLyric)}
                className={cn(
                  "rounded-full border px-3 py-1 font-semibold cursor-pointer",
                  pillSingleLyric
                    ? "border-primary bg-primary/20 text-primary"
                    : "border-white/15 text-muted-foreground"
                )}
              >
                Single Lyric: {pillSingleLyric ? "On" : "Off"}
              </button>
              <button
                type="button"
                onClick={() => setAnimateWidgetLyrics(!animateWidgetLyrics)}
                className={cn(
                  "rounded-full border px-3 py-1 font-semibold cursor-pointer",
                  animateWidgetLyrics
                    ? "border-primary bg-primary/20 text-primary"
                    : "border-white/15 text-muted-foreground"
                )}
              >
                Animate Lyrics: {animateWidgetLyrics ? "On" : "Off"}
              </button>
              <button
                type="button"
                onClick={() =>
                  setIdleIndicator((idleIndicator === "ellipsis" ? "eq" : "ellipsis") as IdleIndicator)
                }
                className="rounded-full border border-white/15 px-3 py-1 font-semibold text-foreground cursor-pointer"
              >
                Idle: {idleIndicator === "ellipsis" ? "Ellipsis (•••)" : "Equalizer"}
              </button>
              <button
                type="button"
                onClick={() => setShowDeskThingControls(!showDeskThingControls)}
                className={cn(
                  "rounded-full border px-3 py-1 font-semibold cursor-pointer",
                  showDeskThingControls
                    ? "border-primary bg-primary/20 text-primary"
                    : "border-white/15 text-muted-foreground"
                )}
              >
                On-Screen Controls: {showDeskThingControls ? "On" : "Off"}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
