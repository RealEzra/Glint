import { useLayoutEffect, useMemo, useRef } from "react";
import { EqualizerBars } from "@/components/shared/EqualizerBars";
import { PulsingDots } from "@/components/shared/PulsingDots";
import { SungWords } from "@/components/shared/SungWords";
import { useLyricClock } from "@/hooks/useLyricClock";
import { useLyrics } from "@/hooks/useLyrics";
import { useRomanized } from "@/hooks/useRomanized";
import { getLyricsAvailability } from "@/lib/lyrics/lyricsState";
import type { LyricLine } from "@/lib/lyrics/lrclib";
import { buildTimeline } from "@/lib/lyrics/timeline";
import { cn } from "@/lib/utils";
import { useAppStore } from "@/store/appStore";
import { usePlayerStore } from "@/store/playerStore";

const NO_LINES: LyricLine[] = [];

interface SingleLineKaraokeProps {
  animate?: boolean;
  /** Stays on one line. A longer line slides along as it's sung. */
  oneLine?: boolean;
  fallbackText?: string;
  className?: string;
}

export function SingleLineKaraoke({
  animate = true,
  oneLine = false,
  fallbackText,
  className,
}: SingleLineKaraokeProps) {
  const track = usePlayerStore((s) => s.track);
  const isPlaying = usePlayerStore((s) => s.isPlaying);
  const idleIndicator = useAppStore((s) => s.idleIndicator);

  const { data: original, isLoading } = useLyrics(track, Boolean(track));
  const { lyrics } = useRomanized(original);
  const lines = lyrics?.syncedLines ?? NO_LINES;
  const timeline = useMemo(() => buildTimeline(lines, track?.durationMs ?? 0), [lines, track?.durationMs]);

  const lineElRef = useRef<HTMLDivElement | null>(null);
  const activeIdx = useLyricClock(timeline, lines, lineElRef);

  // How far a long line has to slide for its end to show
  useLayoutEffect(() => {
    const line = lineElRef.current;
    if (!oneLine || !line) return;
    const measure = () => {
      const over = line.scrollWidth - line.clientWidth;
      line.style.setProperty("--line-shift", `${Math.max(0, over)}px`);
    };
    measure();
    const watcher = new ResizeObserver(measure);
    watcher.observe(line);
    return () => watcher.disconnect();
  }, [oneLine, activeIdx]);

  const active = timeline[activeIdx];
  if (active?.kind !== "lyric") {
    if (fallbackText) {
      return <span className={cn("leading-snug", className)}>{fallbackText}</span>;
    }
    const availability = getLyricsAvailability({ hasTrack: Boolean(track), isLoading, lyrics });
    if (availability === "loading") {
      return <PulsingDots label="Searching for lyrics" className={className} />;
    }
    if (availability === "missing" || availability === "instrumental") {
      return (
        <div className={cn("inline-flex items-center justify-center gap-2 py-0.5", className)}>
          <EqualizerBars playing={isPlaying} bars={5} className="h-4 shrink-0" />
          <span className="truncate opacity-75">
            {availability === "instrumental" ? "Instrumental" : "No lyrics found"}
          </span>
        </div>
      );
    }
    if (idleIndicator === "eq") {
      return (
        <div className={cn("inline-flex items-center justify-center py-0.5 text-primary", className)}>
          <EqualizerBars playing={isPlaying} bars={5} className="h-4" />
        </div>
      );
    }
    return <PulsingDots prints label="Instrumental" animate={isPlaying} className={className} />;
  }

  if (!animate) {
    return (
      <span key={active.timeMs} className={cn("animate-lyric-in block leading-snug", oneLine ? "truncate" : "break-words", className)}>
        {active.text}
      </span>
    );
  }

  const sungWords = <SungWords item={active} playing={isPlaying} calm />;

  if (oneLine) {
    return (
      <div ref={lineElRef} key={active.timeMs} className={cn("animate-lyric-in overflow-hidden py-1 leading-snug whitespace-nowrap", className)}>
        <span className="one-line-lyric inline-flex items-baseline gap-x-[0.28em]">{sungWords}</span>
      </div>
    );
  }

  return (
    <div
      ref={lineElRef}
      key={active.timeMs}
      className={cn(
        "animate-lyric-in inline-flex flex-wrap items-baseline justify-center gap-x-[0.28em] gap-y-0.5 py-1 leading-snug break-words",
        className
      )}
    >
      {sungWords}
    </div>
  );
}
