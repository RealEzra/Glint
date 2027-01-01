import { type CSSProperties, useEffect, useMemo, useRef, useState } from "react";
import { EqualizerBars } from "@/components/shared/EqualizerBars";
import { SingleLineKaraoke } from "@/components/shared/SingleLineKaraoke";
import { useLyricClock } from "@/hooks/useLyricClock";
import { useLyrics } from "@/hooks/useLyrics";
import { useRomanized } from "@/hooks/useRomanized";
import type { LyricLine } from "@/lib/lyrics/lrclib";
import { buildTimeline } from "@/lib/lyrics/timeline";
import { createSongPopup, overlaySurface, readableAccent } from "@/lib/obs";
import { overlaySurfaceStyle } from "@/lib/obsSurface";
import { cn, formatDuration } from "@/lib/utils";
import {
  type CoverShape,
  type ObsAlign,
  type ObsAnimation,
  type ObsFont,
  type ObsLayout,
  type ObsTheme,
  useAppStore,
} from "@/store/appStore";
import { usePlayerStore } from "@/store/playerStore";

export interface ObsWidgetRendererProps {
  layout: ObsLayout;
  theme?: ObsTheme;
  font?: ObsFont;
  animation?: ObsAnimation;
  autoHide: boolean;
  /** Only show for this long after each song change. 0 keeps it up. */
  changeMs?: number;
  showLyrics: boolean;
  showEq: boolean;
  showProgress: boolean;
  showAlbum?: boolean;
  showTimestamps?: boolean;
  showCover?: boolean;
  flip?: boolean;
  glow?: boolean;
  scale?: number;
  opacity?: number;
  radius?: number;
  accentOverride?: string;
  /** Shows a steady pulse, since the preview doesn't listen to the music. */
  pulse?: boolean;
  align: ObsAlign;
  /** Inside Glint, where nothing else may follow the lyrics. Real overlays get their lines from the server. */
  preview?: boolean;
  forceVisible?: boolean;
  /** For a lost connection, and to show in the preview how the overlay leaves and comes back. */
  forceHidden?: boolean;
}

const NO_LINES: LyricLine[] = [];

/** Whether the overlay shows now. Works like `place` in obs.html. */
function useSongPopup(song: string, visible: boolean, changeMs: number): boolean {
  const popup = useMemo(() => createSongPopup(changeMs), [changeMs]);
  const [shown, setShown] = useState(false);
  useEffect(() => {
    const left = popup(song, visible, performance.now());
    setShown(left > 0);
    if (left <= 0 || left === Infinity) return;
    const timer = window.setTimeout(() => setShown(false), left);
    return () => window.clearTimeout(timer);
  }, [popup, song, visible]);
  return visible && (!changeMs || shown);
}

/** Shown in the preview for songs without timed lyrics, so the place of the lyrics can still be seen. */
const SAMPLE_LINES = ["The lyrics show up here", "And the next line comes after that"];

/** Follows the song's lyrics, like an open lyrics view does. Without it the preview would only show a line someone saw elsewhere. */
function PreviewLyrics({ lines }: { lines: LyricLine[] }) {
  const durationMs = usePlayerStore((s) => s.track?.durationMs ?? 0);
  const timeline = useMemo(() => buildTimeline(lines, durationMs), [lines, durationMs]);
  useLyricClock(timeline, lines, useRef(null));
  return null;
}

const FONT_STACKS: Record<ObsFont, string> = {
  system: 'system-ui, -apple-system, "Segoe UI", Roboto, sans-serif',
  mono: 'ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace',
  serif: 'Georgia, "Times New Roman", Cambria, serif',
  display: '"Trebuchet MS", "Segoe UI", system-ui, sans-serif',
};

/** The same as in obs.html. The app's own classes change with Glint's theme, which the overlay doesn't have. */
const COVER_RADIUS: Record<CoverShape, string> = { rounded: "16px", square: "4px", squircle: "28%", circle: "999px", vinyl: "999px" };

const SURFACE_TRANSITION =
  "background 280ms var(--ease-out), border-color 280ms var(--ease-out), border-radius 280ms var(--ease-out), box-shadow 280ms var(--ease-out), color 240ms var(--ease-out), transform 280ms var(--ease-out)";

export function ObsWidgetRenderer({
  layout,
  theme = "glass",
  font = "system",
  animation = "slide-up",
  autoHide,
  changeMs = 0,
  showLyrics,
  showEq,
  showProgress,
  showAlbum = false,
  showTimestamps = false,
  showCover = true,
  flip = false,
  glow = true,
  scale = 1,
  opacity = 0.84,
  radius = 20,
  accentOverride = "",
  pulse = false,
  align,
  preview = false,
  forceVisible = false,
  forceHidden = false,
}: ObsWidgetRendererProps) {
  const track = usePlayerStore((s) => s.track);
  const isPlaying = usePlayerStore((s) => s.isPlaying);
  const progressMs = usePlayerStore((s) => s.progressMs);
  const liveLyric = usePlayerStore((s) => s.currentLyric);
  const liveNext = usePlayerStore((s) => s.nextLyric);
  const needsLines = preview && (layout === "lyrics-bar" || (showLyrics && layout !== "compact"));
  const { data: original, isLoading } = useLyrics(track, needsLines && Boolean(track));
  const { lyrics } = useRomanized(original);
  const lines = lyrics?.syncedLines ?? NO_LINES;
  const sample = needsLines && !isLoading && lines.length === 0;
  const [currentLyric, nextLyric] = sample ? SAMPLE_LINES : [liveLyric, liveNext];
  const coverShape = useAppStore((s) => s.coverShape);
  const animateWidgetLyrics = useAppStore((s) => s.animateWidgetLyrics);
  const activeAccentHex = useAppStore((s) => s.activeAccentHex);

  const popupVisible = useSongPopup(
    track ? `${track.title}\n${track.artist}` : "",
    Boolean(track && (!autoHide || isPlaying)),
    changeMs
  );
  const visible = !forceHidden && (forceVisible || popupVisible);
  const title = track?.title ?? "Blinding Lights";
  const artist = track?.artist ?? "The Weeknd";
  const album = track ? track.album : "After Hours";
  const coverUrl = track?.coverUrl ?? null;
  // Radio has none
  const durationMs = track ? track.durationMs : 200_000;
  const byline = [artist, showAlbum && album].filter(Boolean).join(" · ");
  const pct = durationMs > 0 ? Math.min(100, (progressMs / durationMs) * 100) : 42;
  const accent =
    accentOverride && /^#[0-9a-fA-F]{6}$/.test(accentOverride)
      ? accentOverride
      : readableAccent(activeAccentHex, overlaySurface(theme, layout));

  const alignClass =
    align === "center" ? "justify-center" : align === "right" ? "justify-end" : "justify-start";

  const hiddenTransform =
    animation === "slide-left"
      ? "opacity-0 -translate-x-5"
      : animation === "pop"
      ? "opacity-0 scale-90"
      : animation === "fade"
      ? "opacity-0"
      : "opacity-0 translate-y-3 scale-95";

  // Minimal text has no surface, so it's white with every theme
  const isLight = theme === "light" && layout !== "minimal";
  const surfaceStyle: CSSProperties = {
    ...overlaySurfaceStyle({ layout, theme, opacity, radius, accent, glow }),
    transition: SURFACE_TRANSITION,
  };

  const mutedText = isLight ? "rgba(17,19,24,0.68)" : "rgba(255,255,255,0.7)";
  const trackBg = isLight ? "rgba(17,19,24,0.14)" : "rgba(255,255,255,0.16)";
  const accentVars = {
    "--primary": accent,
    // The words that are being sung use the page's text color
    "--foreground": isLight ? "#111318" : "#ffffff",
    fontFamily: FONT_STACKS[font],
    zoom: scale,
  } as CSSProperties;

  const renderCover = (sizeClass: string, isVinyl = false) => {
    if (!showCover) return null;
    const spin = isVinyl || coverShape === "vinyl";
    return (
      <div
        className={cn(
          "relative shrink-0 overflow-hidden bg-white/10 flex items-center justify-center shadow-md",
          sizeClass,
          isVinyl
            ? "rounded-full border-[5px] border-zinc-950 ring-2 ring-white/20 animate-vinyl"
            : spin && "ring-2 ring-white/20 animate-vinyl"
        )}
        style={{
          ...(!isVinyl && { borderRadius: COVER_RADIUS[coverShape] }),
          ...(spin && { animationPlayState: isPlaying || forceVisible ? "running" : "paused" }),
        }}
      >
        {coverUrl ? (
          <img src={coverUrl} alt="" className="h-full w-full object-cover" />
        ) : (
          <span className="text-xl opacity-60">♪</span>
        )}
        {isVinyl && (
          <>
            <span
              aria-hidden
              className="pointer-events-none absolute inset-0 rounded-full"
              style={{
                backgroundImage:
                  "repeating-radial-gradient(circle at center, transparent 0px, transparent 2px, rgba(0,0,0,0.28) 2px, rgba(255,255,255,0.08) 3px)",
              }}
            />
            <span className="pointer-events-none absolute h-3 w-3 rounded-full bg-zinc-950 ring-1 ring-white/35" />
          </>
        )}
      </div>
    );
  };

  const renderProgressBlock = () => {
    if (!showProgress) return null;
    return (
      <div className="mt-1.5 space-y-1">
        {durationMs > 0 && (
          <div className="h-1 w-full overflow-hidden rounded-full" style={{ background: trackBg }}>
            <div
              className="h-full rounded-full transition-[width] duration-300"
              style={{ width: `${pct}%`, background: accent }}
            />
          </div>
        )}
        {showTimestamps && (
          <div className="flex justify-between text-xs tabular-nums" style={{ color: mutedText }}>
            <span>{formatDuration(track ? progressMs : 84_000)}</span>
            {durationMs > 0 && <span>{formatDuration(durationMs)}</span>}
          </div>
        )}
      </div>
    );
  };

  return (
    <div className={cn("flex w-full items-center p-4", alignClass)}>
      {needsLines && lines.length > 0 && layout !== "lyrics-bar" && <PreviewLyrics lines={lines} />}
      <div
        className={cn(
          "transition-all duration-500 ease-out origin-left",
          align === "center" && "origin-center",
          align === "right" && "origin-right",
          pulse && visible && "animate-obs-pulse",
          !visible && cn(hiddenTransform, "pointer-events-none")
        )}
        style={accentVars}
      >
        <div key={layout} className="widget-switch-anim">
        {layout === "lyrics-bar" ? (
          <div
            className="flex w-[660px] max-w-full flex-col gap-1 px-6 py-4"
            style={surfaceStyle}
          >
            <div className="flex h-4 items-center gap-2 text-xs overflow-hidden" style={{ color: mutedText }}>
              {showEq && <EqualizerBars playing={isPlaying || forceVisible} bars={3} className="h-3 shrink-0" />}
              <span className="truncate">
                {title}{byline && ` · ${byline}`}
              </span>
            </div>
            <div className="h-9 overflow-hidden flex items-center">
              <SingleLineKaraoke
                animate={animateWidgetLyrics}
                fallbackText={currentLyric || "♪"}
                className="text-2xl font-extrabold tracking-tight drop-shadow justify-start truncate"
              />
            </div>
            <p className="h-5 leading-5 text-sm font-medium truncate" style={{ color: mutedText }}>
              {nextLyric || "\u00A0"}
            </p>
            {renderProgressBlock()}
          </div>
        ) : layout === "ticker" ? (
          <div
            className={cn(
              "flex items-center gap-3 px-4 py-2.5 w-[600px] max-w-full",
              flip && "flex-row-reverse"
            )}
            style={surfaceStyle}
          >
            {renderCover("h-10 w-10")}
            {showEq && <EqualizerBars playing={isPlaying || forceVisible} bars={3} className="h-3 shrink-0" />}
            <div className="flex min-w-0 flex-1 items-baseline gap-2 overflow-hidden">
              <span className="shrink-0 max-w-[42%] truncate text-[15px] font-bold">{title}</span>
              <span className="shrink-0 max-w-[26%] truncate text-xs" style={{ color: mutedText }}>
                {artist && `— ${artist}`}
              </span>
              {showLyrics && (
                <span className="min-w-0 flex-1 truncate text-xs font-semibold" style={{ color: accent }}>
                  {currentLyric ? `· ${currentLyric}` : "\u00A0"}
                </span>
              )}
            </div>
            {showTimestamps && (
              <span className="shrink-0 text-xs tabular-nums" style={{ color: mutedText }}>
                {formatDuration(track ? progressMs : 84_000)}
              </span>
            )}
          </div>
        ) : layout === "poster" ? (
          <div className="flex w-[264px] flex-col gap-3 p-4" style={surfaceStyle}>
            {showCover && (
              <div className="relative aspect-square w-full overflow-hidden rounded-[14px] bg-white/10 shadow-lg">
                {coverUrl ? (
                  <img src={coverUrl} alt="" className="h-full w-full object-cover" />
                ) : (
                  <div className="flex h-full w-full items-center justify-center text-4xl opacity-60">♪</div>
                )}
              </div>
            )}
            <div className="min-w-0 space-y-0.5">
              <div className="flex items-center gap-2">
                {showEq && <EqualizerBars playing={isPlaying || forceVisible} bars={3} className="h-3 shrink-0" />}
                <p className="truncate text-base font-bold">{title}</p>
              </div>
              <p className="truncate text-xs" style={{ color: mutedText }}>
                {byline}
              </p>
              {showLyrics && (
                <p className="h-5 leading-5 truncate pt-0.5 text-xs font-semibold" style={{ color: accent }}>
                  {currentLyric || "\u00A0"}
                </p>
              )}
              {renderProgressBlock()}
            </div>
          </div>
        ) : layout === "minimal" ? (
          <div
            className={cn(
              "flex w-[500px] max-w-full items-center gap-4 px-2 py-1 text-white drop-shadow-[0_2px_10px_rgba(0,0,0,0.85)]",
              flip && "flex-row-reverse text-right"
            )}
          >
            {renderCover("h-16 w-16")}
            <div className="min-w-0 flex-1 space-y-0.5">
              <div className={cn("flex items-center gap-2", flip && "flex-row-reverse")}>
                {showEq && <EqualizerBars playing={isPlaying || forceVisible} bars={3} className="h-3.5 shrink-0" />}
                <p className="truncate text-xl font-extrabold tracking-tight">{title}</p>
              </div>
              <p className="truncate text-sm text-white/80">
                {byline}
              </p>
              {showLyrics && (
                <p className="h-5 leading-5 truncate text-sm font-bold" style={{ color: accent }}>
                  {currentLyric || "\u00A0"}
                </p>
              )}
              {renderProgressBlock()}
            </div>
          </div>
        ) : (
          <div
            className={cn(
              "flex items-center gap-4",
              flip && "flex-row-reverse text-right",
              layout === "compact"
                ? "py-2.5 pl-2.5 pr-5 w-[350px] max-w-full"
                : "p-3.5 pr-5 w-[500px] max-w-full"
            )}
            style={surfaceStyle}
          >
            {renderCover(layout === "compact" ? "h-11 w-11" : "h-[74px] w-[74px]", layout === "vinyl")}

            <div className="min-w-0 flex-1 space-y-0.5">
              <div className={cn("flex items-center gap-2", flip && "flex-row-reverse")}>
                {showEq && (
                  <EqualizerBars
                    playing={isPlaying || forceVisible}
                    bars={3}
                    className="h-3.5 shrink-0"
                  />
                )}
                <p className={cn("truncate font-bold", layout === "compact" ? "text-[15px]" : "text-lg")}>
                  {title}
                </p>
              </div>
              <p className="truncate text-[13px]" style={{ color: mutedText }}>
                {byline}
              </p>

              {showLyrics && layout !== "compact" && (
                <p className="h-5 leading-5 truncate text-[13px] font-semibold" style={{ color: accent }}>
                  {currentLyric || "\u00A0"}
                </p>
              )}

              {layout !== "compact" && renderProgressBlock()}
            </div>
          </div>
        )}
        </div>
      </div>
    </div>
  );
}
