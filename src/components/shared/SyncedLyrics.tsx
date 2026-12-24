import { type CSSProperties, useEffect, useMemo, useRef, useState } from "react";
import { Mic2, Music2, PencilLine, RefreshCw } from "lucide-react";
import { PulsingDots } from "@/components/shared/PulsingDots";
import { Button } from "@/components/ui/button";
import { useLyrics } from "@/hooks/useLyrics";
import { useRomanized } from "@/hooks/useRomanized";
import { canReadSongFiles, lyricsFileHint } from "@/lib/local/songFile";
import { lyricsSourceName } from "@/lib/lyrics/localLyrics";
import type { LyricLine } from "@/lib/lyrics/lrclib";
import { cn } from "@/lib/utils";
import { useAppStore } from "@/store/appStore";
import { usePlayerStore } from "@/store/playerStore";

/** How long to leave the lyrics alone after someone scrolls them. */
const SCROLL_PAUSE_MS = 4000;

interface SyncedLyricsProps {
  compact?: boolean;
  className?: string;
  /** Opens the way to find or add lyrics. */
  onEdit?: () => void;
}

interface TimelineItem {
  kind: "lyric" | "interlude";
  timeMs: number;
  endMs: number;
  text: string;
}

function buildLyricTimeline(rawLines: LyricLine[], durationMs: number): TimelineItem[] {
  if (rawLines.length === 0) return [];
  const items: TimelineItem[] = [];

  const pushInterlude = (timeMs: number, endMs: number) => {
    if (endMs <= timeMs) return;
    const prev = items[items.length - 1];
    if (prev && prev.kind === "interlude") {
      prev.endMs = Math.max(prev.endMs, endMs);
    } else {
      items.push({ kind: "interlude", timeMs, endMs, text: "..." });
    }
  };

  if (rawLines[0].timeMs >= 4000) {
    pushInterlude(0, rawLines[0].timeMs);
  }

  for (let i = 0; i < rawLines.length; i++) {
    const line = rawLines[i];
    const nextTime = i + 1 < rawLines.length ? rawLines[i + 1].timeMs : durationMs;
    const gap = Math.max(0, nextTime - line.timeMs);

    if (!line.text || line.text === "♪") {
      if (gap >= 1200) pushInterlude(line.timeMs, nextTime);
      continue;
    }

    if (gap >= 10_000) {
      const estimatedSingMs = Math.min(
        gap - 4500,
        Math.max(3500, Math.min(7200, line.text.length * 110 + 1800))
      );
      const lyricEnd = line.timeMs + estimatedSingMs;
      items.push({ kind: "lyric", timeMs: line.timeMs, endMs: lyricEnd, text: line.text });
      pushInterlude(lyricEnd, nextTime);
    } else {
      const breathMs = Math.min(200, Math.round(gap * 0.06));
      const maxNaturalMs = Math.max(2600, line.text.length * 145 + 1600);
      items.push({
        kind: "lyric",
        timeMs: line.timeMs,
        endMs: Math.max(line.timeMs + 500, Math.min(nextTime - breathMs, line.timeMs + maxNaturalMs)),
        text: line.text,
      });
    }
  }

  return items;
}

export function SyncedLyrics({ compact = false, className, onEdit }: SyncedLyricsProps) {
  const track = usePlayerStore((s) => s.track);
  const isPlaying = usePlayerStore((s) => s.isPlaying);
  const progressMs = usePlayerStore((s) => s.progressMs);
  const progressUpdatedAt = usePlayerStore((s) => s.progressUpdatedAt);
  const speed = usePlayerStore((s) => s.speed);
  const authoritativeSyncAt = usePlayerStore((s) => s.authoritativeSyncAt);
  const volumePercent = usePlayerStore((s) => s.volumePercent);
  const seek = usePlayerStore((s) => s.seek);
  const setLiveLyrics = usePlayerStore((s) => s.setLiveLyrics);
  const ownFile = usePlayerStore((s) => s.localActive) && canReadSongFiles();

  const lyricsSize = useAppStore((s) => s.lyricsSize);
  const lyricsOffsetMs = useAppStore((s) => s.lyricsOffsetMs);
  const showKaraokeInterludes = useAppStore((s) => s.showKaraokeInterludes);

  const volNorm = Math.max(0, Math.min(1, volumePercent / 100));
  // Steep curve so volume strongly drives the active cursor word without altering the whole line
  const volumeFactor = volumePercent === 0 ? 0.08 : 0.18 + Math.pow(volNorm, 1.35) * 1.65;
  const { data: original, isLoading, isError, isHidden, retry } = useLyrics(track, Boolean(track));
  const { lyrics, below } = useRomanized(original);

  const timeline = useMemo(() => {
    const raw = lyrics?.syncedLines ?? [];
    if (!showKaraokeInterludes) {
      return raw.map((line, i) => ({
        kind: "lyric" as const,
        timeMs: line.timeMs,
        endMs:
          i + 1 < raw.length
            ? raw[i + 1].timeMs
            : Math.min(track?.durationMs ?? 600_000, line.timeMs + 6000),
        text: line.text,
      }));
    }
    return buildLyricTimeline(raw, track?.durationMs ?? 600_000);
  }, [lyrics?.syncedLines, track?.durationMs, showKaraokeInterludes]);

  const lyricSizeClass =
    lyricsSize === "sm"
      ? compact ? "text-sm sm:text-[15px]" : "text-xl sm:text-2xl"
      : lyricsSize === "lg"
      ? compact ? "text-lg sm:text-xl" : "text-3xl sm:text-5xl"
      : compact ? "text-[15px] sm:text-base" : "text-2xl sm:text-4xl";

  const [activeIndex, setActiveIndex] = useState(-1);
  const activeItemRef = useRef<HTMLElement | null>(null);
  const activeIndexRef = useRef(-1);
  const visualMsRef = useRef(progressMs);
  const lastFrameRef = useRef<number>(performance.now());
  const prevTrackIdRef = useRef<string | undefined>(track?.id);
  const prevAuthSyncRef = useRef<number>(authoritativeSyncAt);

  useEffect(() => {
    const trackChanged = prevTrackIdRef.current !== track?.id;
    prevTrackIdRef.current = track?.id;

    const authSynced = prevAuthSyncRef.current !== authoritativeSyncAt;
    prevAuthSyncRef.current = authoritativeSyncAt;

    // Compensate for any ms elapsed since progressMs was recorded
    const exactProgressMs = isPlaying
      ? Math.min(
          track?.durationMs ?? 600_000,
          progressMs + Math.max(0, Math.min(1500, Date.now() - progressUpdatedAt)) * speed
        )
      : progressMs;

    if (trackChanged) {
      visualMsRef.current = exactProgressMs;
      activeIndexRef.current = -1;
      setActiveIndex(-1);
      setLiveLyrics("", "");
      return;
    }

    const drift = exactProgressMs - visualMsRef.current;
    // Snap on pause, genuine authoritative seek/sync (>250ms), or large drift (>1200ms)
    if (!isPlaying || (authSynced && Math.abs(drift) > 250) || Math.abs(drift) > 1200) {
      visualMsRef.current = exactProgressMs;
      const idx = activeIndexRef.current;
      if (idx >= 0 && activeItemRef.current && timeline[idx]) {
        const item = timeline[idx];
        const span = Math.max(350, item.endMs - item.timeMs);
        const pct = Math.max(0, Math.min(1, (visualMsRef.current + lyricsOffsetMs - item.timeMs) / span));
        activeItemRef.current.style.setProperty("--line-progress", pct.toFixed(4));
      }
    }
  }, [progressMs, progressUpdatedAt, speed, authoritativeSyncAt, isPlaying, track?.id, track?.durationMs, timeline, lyricsOffsetMs, setLiveLyrics]);

  useEffect(() => {
    if (timeline.length === 0) {
      if (activeIndexRef.current !== -1) {
        activeIndexRef.current = -1;
        setActiveIndex(-1);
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
      for (let i = 0; i < timeline.length; i++) {
        if (timeline[i].timeMs <= current) idx = i;
        else break;
      }

      if (idx !== activeIndexRef.current) {
        activeIndexRef.current = idx;
        setActiveIndex(idx);
        if (idx >= 0) {
          const activeItem = timeline[idx];
          const nextLyricItem = timeline.slice(idx + 1).find((t) => t.kind === "lyric");
          setLiveLyrics(
            activeItem.kind === "lyric" ? activeItem.text : "•••",
            nextLyricItem?.text ?? ""
          );
          if (activeItem.kind === "lyric") {
            const cadenceMs = Math.max(800, Math.min(activeItem.endMs - activeItem.timeMs, 6000));
            window.dispatchEvent(new CustomEvent("glint:lyric-pulse", { detail: { cadenceMs } }));
          }
        }
      }

      if (idx >= 0 && activeItemRef.current && timeline[idx]) {
        const item = timeline[idx];
        const span = Math.max(350, item.endMs - item.timeMs);
        const pct = Math.max(0, Math.min(1, (current - item.timeMs) / span));
        activeItemRef.current.style.setProperty("--line-progress", pct.toFixed(4));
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
  }, [timeline, isPlaying, track?.durationMs, lyricsOffsetMs, setLiveLyrics]);

  // Scroll only the panel the lyrics are in. scrollIntoView would move the page around it too.
  const listRef = useRef<HTMLDivElement | null>(null);
  const scrolledByHandAt = useRef(-Infinity);
  const hasTimeline = timeline.length > 0;

  useEffect(() => {
    const item = activeItemRef.current;
    const scroller = item?.closest<HTMLElement>("[data-radix-scroll-area-viewport]");
    if (activeIndex < 0 || !item || !scroller) return;
    if (performance.now() - scrolledByHandAt.current < SCROLL_PAUSE_MS) return;
    const box = scroller.getBoundingClientRect();
    const line = item.getBoundingClientRect();
    scroller.scrollTo({
      top: scroller.scrollTop + line.top - box.top - (box.height - line.height) / 2,
      behavior: document.documentElement.dataset.reduceMotion === "true" ? "auto" : "smooth",
    });
  }, [activeIndex, track?.id]);

  useEffect(() => {
    const area = listRef.current?.closest<HTMLElement>("[data-radix-scroll-area-viewport]")?.parentElement;
    if (!area) return;
    const pause = () => {
      scrolledByHandAt.current = performance.now();
    };
    // The scrollbar sits beside the viewport and doesn't send wheel or touch events
    const onPointerDown = (e: PointerEvent) => {
      if (!(e.target as HTMLElement).closest("[data-radix-scroll-area-viewport]")) pause();
    };
    area.addEventListener("wheel", pause, { passive: true });
    area.addEventListener("touchmove", pause, { passive: true });
    area.addEventListener("pointerdown", onPointerDown);
    return () => {
      area.removeEventListener("wheel", pause);
      area.removeEventListener("touchmove", pause);
      area.removeEventListener("pointerdown", onPointerDown);
    };
  }, [hasTimeline]);

  if (!track) {
    return (
      <div className={cn("flex flex-col items-center justify-center gap-3 py-16 text-center text-muted-foreground", className)}>
        <Mic2 className="h-10 w-10 opacity-40" />
        <p className="text-sm">Play a track to see karaoke lyrics.</p>
      </div>
    );
  }

  if (isLoading) {
    return (
      <div className={cn("flex flex-col items-center justify-center gap-3 py-16 text-muted-foreground", className)}>
        <PulsingDots label="Searching for lyrics" className="text-primary" />
        <p className="text-xs">Searching lyrics for {track.title}...</p>
      </div>
    );
  }

  if (isError) {
    return (
      <div className={cn("flex flex-col items-center justify-center gap-2 py-16 text-center text-muted-foreground", className)}>
        <Mic2 className="h-9 w-9 opacity-40" />
        <p className="text-sm font-medium text-foreground/80">Couldn’t look up lyrics</p>
        <p className="text-xs max-w-xs">LRCLIB can’t be reached right now.</p>
        <Button variant="outline" size="sm" className="mt-2" onClick={retry}><RefreshCw /> Try again</Button>
      </div>
    );
  }

  if (!lyrics) {
    return (
      <div className={cn("flex flex-col items-center justify-center gap-2 py-16 text-center text-muted-foreground", className)}>
        <Mic2 className="h-9 w-9 opacity-40" />
        <p className="text-sm font-medium text-foreground/80">{isHidden ? "Lyrics are hidden for this song" : "No lyrics found"}</p>
        {!isHidden && <p className="text-xs max-w-xs">We couldn’t find lyrics for “{track.title}” on LRCLIB.</p>}
        {onEdit && <Button variant="outline" size="sm" className="mt-2" onClick={onEdit}><PencilLine /> {isHidden ? "Change lyrics" : "Find or add lyrics"}</Button>}
        {ownFile && !isHidden && <p className="text-xs max-w-xs">{lyricsFileHint()}</p>}
      </div>
    );
  }

  if (lyrics.instrumental) {
    return (
      <div className={cn("flex flex-col items-center justify-center gap-2 py-16 text-center text-muted-foreground", className)}>
        <Music2 className="h-10 w-10 text-primary/70" />
        <p className="text-base font-medium text-foreground">Instrumental</p>
        <p className="text-xs">Enjoy the music.</p>
      </div>
    );
  }

  if (timeline.length > 0) {
    return (
      <div ref={listRef} className={cn(compact ? "space-y-2.5 py-8" : "space-y-4 py-12", className)}>
        {timeline.map((item, idx) => {
          const isActive = idx === activeIndex;
          const isPast = idx < activeIndex;
          const distance = activeIndex >= 0 ? Math.abs(idx - activeIndex) : 0;

          if (item.kind === "interlude") {
            return (
              <div
                key={`interlude-${item.timeMs}-${idx}`}
                ref={(el) => {
                  if (isActive) activeItemRef.current = el;
                }}
                aria-hidden={!isActive}
                className={cn(
                  "flex items-center gap-2.5 overflow-hidden transition-all duration-500 ease-out",
                  isActive ? "h-10 opacity-100 my-2" : "h-0 opacity-0 my-0 pointer-events-none"
                )}
              >
                {[0, 1, 2].map((dotIdx) => (
                  <span
                    key={dotIdx}
                    className={cn(
                      "interlude-dot block rounded-full bg-foreground",
                      compact ? "h-2.5 w-2.5" : "h-3 w-3",
                      isActive && isPlaying && "interlude-dot-pulse"
                    )}
                    style={
                      {
                        "--d-start": (dotIdx * 0.33).toFixed(2),
                        "--d-span": "0.34",
                        animationDelay: `${dotIdx * 220}ms`,
                      } as CSSProperties
                    }
                  />
                ))}
              </div>
            );
          }

          const baseOpacity = isPast ? 0.52 : distance >= 3 ? 0.55 : 0.65;
          const words = item.text.split(" ");
          const latin = below?.get(item.text);

          return (
            <button
              key={`${item.timeMs}-${idx}`}
              ref={(el) => {
                if (isActive) activeItemRef.current = el;
              }}
              type="button"
              data-active={isActive ? "true" : "false"}
              data-paused={!isPlaying ? "true" : "false"}
              style={
                {
                  "--lyric-opacity": baseOpacity,
                } as CSSProperties
              }
              onClick={(e) => {
                e.currentTarget.blur();
                visualMsRef.current = item.timeMs;
                scrolledByHandAt.current = -Infinity;
                seek(item.timeMs);
              }}
              className={cn(
                "lyric-line block w-full py-0.5 pr-3 text-left font-bold leading-snug tracking-tight break-words cursor-pointer origin-left focus:outline-none",
                lyricSizeClass
              )}
            >
              {isActive ? (
                <span className="inline-flex flex-wrap gap-x-[0.28em] gap-y-0.5">
                  {(() => {
                    const lineDurationSec = Math.max(0.5, (item.endMs - item.timeMs) / 1000);
                    const wordsPerSec = words.length / lineDurationSec;
                    const paceEnergy = wordsPerSec >= 3.2 ? 1.25 : wordsPerSec <= 1.4 ? 0.85 : 1.0;

                    const wordWeights = words.map((w) => {
                      const cleanLen = w.replace(/[^a-zA-Z0-9]/g, "").length;
                      const spokenWeight = Math.max(1.5, cleanLen + 1.2);
                      const pauseAfter = /[,;—–-]$/.test(w) ? 2.8 : /[.!?]$/.test(w) ? 3.2 : 0;
                      return { spokenWeight, totalSlot: spokenWeight + pauseAfter };
                    });
                    const totalWeight = wordWeights.reduce((sum, x) => sum + x.totalSlot, 0);
                    let acc = 0;

                    return words.map((word, wIdx) => {
                      const { spokenWeight, totalSlot } = wordWeights[wIdx];
                      const wStart = acc / totalWeight;
                      const wSpan = spokenWeight / totalWeight;
                      acc += totalSlot;

                      let emphasis = 0;
                      if (/[!?]+$/.test(word)) emphasis += 0.45;
                      if (word.length >= 2 && /^[A-Z0-9'!?-]+$/.test(word) && /[A-Z]{2}/.test(word)) emphasis += 0.35;
                      if (/(a{3,}|e{3,}|i{3,}|o{3,}|u{3,}|y{3,}|h{3,})/i.test(word)) emphasis += 0.3;
                      if (wSpan * (item.endMs - item.timeMs) >= 750) emphasis += 0.2;

                      const energy = Math.min(2.4, (paceEnergy + emphasis) * volumeFactor);
                      const stretch = Math.min(2.3, (0.55 + emphasis * 1.35) * volumeFactor);

                      return (
                        <span
                          key={wIdx}
                          className="karaoke-word inline-block"
                          style={
                            {
                              "--w-start": wStart.toFixed(4),
                              "--w-span": wSpan.toFixed(4),
                              "--w-energy": energy.toFixed(2),
                              "--w-stretch": stretch.toFixed(2),
                            } as CSSProperties
                          }
                        >
                          {word}
                        </span>
                      );
                    });
                  })()}
                </span>
              ) : (
                <span className="text-foreground">{item.text}</span>
              )}
              {latin && <span lang="und-Latn" className="mt-0.5 block text-[max(0.6em,0.8125rem)] font-semibold leading-snug tracking-normal text-foreground/80">{latin}</span>}
            </button>
          );
        })}
        <p className="pt-10 text-xs text-muted-foreground/70">
          Lyrics from {lyrics && lyricsSourceName(lyrics)} · Click a line to jump to it
        </p>
      </div>
    );
  }

  if (lyrics.plainLyrics) {
    return (
      <div className={cn("space-y-4 py-6", className)}>
        <p className="text-xs uppercase tracking-wider text-muted-foreground">Lyrics without timing · From {lyricsSourceName(lyrics)}</p>
        <pre className={cn("whitespace-pre-wrap font-sans font-medium leading-relaxed text-foreground/85", compact ? "text-base" : "text-lg sm:text-xl")}>
          {below
            ? lyrics.plainLyrics.split("\n").map((line, i) => (
                <span key={i} className="block min-h-[1lh]">
                  {line}
                  {below.has(line) && <span lang="und-Latn" className="mb-2 block text-[0.75em] leading-snug text-foreground/70">{below.get(line)}</span>}
                </span>
              ))
            : lyrics.plainLyrics}
        </pre>
      </div>
    );
  }

  return null;
}
