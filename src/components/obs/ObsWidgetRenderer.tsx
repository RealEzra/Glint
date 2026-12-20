import { EqualizerBars } from "@/components/shared/EqualizerBars";
import { SingleLineKaraoke } from "@/components/shared/SingleLineKaraoke";
import { getCoverShapeClass } from "@/lib/coverShape";
import { cn } from "@/lib/utils";
import { type ObsAlign, type ObsLayout, useAppStore } from "@/store/appStore";
import { usePlayerStore } from "@/store/playerStore";

interface ObsWidgetRendererProps {
  layout: ObsLayout;
  autoHide: boolean;
  showLyrics: boolean;
  showEq: boolean;
  showProgress: boolean;
  align: ObsAlign;
  forceVisible?: boolean;
}

export function ObsWidgetRenderer({
  layout,
  autoHide,
  showLyrics,
  showEq,
  showProgress,
  align,
  forceVisible = false,
}: ObsWidgetRendererProps) {
  const track = usePlayerStore((s) => s.track);
  const isPlaying = usePlayerStore((s) => s.isPlaying);
  const progressMs = usePlayerStore((s) => s.progressMs);
  const currentLyric = usePlayerStore((s) => s.currentLyric);
  const nextLyric = usePlayerStore((s) => s.nextLyric);
  const coverShape = useAppStore((s) => s.coverShape);
  const animateWidgetLyrics = useAppStore((s) => s.animateWidgetLyrics);

  const visible = forceVisible || Boolean(track && (!autoHide || isPlaying));
  const title = track?.title ?? "Blinding Lights";
  const artist = track?.artist ?? "The Weeknd";
  const coverUrl = track?.coverUrl ?? null;
  const pct = track?.durationMs ? Math.min(100, (progressMs / track.durationMs) * 100) : 42;

  const alignClass =
    align === "center" ? "justify-center" : align === "right" ? "justify-end" : "justify-start";

  return (
    <div className={cn("flex w-full items-center p-4", alignClass)}>
      <div
        className={cn(
          "transition-all duration-500 ease-out",
          !visible && "opacity-0 translate-y-3 scale-95 pointer-events-none"
        )}
      >
        {layout === "lyrics-bar" ? (
          <div className="glass-panel flex min-w-[340px] max-w-[640px] flex-col gap-1 rounded-3xl px-6 py-4 text-white">
            <div className="flex items-center gap-2 text-[11px] text-white/60">
              {showEq && <EqualizerBars playing={isPlaying || forceVisible} bars={3} className="h-2.5" />}
              <span className="truncate">{title} · {artist}</span>
            </div>
            <SingleLineKaraoke
              animate={animateWidgetLyrics}
              fallbackText={currentLyric || "I said, ooh, I'm blinded by the lights"}
              className="text-xl sm:text-2xl font-extrabold tracking-tight drop-shadow justify-start"
            />
            {(nextLyric || !currentLyric) && (
              <p className="text-sm font-medium text-white/50 truncate">
                {nextLyric || "No, I can't sleep until I feel your touch"}
              </p>
            )}
          </div>
        ) : (
          <div
            className={cn(
              "flex items-center gap-3.5 text-white shadow-2xl",
              layout === "compact"
                ? "glass-panel rounded-full py-2 pl-2 pr-4 min-w-[230px] max-w-[360px]"
                : layout === "material-card"
                ? "rounded-[28px] border border-white/15 bg-card/95 p-3 pr-5 min-w-[320px] max-w-[480px]"
                : "glass-panel rounded-2xl p-3 pr-5 min-w-[320px] max-w-[480px]"
            )}
          >
            {/* Cover / Spinning Vinyl */}
            <div
              className={cn(
                "shrink-0 overflow-hidden bg-white/10 flex items-center justify-center",
                layout === "compact"
                  ? cn("h-10 w-10", getCoverShapeClass(coverShape, isPlaying || forceVisible))
                  : layout === "vinyl"
                  ? "relative h-16 w-16 rounded-full border-[6px] border-zinc-900 shadow-lg ring-2 ring-white/15 animate-vinyl"
                  : cn("h-16 w-16 shadow-md", getCoverShapeClass(coverShape, isPlaying || forceVisible))
              )}
              style={
                layout === "vinyl" || coverShape === "vinyl"
                  ? { animationPlayState: isPlaying || forceVisible ? "running" : "paused" }
                  : undefined
              }
            >
              {coverUrl ? (
                <img src={coverUrl} alt="" className="h-full w-full object-cover" />
              ) : (
                <span className="text-xl text-white/60">♪</span>
              )}
              {layout === "vinyl" && (
                <span className="absolute h-3 w-3 rounded-full bg-zinc-900 ring-1 ring-white/30" />
              )}
            </div>

            {/* Metadata */}
            <div className="min-w-0 flex-1 space-y-0.5">
              <div className="flex items-center gap-2">
                {showEq && (
                  <EqualizerBars
                    playing={isPlaying || forceVisible}
                    bars={3}
                    className="h-3 shrink-0"
                  />
                )}
                <p className={cn("truncate font-bold", layout === "compact" ? "text-sm" : "text-base")}>
                  {title}
                </p>
              </div>
              <p className="truncate text-xs text-white/70">{artist}</p>

              {showLyrics && layout !== "compact" && (
                <p className="truncate text-xs font-semibold text-primary pt-0.5">
                  {currentLyric || "♪ Live karaoke lyrics synced via LRCLIB"}
                </p>
              )}

              {showProgress && layout !== "compact" && (
                <div className="mt-1.5 h-1 w-full overflow-hidden rounded-full bg-white/15">
                  <div
                    className="h-full rounded-full bg-primary transition-[width] duration-300"
                    style={{ width: `${pct}%` }}
                  />
                </div>
              )}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
