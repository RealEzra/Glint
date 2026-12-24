import { type CSSProperties, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { EqualizerBars } from "@/components/shared/EqualizerBars";
import { PulsingDots } from "@/components/shared/PulsingDots";
import { useLyrics } from "@/hooks/useLyrics";
import { useRomanized } from "@/hooks/useRomanized";
import { getLyricsAvailability } from "@/lib/lyrics/lyricsState";
import { cn } from "@/lib/utils";
import { useAppStore } from "@/store/appStore";
import { usePlayerStore } from "@/store/playerStore";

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
  const progressMs = usePlayerStore((s) => s.progressMs);
  const progressUpdatedAt = usePlayerStore((s) => s.progressUpdatedAt);
  const speed = usePlayerStore((s) => s.speed);
  const authoritativeSyncAt = usePlayerStore((s) => s.authoritativeSyncAt);
  const volumePercent = usePlayerStore((s) => s.volumePercent);
  const setLiveLyrics = usePlayerStore((s) => s.setLiveLyrics);
  const lyricsOffsetMs = useAppStore((s) => s.lyricsOffsetMs);
  const idleIndicator = useAppStore((s) => s.idleIndicator);

  const { data: original, isLoading } = useLyrics(track, Boolean(track));
  const { lyrics } = useRomanized(original);
  const lines = useMemo(() => lyrics?.syncedLines ?? [], [lyrics?.syncedLines]);

  const [activeIdx, setActiveIdx] = useState(-1);
  const lineElRef = useRef<HTMLDivElement | null>(null);
  const activeIdxRef = useRef(-1);
  const visualMsRef = useRef(progressMs);
  const lastFrameRef = useRef(performance.now());
  const prevTrackIdRef = useRef<string | undefined>(track?.id);
  const prevAuthSyncRef = useRef(authoritativeSyncAt);

  useEffect(() => {
    const trackChanged = prevTrackIdRef.current !== track?.id;
    prevTrackIdRef.current = track?.id;

    const authSynced = prevAuthSyncRef.current !== authoritativeSyncAt;
    prevAuthSyncRef.current = authoritativeSyncAt;

    const exactMs = isPlaying
      ? Math.min(
          track?.durationMs ?? 600_000,
          progressMs + Math.max(0, Math.min(1500, Date.now() - progressUpdatedAt)) * speed
        )
      : progressMs;

    if (trackChanged) {
      visualMsRef.current = exactMs;
      activeIdxRef.current = -1;
      setActiveIdx(-1);
      return;
    }

    const drift = exactMs - visualMsRef.current;
    if (!isPlaying || (authSynced && Math.abs(drift) > 250) || Math.abs(drift) > 1200) {
      visualMsRef.current = exactMs;
    }
  }, [progressMs, progressUpdatedAt, speed, authoritativeSyncAt, isPlaying, track?.id, track?.durationMs]);

  useEffect(() => {
    if (lines.length === 0) {
      if (activeIdxRef.current !== -1) {
        activeIdxRef.current = -1;
        setActiveIdx(-1);
      }
      return;
    }

    const maxMs = track?.durationMs ?? 600_000;
    lastFrameRef.current = performance.now();
    let rafId = 0;
    let cancelled = false;

    const step = (now: number) => {
      if (cancelled) return;
      const dt = now - lastFrameRef.current;
      lastFrameRef.current = now;

      if (isPlaying && dt > 0 && dt < 250) {
        visualMsRef.current = Math.min(visualMsRef.current + dt * speed, maxMs);
      }

      const current = visualMsRef.current + lyricsOffsetMs;
      let idx = -1;
      for (let i = 0; i < lines.length; i++) {
        if (lines[i].timeMs <= current) idx = i;
        else break;
      }

      if (idx !== activeIdxRef.current) {
        activeIdxRef.current = idx;
        setActiveIdx(idx);
        if (idx >= 0) {
          setLiveLyrics(lines[idx].text, lines[idx + 1]?.text ?? "");
        }
      }

      if (animate && idx >= 0 && lineElRef.current && lines[idx]) {
        const start = lines[idx].timeMs;
        const nextStart = idx + 1 < lines.length ? lines[idx + 1].timeMs : maxMs;
        const span = Math.max(400, Math.min(nextStart - start, 7500));
        const pct = Math.max(0, Math.min(1, (current - start) / span));
        lineElRef.current.style.setProperty("--line-progress", pct.toFixed(4));
      }

      if (isPlaying && !cancelled) {
        rafId = window.requestAnimationFrame(step);
      }
    };

    step(performance.now());
    return () => {
      cancelled = true;
      if (rafId) window.cancelAnimationFrame(rafId);
    };
  }, [lines, isPlaying, animate, track?.durationMs, lyricsOffsetMs, setLiveLyrics]);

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

  const activeLine = activeIdx >= 0 ? lines[activeIdx] : null;
  const rawText = activeLine?.text?.trim() || "";
  const isInstrumentalOrEmpty = !rawText || rawText === "♪";

  if (isInstrumentalOrEmpty) {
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
    return <PulsingDots label="Instrumental" animate={isPlaying} className={className} />;
  }

  if (!animate) {
    return (
      <span key={rawText} className={cn("animate-lyric-in block leading-snug", oneLine ? "truncate" : "break-words", className)}>
        {rawText}
      </span>
    );
  }

  const words = rawText.split(" ");
  const volNorm = Math.max(0, Math.min(1, volumePercent / 100));
  const volFactor = volumePercent === 0 ? 0.1 : 0.22 + Math.pow(volNorm, 1.3) * 1.1;

  const weights = words.map((w) => Math.max(1.5, w.replace(/[^a-zA-Z0-9]/g, "").length + 1.2));
  const totalWeight = weights.reduce((a, b) => a + b, 0);
  let acc = 0;

  const sungWords = words.map((word, idx) => {
        const wStart = acc / totalWeight;
        const wSpan = weights[idx] / totalWeight;
        acc += weights[idx];
        return (
          <span
            key={idx}
            className="karaoke-word inline-block"
            style={
              {
                "--w-start": wStart.toFixed(4),
                "--w-span": wSpan.toFixed(4),
                "--w-energy": volFactor.toFixed(2),
                "--w-stretch": (volFactor * 0.72).toFixed(2),
              } as CSSProperties
            }
          >
            {word}
          </span>
        );
      });

  if (oneLine) {
    return (
      <div ref={lineElRef} key={activeLine?.timeMs} className={cn("animate-lyric-in overflow-hidden py-1 leading-snug whitespace-nowrap", className)}>
        <span className="one-line-lyric inline-flex items-baseline gap-x-[0.28em]">{sungWords}</span>
      </div>
    );
  }

  return (
    <div
      ref={lineElRef}
      key={activeLine?.timeMs}
      className={cn(
        "animate-lyric-in inline-flex flex-wrap items-baseline justify-center gap-x-[0.28em] gap-y-0.5 py-1 leading-snug break-words",
        className
      )}
    >
      {sungWords}
    </div>
  );
}
