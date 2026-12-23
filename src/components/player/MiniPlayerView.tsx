import { useState } from "react";
import { getCurrentWindow } from "@tauri-apps/api/window";
import {
  GripHorizontal,
  Palette,
  Pause,
  Play,
  SkipBack,
  SkipForward,
  Volume2,
  VolumeX,
  X,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Slider } from "@/components/ui/slider";
import { AmbientBackdrop } from "@/components/shared/AmbientBackdrop";
import { EqualizerBars } from "@/components/shared/EqualizerBars";
import { SingleLineKaraoke } from "@/components/shared/SingleLineKaraoke";
import { VinylRecord } from "@/components/shared/VinylRecord";
import { getCoverShapeClass } from "@/lib/coverShape";
import { isTauriRuntime } from "@/lib/runtime";
import { cn, formatDuration } from "@/lib/utils";
import {
  UI_STYLE_OPTIONS,
  type CoverShape,
  useAppStore,
} from "@/store/appStore";
import { usePlayerStore } from "@/store/playerStore";

interface MiniPlayerViewProps {
  onExit: () => void;
}

export function MiniPlayerView({ onExit }: MiniPlayerViewProps) {
  const uiStyle = useAppStore((s) => s.uiStyle);
  const setUiStyle = useAppStore((s) => s.setUiStyle);
  const coverShape = useAppStore((s) => s.coverShape);
  const setCoverShape = useAppStore((s) => s.setCoverShape);
  const animateWidgetLyrics = useAppStore((s) => s.animateWidgetLyrics);
  const pillSingleLyric = useAppStore((s) => s.pillSingleLyric);

  const track = usePlayerStore((s) => s.track);
  const isPlaying = usePlayerStore((s) => s.isPlaying);
  const progressMs = usePlayerStore((s) => s.progressMs);
  const volumePercent = usePlayerStore((s) => s.volumePercent);
  const togglePlay = usePlayerStore((s) => s.togglePlay);
  const nextTrack = usePlayerStore((s) => s.nextTrack);
  const previousTrack = usePlayerStore((s) => s.previousTrack);
  const seek = usePlayerStore((s) => s.seek);
  const setProgressPreview = usePlayerStore((s) => s.setProgressPreview);
  const setVolume = usePlayerStore((s) => s.setVolume);
  const setVolumePreview = usePlayerStore((s) => s.setVolumePreview);
  const toggleMute = usePlayerStore((s) => s.toggleMute);

  const [customizeOpen, setCustomizeOpen] = useState(false);

  const handleStartDrag = (e: React.MouseEvent) => {
    if (e.button !== 0 || !isTauriRuntime()) return;
    const target = e.target as HTMLElement | null;
    if (target?.closest("button, input, [role='slider']")) return;
    getCurrentWindow().startDragging().catch(() => {});
  };

  return (
    <div
      data-tauri-drag-region
      onMouseDown={handleStartDrag}
      className="relative flex h-full w-full flex-col justify-between overflow-hidden bg-background text-foreground p-2.5 select-none"
    >
      <AmbientBackdrop coverUrl={track?.coverUrl} isPlaying={isPlaying} />

      <div className="glass-panel relative z-10 flex h-full flex-col justify-between rounded-2xl p-3">
        {customizeOpen ? (
          <div className="flex h-full flex-col justify-between gap-2 overflow-y-auto">
            <div className="flex items-center justify-between">
              <span className="text-xs font-bold uppercase tracking-wider text-primary">
                Mini Style &amp; Shape
              </span>
              <Button aria-label="Close style options"
                variant="ghost"
                size="icon-sm"
                className="h-6 w-6 rounded-full"
                onClick={() => setCustomizeOpen(false)}
              >
                <X className="h-3.5 w-3.5" />
              </Button>
            </div>

            <div className="grid grid-cols-5 gap-1">
              {UI_STYLE_OPTIONS.map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  aria-pressed={uiStyle === opt.id}
                  onClick={() => setUiStyle(opt.id)}
                  className={cn(
                    "rounded-md border px-1 py-1 text-xs font-semibold truncate cursor-pointer",
                    uiStyle === opt.id
                      ? "border-primary bg-primary/20 text-foreground"
                      : "border-white/10 text-muted-foreground hover:bg-white/10"
                  )}
                >
                  {opt.shortLabel}
                </button>
              ))}
            </div>

            <div className="grid grid-cols-5 gap-1">
              {(["rounded", "square", "squircle", "circle", "vinyl"] as CoverShape[]).map((shape) => (
                <button
                  key={shape}
                  type="button"
                  aria-pressed={coverShape === shape}
                  onClick={() => setCoverShape(shape)}
                  className={cn(
                    "rounded-md border py-1 text-xs font-medium capitalize cursor-pointer",
                    coverShape === shape
                      ? "border-primary bg-primary/20 text-foreground"
                      : "border-white/10 text-muted-foreground hover:bg-white/10"
                  )}
                >
                  {shape}
                </button>
              ))}
            </div>
          </div>
        ) : (
          <>
            <div data-tauri-drag-region className="flex items-center gap-3 min-h-0 flex-1 cursor-grab active:cursor-grabbing">
              <div className="shrink-0 pointer-events-none">
                {coverShape === "vinyl" ? (
                  <VinylRecord
                    coverUrl={track?.coverUrl}
                    isPlaying={isPlaying}
                    compact
                    discClassName="h-[clamp(52px,36vh,112px)] w-[clamp(52px,36vh,112px)]"
                  />
                ) : (
                  <div
                    className={cn(
                      "h-[clamp(52px,36vh,112px)] w-[clamp(52px,36vh,112px)] overflow-hidden bg-muted shadow-md ring-1 ring-white/15 transition-all duration-300",
                      getCoverShapeClass(coverShape, isPlaying)
                    )}
                  >
                    {track?.coverUrl ? (
                      <img src={track.coverUrl} alt="" className="h-full w-full object-cover" />
                    ) : (
                      <div className="flex h-full w-full items-center justify-center text-lg text-muted-foreground">
                        ♪
                      </div>
                    )}
                  </div>
                )}
              </div>

              <div data-tauri-drag-region className="min-w-0 flex-1">
                <div data-tauri-drag-region className="flex items-center gap-1.5">
                  <EqualizerBars bars={3} className="h-3 shrink-0" />
                  <p className="truncate text-sm font-bold leading-tight">
                    {track?.title ?? "Nothing Playing"}
                  </p>
                </div>
                <p className="truncate text-xs text-foreground/70">
                  {track?.artist ?? "Glint Mini"}
                </p>
                {pillSingleLyric && (
                  <div className="mt-0.5 min-h-[16px]">
                    <SingleLineKaraoke
                      animate={animateWidgetLyrics}
                      className="text-xs font-semibold text-primary justify-start"
                    />
                  </div>
                )}
              </div>

              <div className="flex flex-col items-center gap-0.5 shrink-0">
                <div className="flex items-center gap-0.5">
                  <Button
                    variant="ghost"
                    size="icon-sm"
                    className="h-6 w-6 rounded-full"
                    title="Customize Theme & Shape"
                    onClick={() => setCustomizeOpen(true)}
                  >
                    <Palette className="h-3 w-3" />
                  </Button>
                  <Button
                    variant="ghost"
                    size="icon-sm"
                    className="h-6 w-6 rounded-full"
                    title="Close Mini Widget"
                    onClick={onExit}
                  >
                    <X className="h-3.5 w-3.5" />
                  </Button>
                </div>
                <span
                  data-tauri-drag-region
                  title="Drag to move"
                  className="text-muted-foreground/50 hover:text-muted-foreground"
                >
                  <GripHorizontal className="h-3.5 w-3.5" />
                </span>
              </div>
            </div>

            <div className="space-y-1.5 pt-1">
              <Slider aria-label="Seek" aria-valuetext={formatDuration(progressMs)}
                wavy={isPlaying}
                value={[progressMs]}
                max={track?.durationMs || 100}
                step={1000}
                onValueChange={([v]) => setProgressPreview(v)}
                onValueCommit={([v]) => seek(v)}
              />

              <div className="flex items-center justify-between gap-2">
                <div className="w-20 flex items-center gap-1.5">
                  <button title={volumePercent === 0 ? "Unmute" : "Mute"}
                    type="button"
                    onClick={toggleMute}
                    className="text-muted-foreground hover:text-foreground cursor-pointer"
                  >
                    {volumePercent === 0 ? (
                      <VolumeX className="h-3.5 w-3.5" />
                    ) : (
                      <Volume2 className="h-3.5 w-3.5" />
                    )}
                  </button>
                  <Slider aria-label="Volume"
                    value={[volumePercent]}
                    max={100}
                    step={1}
                    onValueChange={([v]) => setVolumePreview(v)}
                    onValueCommit={([v]) => setVolume(v)}
                  />
                </div>

                <div className="flex items-center justify-center gap-1.5">
                  <Button title="Previous" variant="ghost" size="icon-sm" className="h-7 w-7 rounded-full" onClick={previousTrack}>
                    <SkipBack className="h-3.5 w-3.5" />
                  </Button>
                  <Button title={isPlaying ? "Pause" : "Play"}
                    size="icon-sm"
                    data-playing={isPlaying ? "true" : "false"}
                    className="m3-play-fab h-8 w-8 rounded-full"
                    onClick={togglePlay}
                  >
                    {isPlaying ? (
                      <Pause className="h-3.5 w-3.5 fill-current" />
                    ) : (
                      <Play className="h-3.5 w-3.5 fill-current ml-0.5" />
                    )}
                  </Button>
                  <Button title="Next" variant="ghost" size="icon-sm" className="h-7 w-7 rounded-full" onClick={nextTrack}>
                    <SkipForward className="h-3.5 w-3.5" />
                  </Button>
                </div>

                <div className="w-20" />
              </div>
            </div>
          </>
        )}
      </div>
    </div>
  );
}
