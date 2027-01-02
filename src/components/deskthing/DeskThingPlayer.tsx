import { useEffect, useRef, useState } from "react";
import {
  ChevronDown,
  ChevronUp,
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
import { createWheelSkip } from "@/lib/wheelSkip";
import { CompanionLibraryButton } from "@/components/deskthing/CompanionLibrary";
import { HostRemoteButton } from "@/components/deskthing/HostRemote";
import { PhoneEffectsButton } from "@/components/deskthing/PhoneEffects";
import { PhoneKaraokeButton } from "@/components/deskthing/PhoneKaraoke";
import { PhoneQuizButton } from "@/components/deskthing/PhoneQuiz";
import { remote } from "@/lib/companion/client";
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
import { canHideButtons, isCarThingSize } from "@/lib/runtime";
import { cn, formatDuration, formatLength } from "@/lib/utils";
import { ChoiceGrid, InPanel, SettingRow, SwitchRow } from "@/components/settings/controls";
import { AccentOptions, AnimationFeelOption, CoverShapeOption, DEVICE_LAYOUT_OPTIONS, LyricLineOptions, ThemeOptions } from "@/components/settings/options";
import { LayoutPreview } from "@/components/settings/previews";
import {
  type CoverShape,
  useAppStore,
} from "@/store/appStore";
import { canShuffleAndRepeat, usePlayerStore } from "@/store/playerStore";

interface DeskThingPlayerProps {
  className?: string;
  forcePortrait?: boolean;
  /** Where this is shown. Ambient uses it on sideways phones, with Ambient's layout and always with controls. */
  surface?: "deskthing" | "ambient";
  /** For previews of the Car Thing, which has buttons of its own. A real one is known by its screen size. */
  carThing?: boolean;
  /** Lets the wheel (the Car Thing dial) skip songs. Off where the player sits inside a scrolling page. */
  wheelSkips?: boolean;
}

export function DeskThingPlayer({ className, forcePortrait = false, surface = "deskthing", carThing = false, wheelSkips = true }: DeskThingPlayerProps) {
  const coverShape = useAppStore((s) => s.coverShape);
  const ambient = surface === "ambient";
  const chosenLayout = useAppStore((s) => (ambient ? s.widgetLayout : s.deskThingLayout));
  const widgetLayout = chosenLayout === "stage" ? "split-karaoke" : chosenLayout;
  const setWidgetLayout = useAppStore((s) => (ambient ? s.setWidgetLayout : s.setDeskThingLayout));
  const pillSingleLyric = useAppStore((s) => s.pillSingleLyric);
  const animateWidgetLyrics = useAppStore((s) => s.animateWidgetLyrics);
  const showDeskThingControls = useAppStore((s) => s.showDeskThingControls);
  const setShowDeskThingControls = useAppStore((s) => s.setShowDeskThingControls);

  const track = usePlayerStore((s) => s.track);
  const isPlaying = usePlayerStore((s) => s.isPlaying);
  const progressMs = usePlayerStore((s) => s.progressMs);
  const volumePercent = usePlayerStore((s) => s.volumePercent);
  const volumeKnown = usePlayerStore((s) => s.volumeKnown);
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
  const canShuffle = usePlayerStore(canShuffleAndRepeat);

  const [trayOpen, setTrayOpen] = useState(false);
  const [customizeOpen, setCustomizeOpen] = useState(false);
  const [containerPortrait, setContainerPortrait] = useState(forcePortrait);
  const [carThingSize, setCarThingSize] = useState(false);
  const rootRef = useRef<HTMLDivElement | null>(null);
  const swipeStartYRef = useRef<number | null>(null);
  const swipeFromTopRef = useRef(false);
  const wheelSkipRef = useRef(createWheelSkip());

  useEffect(() => {
    if (forcePortrait) {
      setContainerPortrait(true);
      return;
    }
    const el = rootRef.current;
    if (!el) return;
    const measure = () => {
      const w = el.clientWidth;
      const h = el.clientHeight;
      setContainerPortrait(w > 0 && h > 0 && h > w && w < 620);
      setCarThingSize(isCarThingSize(w, h));
    };
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, [forcePortrait]);

  const isPortrait = forcePortrait || containerPortrait;
  const buttonsOptional = canHideButtons({ ambient, portrait: isPortrait, carThing: carThing || carThingSize });
  const showControls = !buttonsOptional || showDeskThingControls;

  // Escape closes the drawer or the tray and leaves the player behind them open
  useEffect(() => {
    if (!customizeOpen && !trayOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      e.preventDefault();
      setCustomizeOpen(false);
      setTrayOpen(false);
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [customizeOpen, trayOpen]);

  const handleSwipeStart = (clientY: number) => {
    swipeStartYRef.current = clientY;
    // Measured from the top of this player, which isn't always the top of the window
    swipeFromTopRef.current = clientY - (rootRef.current?.getBoundingClientRect().top ?? 0) <= 112 || trayOpen;
  };

  const handleSwipeEnd = (clientY: number) => {
    const startY = swipeStartYRef.current;
    swipeStartYRef.current = null;
    if (startY === null || !swipeFromTopRef.current) return;
    const dy = clientY - startY;
    if (!trayOpen && dy >= 36) setTrayOpen(true);
    else if (trayOpen && dy <= -32) setTrayOpen(false);
  };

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
          "relative shrink-0 overflow-hidden bg-muted/40 shadow-xl ring-1 ring-foreground/15 transition-all duration-500 ease-[cubic-bezier(0.34,1.56,0.64,1)]",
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

  const handleEnqueue = (id: string, next: boolean) => remote.enqueue(id, next);

  const renderTransport = (compactBtns = false) => (
    <div className="flex flex-wrap items-center justify-center gap-x-2 gap-y-1 [&>button]:shrink-0">
      {canShuffle && (
        <Button aria-label="Shuffle" aria-pressed={shuffle}
          variant="ghost"
          size="icon-sm"
          data-active={shuffle ? "true" : "false"}
          className={cn("m3-toggle-btn h-8 w-8 rounded-full", shuffle && "text-primary")}
          onClick={toggleShuffle}
        >
          <Shuffle className="h-3.5 w-3.5" />
        </Button>
      )}
      <Button title="Previous"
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
      <Button title="Next"
        variant="secondary"
        size="icon"
        className={cn("m3-tonal-btn rounded-full", compactBtns ? "h-9 w-9" : "h-11 w-11")}
        onClick={nextTrack}
      >
        <SkipForward className={compactBtns ? "h-4 w-4" : "h-5 w-5"} />
      </Button>
      {canShuffle && (
        <Button aria-label={repeat === "track" ? "Repeat one" : repeat === "context" ? "Repeat all" : "Repeat off"}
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
      )}
      {/* Together on the next line when a narrow phone has no room for all of them */}
      <div className="flex items-center gap-2 empty:hidden">
        <CompanionLibraryButton onEnqueue={handleEnqueue} />
        <HostRemoteButton />
        <PhoneEffectsButton />
        <PhoneQuizButton />
        <PhoneKaraokeButton />
      </div>
    </div>
  );

  const renderTimeline = () => (
    <div className="w-full space-y-1">
      <Slider aria-label="Seek" aria-valuetext={formatDuration(progressMs)}
        wavy={isPlaying}
        value={[track?.durationMs ? progressMs : 0]}
        max={track?.durationMs || 100}
        disabled={!track?.durationMs}
        step={1000}
        onValueChange={([v]) => setProgressPreview(v)}
        onValueCommit={([v]) => seek(v)}
      />
      <div className="flex justify-between text-xs tabular-nums text-foreground/65">
        <span>{formatDuration(progressMs)}</span>
        <span>{formatLength(track?.durationMs)}</span>
      </div>
    </div>
  );

  return (
    <div
      ref={rootRef}
      onWheel={(e) => {
        if (!wheelSkips || customizeOpen || trayOpen) return;
        // Over the lyrics, scrolling moves the lyrics
        if ((e.target as HTMLElement).closest("[data-radix-scroll-area-viewport]")) return;
        const skip = wheelSkipRef.current(e.deltaY, e.timeStamp);
        if (skip === "next") nextTrack();
        else if (skip === "previous") previousTrack();
      }}
      onTouchStart={(e) => {
        if (e.touches[0]) handleSwipeStart(e.touches[0].clientY);
      }}
      onTouchEnd={(e) => {
        if (e.changedTouches[0]) handleSwipeEnd(e.changedTouches[0].clientY);
      }}
      className={cn(
        "relative h-full w-full overflow-hidden bg-background text-foreground select-none",
        className
      )}
    >
      <AmbientBackdrop coverUrl={track?.coverUrl} isPlaying={isPlaying} />

      {/* Top-Edge Pull Handle (tap or swipe down from top; notch-safe touch target) */}
      <button
        type="button"
        aria-label={trayOpen ? "Hide controls" : "Show controls"}
        aria-expanded={trayOpen}
        onClick={() => setTrayOpen((v) => !v)}
        className={cn(
          "absolute top-[var(--safe-top)] left-1/2 -translate-x-1/2 z-30 flex h-8 min-w-20 items-center justify-center gap-1 rounded-b-2xl border-x border-b border-foreground/15 bg-foreground/15 px-3 text-foreground/85 backdrop-blur-sm transition-all cursor-pointer hover:bg-foreground/25 hover:opacity-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring active:bg-foreground/30",
          trayOpen ? "opacity-100 bg-foreground/25" : "opacity-80"
        )}
      >
        <span aria-hidden className="h-1 w-6 rounded-full bg-current opacity-60" />
        {trayOpen ? <ChevronUp className="h-4 w-4 shrink-0" /> : <ChevronDown className="h-4 w-4 shrink-0" />}
      </button>

      {trayOpen && (
        <div
          className="absolute inset-0 z-20 bg-black/35"
          onClick={() => setTrayOpen(false)}
        />
      )}

      <div
        className={cn(
          "solid-panel absolute top-[calc(2.5rem+var(--safe-top))] left-1/2 z-30 flex w-[min(720px,calc(100%-2rem))] -translate-x-1/2 flex-wrap items-center justify-between gap-3 rounded-2xl px-4 py-2.5 shadow-2xl transition-all duration-200",
          trayOpen
            ? "translate-y-0 opacity-100 pointer-events-auto"
            : "-translate-y-6 opacity-0 pointer-events-none"
        )}
      >
        <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-primary">
          <EqualizerBars playing={isPlaying} bars={3} className="h-2.5" />
          <span className="truncate max-w-[160px]">{sourceLabel}</span>
        </div>

        <div className="flex flex-1 min-w-[160px] max-w-[260px] items-center gap-2">
          <button title={volumePercent === 0 ? "Unmute" : "Mute"}
            type="button"
            onClick={toggleMute}
            className="text-foreground/80 hover:text-foreground cursor-pointer"
          >
            {volumePercent === 0 ? (
              <VolumeX className="h-4 w-4" />
            ) : (
              <Volume2 className="h-4 w-4" />
            )}
          </button>
          <Slider aria-label="Volume"
            value={[volumePercent]}
            max={100}
            step={1}
            onValueChange={([v]) => setVolumePreview(v)}
            onValueCommit={([v]) => setVolume(v)}
          />
          <span className="w-8 text-right text-xs font-semibold tabular-nums text-foreground/80">
            {volumeKnown && `${volumePercent}%`}
          </span>
        </div>

        <CompanionLibraryButton labeled className="h-9" onOpen={() => setTrayOpen(false)} onEnqueue={handleEnqueue} />
        <Button
          variant="secondary"
          size="sm"
          className="h-9 rounded-full px-3 text-xs"
          onClick={() => {
            setTrayOpen(false);
            setCustomizeOpen(true);
          }}
        >
          <Palette className="h-3 w-3" />
          Theme &amp; layout
        </Button>
      </div>

      <div className={cn("relative z-10 flex h-full w-full flex-col", isPortrait ? "px-5 pt-9 pb-5" : "p-4")}>

        {/* Dedicated Portrait Mobile Layouts (Android / Mobile Web / Mobile Demo Simulator) */}
        {isPortrait ? (
          widgetLayout === "split-karaoke" ? (
            <div className="flex min-h-0 flex-1 flex-col gap-3">
              {/* Compact Now Playing header */}
              <div className="glass-panel flex items-center gap-3 rounded-2xl p-3">
                {renderArtwork("h-14 w-14")}
                <div className="min-w-0 flex-1">
                  <div className="text-xs font-bold uppercase tracking-wider text-primary truncate">
                    {sourceLabel}
                  </div>
                  <h1 className="truncate text-base font-extrabold leading-tight">
                    {track?.title ?? "Waiting for music..."}
                  </h1>
                  <p className="truncate text-xs text-foreground/75">
                    {track?.artist ?? "Play any song to begin"}
                  </p>
                </div>
              </div>

              {/* Tall full-width Synced Karaoke Lyrics */}
              <div className="glass-panel relative min-h-0 flex-1 overflow-hidden rounded-3xl">
                <ScrollArea className="h-full px-5">
                  <SyncedLyrics compact className="py-8" />
                </ScrollArea>
              </div>

              {/* Pinned bottom timeline & touch controls */}
              <div className="glass-panel space-y-2.5 rounded-3xl px-4 py-3.5">
                {renderTimeline()}
                {renderTransport(false)}
              </div>
            </div>
          ) : widgetLayout === "pill-player" ? (
            <div className="flex min-h-0 flex-1 flex-col items-center justify-between gap-4 py-2">
              <div className="text-xs font-bold uppercase tracking-[0.12em] text-primary">
                {sourceLabel}
              </div>

              <div className="flex flex-col items-center gap-5 w-full">
                {renderArtwork("h-48 w-48")}

                <div className="glass-panel w-full rounded-3xl p-4 space-y-3 shadow-2xl">
                  <div className="text-center min-w-0">
                    <h1 className="truncate text-xl font-extrabold tracking-tight">
                      {track?.title ?? "Waiting for music..."}
                    </h1>
                    <p className="truncate text-sm text-foreground/75 mt-0.5">
                      {track?.artist ?? "Play any song to begin"}
                    </p>
                  </div>
                  {renderTimeline()}
                  {renderTransport(true)}
                </div>

                {pillSingleLyric && (
                  <div className="glass-panel flex w-full min-h-[48px] items-center justify-center rounded-full px-5 py-2.5 text-center shadow-lg">
                    <SingleLineKaraoke
                      animate={animateWidgetLyrics}
                      className="text-sm font-bold text-foreground/95 justify-center"
                    />
                  </div>
                )}
              </div>

              <div className="h-1" />
            </div>
          ) : widgetLayout === "big-art" || widgetLayout === "vinyl-card" ? (
            <div className="flex min-h-0 flex-1 flex-col justify-between gap-4 py-1 overflow-y-auto">
              <div className="text-center text-xs font-bold uppercase tracking-[0.12em] text-primary">
                {sourceLabel}
              </div>

              <div className="flex items-center justify-center py-1">
                {renderArtwork("h-56 w-56")}
              </div>

              <div className="glass-panel w-full space-y-3.5 rounded-3xl p-4 shadow-2xl">
                <div className="min-w-0 text-center">
                  <h1 className="truncate text-2xl font-extrabold tracking-tight leading-tight">
                    {track?.title ?? "Waiting for music..."}
                  </h1>
                  <p className="truncate text-sm text-foreground/75 mt-0.5">
                    {track?.artist ?? "Play any song to begin"}
                  </p>
                  {track?.album && (
                    <p className="truncate text-xs text-muted-foreground mt-0.5">{track.album}</p>
                  )}
                </div>

                {pillSingleLyric && (
                  <div className="rounded-2xl bg-foreground/5 px-3.5 py-2 text-center">
                    <SingleLineKaraoke
                      animate={animateWidgetLyrics}
                      className="text-xs font-bold text-foreground/95 justify-center"
                    />
                  </div>
                )}

                {renderTimeline()}
                {renderTransport(false)}
              </div>
            </div>
          ) : (
            /* Portrait Classic Deck — sleek full-bleed mobile Now Playing */
            <div className="flex min-h-0 flex-1 flex-col justify-between gap-4 py-1">
              <div className="text-center text-xs font-bold uppercase tracking-[0.12em] text-primary">
                {sourceLabel}
              </div>

              <div className="flex items-center justify-center">
                {renderArtwork("h-60 w-60")}
              </div>

              <div className="flex flex-col gap-3.5">
                <div className="min-w-0 text-left px-1">
                  <h1 className="truncate text-2xl font-extrabold tracking-tight leading-tight">
                    {track?.title ?? "Waiting for music..."}
                  </h1>
                  <p className="truncate text-base text-foreground/75 mt-0.5">
                    {track?.artist ?? "Play any song to begin"}
                  </p>
                </div>

                {pillSingleLyric && (
                  <div className="rounded-2xl border border-foreground/15 bg-foreground/[0.08] px-4 py-2.5 min-h-[44px] flex items-center">
                    <SingleLineKaraoke
                      animate={animateWidgetLyrics}
                      className="text-sm font-semibold text-foreground justify-start"
                    />
                  </div>
                )}

                {renderTimeline()}

                {renderTransport(false)}
              </div>
            </div>
          )
        ) : widgetLayout === "classic-deck" ? (
          <div className="flex min-h-0 flex-1 items-center justify-center px-1 sm:px-3">
            <div className="glass-panel grid w-full max-w-[840px] grid-cols-1 sm:grid-cols-[240px_1fr] items-center gap-5 sm:gap-7 rounded-[26px] p-4 sm:p-5">
              <div className="flex justify-center">
                {renderArtwork("h-48 w-48 sm:h-[240px] sm:w-[240px]")}
              </div>
              <div className="flex min-w-0 flex-col gap-2.5 text-center sm:text-left">
                <div className="text-xs font-bold uppercase tracking-[0.08em] text-primary">
                  {sourceLabel}
                </div>
                <div className="min-w-0">
                  <h1 className="truncate text-2xl sm:text-[30px] font-extrabold leading-snug tracking-tight">
                    {track?.title ?? "Waiting for music..."}
                  </h1>
                  <p className="truncate text-base sm:text-lg text-foreground/75 mt-0.5">
                    {track?.artist ?? "Play any song to begin"}
                  </p>
                </div>

                {pillSingleLyric && (
                  <div className="rounded-2xl border border-foreground/15 bg-foreground/[0.08] px-3.5 py-2 min-h-[40px] flex items-center justify-center sm:justify-start">
                    <SingleLineKaraoke
                      animate={animateWidgetLyrics}
                      className="text-sm font-semibold text-foreground justify-center sm:justify-start"
                    />
                  </div>
                )}

                {renderTimeline()}

                {showControls && renderTransport(false)}
              </div>
            </div>
          </div>
        ) : widgetLayout === "pill-player" ? (
          <div className="flex min-h-0 flex-1 flex-col items-center justify-center gap-3 px-1 sm:px-4">
            <div className="glass-panel flex w-full max-w-[700px] flex-col sm:flex-row items-center gap-3 sm:gap-4 rounded-3xl sm:rounded-full px-4 sm:px-5 py-3.5 shadow-2xl">
              {renderArtwork("h-20 w-20")}
              <div className="flex w-full min-w-0 flex-1 flex-col gap-1.5">
                <div className="flex flex-col sm:flex-row items-center sm:justify-between gap-2 sm:gap-3 text-center sm:text-left">
                  <div className="min-w-0 w-full">
                    <h1 className="truncate text-lg font-extrabold tracking-tight leading-tight">
                      {track?.title ?? "Waiting for music..."}
                    </h1>
                    <p className="truncate text-xs text-foreground/75">
                      {track?.artist ?? "Play any song to begin"}
                    </p>
                  </div>
                  {showControls && renderTransport(true)}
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
                    {track?.title ?? "Waiting for music..."}
                  </h1>
                  <p className="truncate text-sm sm:text-base text-foreground/75 mt-0.5">
                    {track?.artist ?? "Play any song to begin"}
                  </p>
                  {track?.album && (
                    <p className="truncate text-xs text-muted-foreground mt-0.5">{track.album}</p>
                  )}
                </div>

                {pillSingleLyric && (
                  <div className="rounded-2xl bg-foreground/5 px-3.5 py-2">
                    <SingleLineKaraoke
                      animate={animateWidgetLyrics}
                      className="text-xs font-bold text-foreground/90 justify-center sm:justify-start"
                    />
                  </div>
                )}

                <div className="mt-auto space-y-3">
                  {renderTimeline()}
                  {showControls && renderTransport(false)}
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
                    {track?.title ?? "Waiting for music..."}
                  </h1>
                  <p className="truncate text-xs sm:text-sm text-foreground/75 mt-0.5">
                    {track?.artist ?? "Play any song to begin"}
                  </p>
                  {track?.album && (
                    <p className="truncate text-xs text-muted-foreground mt-0.5">
                      {track.album}
                    </p>
                  )}
                </div>
              </div>

              <div className="mt-auto space-y-2.5 sm:space-y-3 pt-3 sm:pt-4">
                {renderTimeline()}
                {showControls && renderTransport(false)}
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

      {customizeOpen && (
        <div className="absolute inset-0 z-30 flex items-center justify-center bg-black/40 pt-[max(0.75rem,var(--safe-top))] pr-[max(0.75rem,var(--safe-right))] pb-[max(0.75rem,var(--safe-bottom))] pl-[max(0.75rem,var(--safe-left))]" onClick={(e) => e.target === e.currentTarget && setCustomizeOpen(false)}>
          <div role="dialog" aria-label="Theme and layout" className="solid-panel max-h-[92%] w-full max-w-[600px] space-y-4 overflow-y-auto rounded-2xl p-4 shadow-2xl">
            <div className="flex items-center justify-between">
              <h2 className="text-sm font-bold">Theme and layout</h2>
              <Button aria-label="Close theme and layout" autoFocus variant="ghost" size="icon-sm" className="rounded-full" onClick={() => setCustomizeOpen(false)}>
                <X />
              </Button>
            </div>
            <InPanel.Provider value={true}>
              <SettingRow stacked label="Layout">
                <ChoiceGrid label="Layout" options={DEVICE_LAYOUT_OPTIONS} value={widgetLayout} onChange={setWidgetLayout} picture={(id) => <LayoutPreview layout={id} />} className={isPortrait ? "grid-cols-3" : "grid-cols-5"} />
              </SettingRow>
              {widgetLayout !== "vinyl-card" && <CoverShapeOption />}
              {buttonsOptional && (
                <SwitchRow label="Playback buttons" desc="The Car Thing's own buttons work either way." checked={showDeskThingControls} onChange={setShowDeskThingControls} />
              )}
              <ThemeOptions />
              <AccentOptions />
              <AnimationFeelOption />
              {widgetLayout !== "split-karaoke" && <LyricLineOptions />}
            </InPanel.Provider>
          </div>
        </div>
      )}
    </div>
  );
}
