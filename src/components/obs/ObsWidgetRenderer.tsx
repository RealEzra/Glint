import type { CSSProperties } from "react";
import { EqualizerBars } from "@/components/shared/EqualizerBars";
import { SingleLineKaraoke } from "@/components/shared/SingleLineKaraoke";
import { getCoverShapeClass } from "@/lib/coverShape";
import { cn, formatDuration } from "@/lib/utils";
import {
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
  align: ObsAlign;
  forceVisible?: boolean;
}

const FONT_STACKS: Record<ObsFont, string> = {
  system: 'system-ui, -apple-system, "Segoe UI", Roboto, sans-serif',
  mono: 'ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace',
  serif: 'Georgia, "Times New Roman", Cambria, serif',
  display: '"Trebuchet MS", "Segoe UI", system-ui, sans-serif',
};

function getThemeSurfaceStyle(
  theme: ObsTheme,
  opacity: number,
  radius: number,
  accent: string,
  glow: boolean
): { style: CSSProperties; isLight: boolean } {
  const a = Math.max(0, Math.min(1, opacity));
  const glowShadow = glow ? `, 0 0 28px ${accent}38` : "";

  switch (theme) {
    case "light":
      return {
        isLight: true,
        style: {
          background: `linear-gradient(135deg, rgba(255,255,255,${(a * 0.94).toFixed(2)}), rgba(242,244,248,${(a * 0.86).toFixed(2)}))`,
          border: "1px solid rgba(15,23,42,0.14)",
          borderRadius: `${radius}px`,
          color: "#111318",
          boxShadow: `0 14px 36px rgba(15,23,42,0.18)${glowShadow}`,
        },
      };
    case "material":
      return {
        isLight: false,
        style: {
          background: `rgba(24, 28, 26, ${a.toFixed(2)})`,
          border: `1px solid ${accent}44`,
          borderRadius: `${Math.max(radius, 22)}px`,
          color: "#f4f7f5",
          boxShadow: `0 12px 32px rgba(0,0,0,0.42), inset 0 0 0 999px ${accent}16${glowShadow}`,
        },
      };
    case "liquid":
      return {
        isLight: false,
        style: {
          background: `linear-gradient(145deg, rgba(255,255,255,${(a * 0.28).toFixed(2)}), rgba(255,255,255,${(a * 0.1).toFixed(2)}))`,
          backdropFilter: "blur(22px) saturate(180%)",
          WebkitBackdropFilter: "blur(22px) saturate(180%)",
          border: "1px solid rgba(255,255,255,0.38)",
          borderRadius: `${Math.max(radius, 24)}px`,
          color: "#ffffff",
          boxShadow: `0 16px 40px rgba(0,0,0,0.36), inset 0 1.5px 1px rgba(255,255,255,0.55)${glowShadow}`,
        },
      };
    case "hardware":
      return {
        isLight: false,
        style: {
          background: `rgba(26, 28, 32, ${Math.min(1, a + 0.08).toFixed(2)})`,
          border: "1px solid rgba(255,255,255,0.16)",
          borderRadius: `${Math.min(radius, 10)}px`,
          color: "#efeee9",
          boxShadow: `0 3px 0 rgba(0,0,0,0.5), inset 0 1px 0 rgba(255,255,255,0.09)${glowShadow}`,
        },
      };
    case "brutalist":
      return {
        isLight: false,
        style: {
          background: `rgba(20, 20, 24, ${Math.min(1, a + 0.12).toFixed(2)})`,
          border: "2.5px solid #f4f1e6",
          borderRadius: `${Math.min(radius, 10)}px`,
          color: "#f7f5ee",
          boxShadow: `5px 5px 0 ${accent}`,
        },
      };
    case "hifi":
      return {
        isLight: false,
        style: {
          background: `repeating-linear-gradient(0deg, rgba(255,255,255,0.02) 0px, rgba(255,255,255,0.02) 1px, transparent 1px, transparent 3px), linear-gradient(180deg, rgba(22,26,32,${Math.min(1, a + 0.08).toFixed(2)}), rgba(10,12,16,${Math.min(1, a + 0.12).toFixed(2)}))`,
          border: `1px solid ${accent}66`,
          borderRadius: `${Math.min(radius, 8)}px`,
          color: "#e6f5ee",
          boxShadow: `0 12px 30px rgba(0,0,0,0.65), 0 0 22px ${accent}33`,
        },
      };
    case "swiss":
      return {
        isLight: false,
        style: {
          background: `rgba(8, 8, 10, ${Math.min(1, a + 0.08).toFixed(2)})`,
          border: "1px solid rgba(255,255,255,0.22)",
          borderRadius: `${Math.min(radius, 4)}px`,
          color: "#fafafa",
          boxShadow: glow ? `0 0 24px ${accent}30` : "none",
        },
      };
    case "glass":
    default:
      return {
        isLight: false,
        style: {
          background: `linear-gradient(135deg, rgba(22,22,30,${a.toFixed(2)}), rgba(12,12,18,${(a * 0.82).toFixed(2)}))`,
          backdropFilter: "blur(20px) saturate(160%)",
          WebkitBackdropFilter: "blur(20px) saturate(160%)",
          border: "1px solid rgba(255,255,255,0.16)",
          borderRadius: `${radius}px`,
          color: "#ffffff",
          boxShadow: `0 14px 36px rgba(0,0,0,0.45)${glowShadow}`,
        },
      };
  }
}

export function ObsWidgetRenderer({
  layout,
  theme = "glass",
  font = "system",
  animation = "slide-up",
  autoHide,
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
  const activeAccentHex = useAppStore((s) => s.activeAccentHex);

  const visible = forceVisible || Boolean(track && (!autoHide || isPlaying));
  const title = track?.title ?? "Blinding Lights";
  const artist = track?.artist ?? "The Weeknd";
  const album = track?.album || "After Hours";
  const coverUrl = track?.coverUrl ?? null;
  const durationMs = track?.durationMs || 200_000;
  const pct = durationMs > 0 ? Math.min(100, (progressMs / durationMs) * 100) : 42;
  const accent =
    accentOverride && /^#[0-9a-fA-F]{6}$/.test(accentOverride)
      ? accentOverride
      : activeAccentHex || "#1db954";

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

  const effectiveTheme: ObsTheme =
    layout === "material-card" && theme === "glass" ? "material" : theme;
  const { style: surfaceStyle, isLight } = getThemeSurfaceStyle(
    effectiveTheme,
    opacity,
    layout === "compact" || layout === "ticker" ? Math.max(radius, 28) : radius,
    accent,
    glow
  );

  const mutedText = isLight ? "rgba(17,19,24,0.68)" : "rgba(255,255,255,0.7)";
  const trackBg = isLight ? "rgba(17,19,24,0.14)" : "rgba(255,255,255,0.16)";
  const accentVars = {
    "--primary": accent,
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
            : getCoverShapeClass(coverShape, isPlaying || forceVisible)
        )}
        style={
          spin
            ? { animationPlayState: isPlaying || forceVisible ? "running" : "paused" }
            : undefined
        }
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
        <div className="h-1 w-full overflow-hidden rounded-full" style={{ background: trackBg }}>
          <div
            className="h-full rounded-full transition-[width] duration-300"
            style={{ width: `${pct}%`, background: accent }}
          />
        </div>
        {showTimestamps && (
          <div className="flex justify-between text-[10px] tabular-nums" style={{ color: mutedText }}>
            <span>{formatDuration(track ? progressMs : 84_000)}</span>
            <span>{formatDuration(durationMs)}</span>
          </div>
        )}
      </div>
    );
  };

  return (
    <div className={cn("flex w-full items-center p-4", alignClass)}>
      <div
        className={cn(
          "transition-all duration-500 ease-out origin-left",
          align === "center" && "origin-center",
          align === "right" && "origin-right",
          !visible && cn(hiddenTransform, "pointer-events-none")
        )}
        style={accentVars}
      >
        {layout === "lyrics-bar" ? (
          <div
            className="flex w-[660px] max-w-full flex-col gap-1 px-6 py-4"
            style={surfaceStyle}
          >
            <div className="flex h-4 items-center gap-2 text-xs overflow-hidden" style={{ color: mutedText }}>
              {showEq && <EqualizerBars playing={isPlaying || forceVisible} bars={3} className="h-3 shrink-0" />}
              <span className="truncate">
                {title} · {artist}
                {showAlbum && album ? ` — ${album}` : ""}
              </span>
            </div>
            <div className="h-9 overflow-hidden flex items-center">
              <SingleLineKaraoke
                animate={animateWidgetLyrics}
                fallbackText={currentLyric || "I said, ooh, I'm blinded by the lights"}
                className="text-2xl font-extrabold tracking-tight drop-shadow justify-start truncate"
              />
            </div>
            <p className="h-5 leading-5 text-sm font-medium truncate" style={{ color: mutedText }}>
              {nextLyric || (!currentLyric ? "No, I can't sleep until I feel your touch" : "\u00A0")}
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
                — {artist}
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
              <div className="relative aspect-square w-full overflow-hidden rounded-xl bg-white/10 shadow-lg">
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
                {artist}
              </p>
              {showAlbum && album && (
                <p className="truncate text-[11px] opacity-65">{album}</p>
              )}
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
                {artist}
                {showAlbum && album ? ` · ${album}` : ""}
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
                {artist}
                {showAlbum && album ? ` · ${album}` : ""}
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
  );
}
