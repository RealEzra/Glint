import { type CSSProperties, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { LocateFixed, Mic2, Music2, PencilLine, RefreshCw } from "lucide-react";
import { PetPrint, usePrints } from "@/components/party/PetPrints";
import { PulsingDots } from "@/components/shared/PulsingDots";
import { QuietWords, SungWords } from "@/components/shared/SungWords";
import { Button } from "@/components/ui/button";
import { useSongLoop } from "@/hooks/useSongLoop";
import { useLyricClock } from "@/hooks/useLyricClock";
import { useFurigana } from "@/hooks/useFurigana";
import { useLyrics } from "@/hooks/useLyrics";
import { useRomanized } from "@/hooks/useRomanized";
import { useTranslated } from "@/hooks/useTranslated";
import { canReadSongFiles, lyricsFileHint } from "@/lib/local/songFile";
import { lyricsSourceName } from "@/lib/lyrics/localLyrics";
import type { LyricLine } from "@/lib/lyrics/lrclib";
import { buildTimeline, seekTarget, type TimelineItem } from "@/lib/lyrics/timeline";
import { languageTag } from "@/lib/lyrics/translate";
import { cn } from "@/lib/utils";
import { useAppStore } from "@/store/appStore";
import { usePlayerStore } from "@/store/playerStore";

/** Finds the Radix ScrollArea viewport if present, otherwise the nearest vertically scrollable ancestor. */
function findScrollContainer(el: HTMLElement | null): HTMLElement | null {
  if (!el) return null;
  const radixViewport = el.closest<HTMLElement>("[data-radix-scroll-area-viewport]");
  if (radixViewport) return radixViewport;
  let cur = el.parentElement;
  while (cur) {
    const { overflowY } = window.getComputedStyle(cur);
    if (overflowY === "auto" || overflowY === "scroll" || overflowY === "overlay") {
      return cur;
    }
    cur = cur.parentElement;
  }
  return null;
}

/** How long to leave the lyrics alone after someone scrolls them. */
const SCROLL_PAUSE_MS = 4000;
const NO_LINES: LyricLine[] = [];

/** The backdrop breathes with each line while Glint can't hear the music. */
function pulseBackdrop(item: TimelineItem) {
  if (item.kind !== "lyric") return;
  const cadenceMs = Math.max(800, Math.min(item.endMs - item.timeMs, 6000));
  window.dispatchEvent(new CustomEvent("glint:lyric-pulse", { detail: { cadenceMs } }));
}

interface SyncedLyricsProps {
  compact?: boolean;
  /** For a whole window of lyrics: text sized to the window, without a panel. */
  large?: boolean;
  className?: string;
  /** Opens the way to find or add lyrics. */
  onEdit?: () => void;
  /** Off while the panel around them is closed, so they aren't sent off to be translated. */
  visible?: boolean;
  /** Puts kana above kanji when Settings asks for it. Other places have no room for that. */
  furigana?: boolean;
  /** Clicks choose lines instead of jumping to them. `first` is the time of the one that was already chosen. */
  picking?: { first: number | null; onPick: (timeMs: number) => void } | null;
}

/** Who translated the lyrics, or why nobody did. */
function TranslationNote({ translations, server, error, isFetching, retry }: Omit<ReturnType<typeof useTranslated>, "target">) {
  if (!translations && !error && !isFetching) return null;
  return (
    <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground/70">
      <p className="min-w-0 break-words">{isFetching ? "Translating…" : error ?? `Translated by ${new URL(server).host}`}</p>
      {error && !isFetching && <Button variant="outline" size="sm" onClick={retry}><RefreshCw /> Try again</Button>}
    </div>
  );
}

export function SyncedLyrics({ compact = false, large = false, className, onEdit, visible = true, furigana = false, picking = null }: SyncedLyricsProps) {
  const track = usePlayerStore((s) => s.track);
  const isPlaying = usePlayerStore((s) => s.isPlaying);
  const seek = usePlayerStore((s) => s.seek);
  const ownFile = usePlayerStore((s) => s.localActive) && canReadSongFiles();

  const lyricsSize = useAppStore((s) => s.lyricsSize);
  const showKaraokeInterludes = useAppStore((s) => s.showKaraokeInterludes);
  const loop = useSongLoop();
  const prints = usePrints();
  const offsetMs = useAppStore((s) => s.lyricsOffsetMs);

  const { data: original, isLoading, isError, isHidden, retry } = useLyrics(track, Boolean(track));
  const { lyrics, below } = useRomanized(original);
  const kanji = useFurigana(lyrics, furigana);
  const translation = useTranslated(original, lyrics, visible);
  const { translations } = translation;

  const lines = lyrics?.syncedLines ?? NO_LINES;
  const timeline = useMemo(
    () => buildTimeline(lines, track?.durationMs ?? 0, showKaraokeInterludes),
    [lines, track?.durationMs, showKaraokeInterludes]
  );

  // Large lyrics get their size from lyrics.css
  const lyricSizeClass =
    !large &&
    (lyricsSize === "sm"
      ? compact ? "text-sm sm:text-[15px]" : "text-xl sm:text-2xl"
      : lyricsSize === "lg"
      ? compact ? "text-lg sm:text-xl" : "text-3xl sm:text-5xl"
      : compact ? "text-[15px] sm:text-base" : "text-2xl sm:text-4xl");

  const activeItemRef = useRef<HTMLElement | null>(null);
  const activeIndex = useLyricClock(timeline, lines, activeItemRef, pulseBackdrop, visible);

  // Scroll only the panel the lyrics are in. scrollIntoView would move the page around it too.
  const listRef = useRef<HTMLDivElement | null>(null);
  const scrolledByHandAt = useRef(-Infinity);
  const [scrolledAway, setScrolledAway] = useState(false);
  const hasTimeline = timeline.length > 0;
  const isPicking = picking !== null;

  const scrollToActive = useCallback(() => {
    const item = activeItemRef.current;
    const scroller = findScrollContainer(item);
    scrolledByHandAt.current = -Infinity;
    setScrolledAway(false);
    if (!item || !scroller) return;
    const box = scroller.getBoundingClientRect();
    const line = item.getBoundingClientRect();
    scroller.scrollTo({
      top: scroller.scrollTop + line.top - box.top - (box.height - line.height) / 2,
      behavior: document.documentElement.dataset.reduceMotion === "true" ? "auto" : "smooth",
    });
  }, []);

  useEffect(() => {
    scrolledByHandAt.current = -Infinity;
    setScrolledAway(false);
  }, [track?.id]);

  useEffect(() => {
    // The line someone wants to click shouldn't move away
    if (activeIndex < 0 || isPicking || performance.now() - scrolledByHandAt.current < SCROLL_PAUSE_MS) return;
    scrollToActive();
  }, [activeIndex, isPicking, track?.id, scrollToActive]);

  useEffect(() => {
    const scroller = findScrollContainer(listRef.current);
    if (!scroller) return;
    const isRadix = scroller.hasAttribute("data-radix-scroll-area-viewport");
    const area = (isRadix ? scroller.parentElement : scroller) ?? scroller;
    const pause = () => {
      scrolledByHandAt.current = performance.now();
      if (activeItemRef.current) setScrolledAway(true);
    };
    // The scrollbar sits beside the viewport and doesn't send wheel or touch events
    const onPointerDown = (e: PointerEvent) => {
      if (isRadix) {
        if (!(e.target as HTMLElement).closest("[data-radix-scroll-area-viewport]")) pause();
      } else if (e.target === scroller && e.offsetX > scroller.clientWidth) {
        pause();
      }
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

  const noteClass = cn(
    "flex flex-col items-center justify-center gap-2 text-center",
    large ? "min-h-[55vh] text-foreground/75" : "py-16 text-muted-foreground",
    className
  );

  if (!track) {
    return (
      <div className={noteClass}>
        <Mic2 className="h-10 w-10 opacity-40" />
        <p className="text-sm">Play a song to see karaoke lyrics.</p>
      </div>
    );
  }

  if (isLoading) {
    return (
      <div className={noteClass}>
        <PulsingDots label="Searching for lyrics" className="text-primary" />
        <p className="text-xs">Searching lyrics for {track.title}...</p>
      </div>
    );
  }

  if (isError) {
    return (
      <div className={noteClass}>
        <Mic2 className="h-9 w-9 opacity-40" />
        <p className="text-sm font-medium text-foreground/80">Couldn’t look up lyrics</p>
        <p className="text-xs max-w-xs">LRCLIB can’t be reached right now.</p>
        <Button variant="outline" size="sm" className="mt-2" onClick={retry}><RefreshCw /> Try again</Button>
      </div>
    );
  }

  if (!lyrics) {
    return (
      <div className={noteClass}>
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
      <div className={noteClass}>
        <Music2 className="h-10 w-10 text-primary/70" />
        <p className="text-base font-medium text-foreground">Instrumental</p>
        <p className="text-xs">Enjoy the music.</p>
      </div>
    );
  }

  if (timeline.length > 0) {
    return (
      <div ref={listRef} className={cn(large ? "lyrics-large" : compact ? "space-y-2.5 py-8" : "space-y-4 py-12", className)}>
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
                  "flex items-center gap-2.5 overflow-hidden px-1.5 transition-all duration-500 ease-out",
                  isActive ? "h-10 opacity-100 my-2" : "h-0 opacity-0 my-0 pointer-events-none"
                )}
              >
                {[0, 1, 2].map((dotIdx) => (
                  <span
                    key={dotIdx}
                    className={cn(
                      "interlude-dot block",
                      prints
                        ? cn("interlude-print", compact ? "h-4 w-4" : large ? "h-8 w-8" : "h-6 w-6")
                        : cn("rounded-full bg-foreground", compact ? "h-2.5 w-2.5" : large ? "h-4 w-4" : "h-3 w-3"),
                      isActive && isPlaying && "interlude-dot-pulse"
                    )}
                    style={
                      {
                        "--d-start": (dotIdx * 0.33).toFixed(2),
                        "--d-span": "0.34",
                        animationDelay: `${dotIdx * 220}ms`,
                      } as CSSProperties
                    }
                  >
                    {prints && <PetPrint pet={prints} step={dotIdx} className="h-full w-full" />}
                  </span>
                ))}
              </div>
            );
          }

          const baseOpacity = large
            ? distance >= 3 ? 0.4 : isPast ? 0.42 : 0.55
            : isPast ? 0.52 : distance >= 3 ? 0.55 : 0.65;
          const latin = below?.get(item.text);
          const readings = kanji?.get(item.text);
          const translated = translations?.get(item.text);
          const startMs = seekTarget(item.timeMs, offsetMs);
          const repeats = loop !== null && startMs >= loop.from && startMs < loop.to;

          return (
            <button
              key={`${item.timeMs}-${idx}`}
              ref={(el) => {
                if (isActive) activeItemRef.current = el;
              }}
              type="button"
              data-active={isActive ? "true" : "false"}
              data-paused={!isPlaying ? "true" : "false"}
              data-furigana={readings ? "" : undefined}
              data-repeats={repeats || undefined}
              data-picked={picking?.first === item.timeMs || undefined}
              style={
                {
                  "--lyrics-scale": lyricsSize === "sm" ? 0.8 : lyricsSize === "lg" ? 1.25 : 1,
                  "--lyric-opacity": baseOpacity,
                } as CSSProperties
              }
              aria-current={isActive || undefined}
              onClick={(e) => {
                if (picking) return picking.onPick(item.timeMs);
                // Keyboard users keep their place
                if (e.detail > 0) e.currentTarget.blur();
                scrolledByHandAt.current = -Infinity;
                setScrolledAway(false);
                void seek(startMs);
              }}
              className={cn(
                "lyric-line block w-full py-0.5 pr-3 text-left font-bold leading-snug tracking-tight break-words cursor-pointer origin-left text-foreground focus:outline-none",
                isActive && "lyric-line-active",
                activeIndex >= 0 && distance >= 3 && "lyric-line-far",
                lyricSizeClass
              )}
            >
              <span className="relative isolate block">
                {isActive ? <SungWords item={item} playing={isPlaying} glow readings={readings} /> : <QuietWords text={item.text} readings={readings} />}
              </span>
              {latin && <span lang="und-Latn" className="mt-0.5 block text-[max(0.6em,0.8125rem)] font-semibold leading-snug tracking-normal text-foreground/80">{latin}</span>}
              {translated && <span lang={languageTag(translation.target)} className="mt-0.5 block text-[max(0.6em,0.8125rem)] font-medium italic leading-snug tracking-normal text-foreground/80">{translated}</span>}
            </button>
          );
        })}
        <p className={cn("pt-10 text-xs", large ? "text-foreground/70" : "text-muted-foreground/70")}>
          Lyrics from {lyrics && lyricsSourceName(lyrics)} · {picking ? "Click lines to repeat them" : "Click a line to jump to it"}
        </p>
        <TranslationNote {...translation} />
        {scrolledAway && activeIndex >= 0 && (
          <div className={cn("sticky z-20 flex justify-center pointer-events-none", large ? "bottom-24" : "bottom-4")}>
            <Button
              type="button"
              size="sm"
              variant="secondary"
              onClick={scrollToActive}
              className="pointer-events-auto rounded-full border border-border bg-popover/90 shadow-lg backdrop-blur-md hover:bg-popover"
            >
              <LocateFixed className="h-3.5 w-3.5" />
              Back to current line
            </Button>
          </div>
        )}
      </div>
    );
  }

  if (lyrics.plainLyrics) {
    return (
      <div className={cn("space-y-4", large ? "py-[12vh]" : "py-6", className)}>
        <p className={cn("text-xs uppercase tracking-wider", large ? "text-foreground/70" : "text-muted-foreground")}>Lyrics without timing · From {lyricsSourceName(lyrics)}</p>
        <pre className={cn("whitespace-pre-wrap font-sans font-medium leading-relaxed text-foreground/85", compact ? "text-base" : large ? "text-xl sm:text-2xl" : "text-lg sm:text-xl")}>
          {below || kanji || translations
            ? lyrics.plainLyrics.split("\n").map((line, i) => (
                <span key={i} className="block min-h-[1lh]">
                  {kanji?.has(line) ? <span lang="ja" className="lyrics-furigana"><QuietWords text={line} readings={kanji.get(line)} /></span> : line}
                  {below?.has(line) && <span lang="und-Latn" className="mb-2 block text-[0.75em] leading-snug text-foreground/70">{below.get(line)}</span>}
                  {translations?.has(line) && <span lang={languageTag(translation.target)} className="mb-2 block text-[0.75em] italic leading-snug text-foreground/70">{translations.get(line)}</span>}
                </span>
              ))
            : lyrics.plainLyrics}
        </pre>
        <TranslationNote {...translation} />
      </div>
    );
  }

  return null;
}
