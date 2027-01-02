import { useEffect, useRef, useState } from "react";
import {
  AlarmClock,
  Blend,
  ExternalLink,
  GraduationCap,
  Info,
  ListMusic,
  Maximize2,
  Mic2,
  Moon,
  MoreHorizontal,
  Palette,
  PictureInPicture2,
  Repeat,
  Repeat1,
  Shuffle,
  SkipBack,
  ScrollText,
  SkipForward,
  Flag, PencilLine, StickyNote,
  Timer,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { EffectsButton, EffectsSign } from "@/components/effects/EffectsButton";
import { EffectsPanel } from "@/components/effects/EffectsPanel";
import { ProgramCard } from "@/components/foryou/ProgramNote";
import { SteerDj } from "@/components/foryou/SteerDj";
import { useSaveMoment } from "@/components/foryou/useSaveMoment";
import { FocusTimerDialog } from "@/components/player/FocusTimerDialog";
import { PracticeDialog } from "@/components/player/PracticeDialog";
import { SleepTimerDialog } from "@/components/player/SleepTimerDialog";
import { BarSeekLine } from "@/components/player/BarSeekLine";
import { SeekBar } from "@/components/player/SeekBar";
import { useSongPages } from "@/components/player/useSongPages";
import { VolumeControl } from "@/components/player/VolumeControl";
import { FavoriteButton } from "@/components/library/FavoriteButton";
import { PlayingRatingSubmenu, RatingButton } from "@/components/library/Rating";
import { PlayPauseButton } from "@/components/player/PlayPauseButton";
import { PlayerThemePanel } from "@/components/player/PlayerThemePanel";
import { UpNextPanel } from "@/components/player/UpNextPanel";
import { CrossfadeCover } from "@/components/shared/CrossfadeCover";
import { EditLyricsDialog } from "@/components/shared/EditLyricsDialog";
import { LyricCardDialog } from "@/components/shared/LyricCardDialog";
import { SongCreditsDialog, useHasCredits } from "@/components/shared/SongCreditsDialog";
import { TrackDetailsDialog } from "@/components/shared/TrackDetailsDialog";
import { TrackNotesDialog } from "@/components/shared/TrackNotesDialog";
import { useMusicPulse } from "@/hooks/useMusicPulse";
import { useSleepLabel } from "@/hooks/useSleepLabel";
import { getCompactCoverShapeClass } from "@/lib/coverShape";
import { practiceName, useEffectsWork } from "@/lib/effects/available";
import { canPlayLocal, hasDesktopPages, isAndroidRuntime, openExternalUrl } from "@/lib/runtime";
import { cn, formatDuration, formatLength } from "@/lib/utils";
import { canWake } from "@/store/alarmStore";
import { type LibraryPage, useAppStore } from "@/store/appStore";
import { useExtrasStore } from "@/store/extrasStore";
import { TapeChip } from "@/components/tape/TapeChip";
import { useMixStore } from "@/store/mixStore";
import { canShuffleAndRepeat, usePlayerStore } from "@/store/playerStore";
import { useAskedWindow, useWindowStore } from "@/store/windowStore";

const TIME_LEFT_KEY = "glint_time_left_v1";

/** The song's length, or how much is left of it. Remembered for next time. */
function EndTime() {
  const progressMs = usePlayerStore((s) => s.progressMs);
  const durationMs = usePlayerStore((s) => s.track?.durationMs);
  const [left, setLeft] = useState(() => localStorage.getItem(TIME_LEFT_KEY) === "1");
  const toggle = () => {
    setLeft(!left);
    try {
      localStorage.setItem(TIME_LEFT_KEY, left ? "0" : "1");
    } catch {
      // It still works until Glint closes
    }
  };
  const total = formatLength(durationMs);
  const time = left && durationMs ? `-${formatDuration(Math.max(0, durationMs - progressMs))}` : total;
  return (
    <button
      type="button"
      disabled={!durationMs}
      onClick={toggle}
      title={left ? "Show the song's length" : "Show the time left"}
      aria-label={left ? `Time left: ${time.slice(1)}. Show the song's length` : `Length: ${total}. Show the time left`}
      className="glint-bar-time min-w-9 cursor-pointer rounded text-left text-xs tabular-nums text-muted-foreground hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:pointer-events-none"
    >
      {time}
    </button>
  );
}

/** Text that opens a library page, or plain text when the song isn't in the library. */
function PageLink({ page, label, children }: { page: LibraryPage | null; label: string; children: string }) {
  const navigate = useAppStore((s) => s.navigate);
  if (!page) return children;
  return (
    <button
      type="button"
      title={label}
      onClick={() => navigate({ type: "library", page })}
      className="max-w-full cursor-pointer truncate rounded text-left align-bottom hover:underline focus-visible:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
    >
      {children}
    </button>
  );
}

/** Its own element, so the beat restyles nothing else in the bar. */
function BarGlow() {
  const ref = useRef<HTMLDivElement | null>(null);
  const isPlaying = usePlayerStore((s) => s.isPlaying);
  const covered = useAppStore((s) => s.ambientOpen);
  useMusicPulse(ref, isPlaying && !covered);
  return <div ref={ref} aria-hidden className="bar-glow" />;
}

export function PlayerBar() {
  const route = useAppStore((s) => s.route);
  const navigate = useAppStore((s) => s.navigate);
  const goBack = useAppStore((s) => s.goBack);
  const setAmbientOpen = useAppStore((s) => s.setAmbientOpen);
  const setMiniMode = useAppStore((s) => s.setMiniMode);
  const coverShape = useAppStore((s) => s.coverShape);

  const [sleepOpen, setSleepOpen] = useState(false);
  const [practiceOpen, setPracticeOpen] = useState(false);
  const [focusOpen, setFocusOpen] = useState(false);
  const [notesOpen, setNotesOpen] = useState(false);
  const moment = useSaveMoment();
  const [detailsOpen, setDetailsOpen] = useState(false);
  const [creditsOpen, setCreditsOpen] = useState(false);
  const hasCredits = useHasCredits();
  const nerdStats = useAppStore((s) => s.nerdStats);
  const [themeOpen, setThemeOpen] = useState(false);
  const [queueOpen, setQueueOpen] = useState(false);
  const [effectsOpen, setEffectsOpen] = useState(false);
  const effectsWork = useEffectsWork();
  const toggleEffects = () => {
    setThemeOpen(false);
    setQueueOpen(false);
    setEffectsOpen((v) => !v);
  };
  // The Ambient player has its own
  const ambientOpen = useAppStore((s) => s.ambientOpen);
  useEffect(() => {
    if (ambientOpen) setEffectsOpen(false);
  }, [ambientOpen]);
  const [lyricsOpen, setLyricsOpen] = useState(false);
  const [cardOpen, setCardOpen] = useState(false);
  const showPanel = (panel: "theme" | "queue" | "effects") => {
    setThemeOpen(panel === "theme");
    setQueueOpen(panel === "queue");
    setEffectsOpen(panel === "effects");
  };
  useAskedWindow(
    {
      queue: () => showPanel("queue"),
      effects: () => showPanel("effects"),
      sleep: () => setSleepOpen(true),
      practice: () => setPracticeOpen(true),
      focus: () => setFocusOpen(true),
      notes: () => setNotesOpen(true),
      lyrics: () => setLyricsOpen(true),
      card: () => setCardOpen(true),
      credits: () => setCreditsOpen(true),
    },
    !ambientOpen
  );
  const afterMenu = useRef<(() => void) | null>(null);

  // These only change songs that Glint plays itself
  const localActive = usePlayerStore((s) => s.localActive);
  const playbackSpeed = useAppStore((s) => (localActive ? s.playbackSpeed : 1));
  const equalizerOn = useAppStore((s) => localActive && s.equalizerOn);

  const sleep = useSleepLabel();
  const loopA = useExtrasStore((s) => s.loopA);
  const loopB = useExtrasStore((s) => s.loopB);
  const pomodoroRunning = useExtrasStore((s) => s.pomodoroRunning);
  const pomodoroMode = useExtrasStore((s) => s.pomodoroMode);
  const pomodoroRemainingSec = useExtrasStore((s) => s.pomodoroRemainingSec);

  const loopOn = loopA !== null && loopB !== null;
  const mixing = useMixStore((s) => s.away) && localActive;
  const openDecks = () => navigate({ type: "decks" });
  const toolOn = loopOn || pomodoroRunning || mixing;
  const anyToolActive = sleep !== null || toolOn || playbackSpeed !== 1 || equalizerOn;

  const speedLabel = `${Number(playbackSpeed.toFixed(2))}×`;
  const pomoLabel = `${Math.floor(pomodoroRemainingSec / 60)}:${String(pomodoroRemainingSec % 60).padStart(2, "0")}`;

  const track = usePlayerStore((s) => s.track);
  const sourceLabel = usePlayerStore((s) => s.sourceLabel);
  const meaningfulSource = Boolean(
    track &&
      sourceLabel &&
      !sourceLabel.startsWith("Waiting") &&
      !sourceLabel.startsWith("Listening")
  );
  const isPlaying = usePlayerStore((s) => s.isPlaying);
  const progressMs = usePlayerStore((s) => s.progressMs);
  const shuffle = usePlayerStore((s) => s.shuffle);
  // On Android, the queue only works for Glint's own music
  const canReorder = !isAndroidRuntime() || localActive;
  const canShuffle = usePlayerStore(canShuffleAndRepeat);
  const repeat = usePlayerStore((s) => s.repeat);
  const togglePlay = usePlayerStore((s) => s.togglePlay);
  const nextTrack = usePlayerStore((s) => s.nextTrack);
  const previousTrack = usePlayerStore((s) => s.previousTrack);
  const toggleShuffle = usePlayerStore((s) => s.toggleShuffle);
  const cycleRepeat = usePlayerStore((s) => s.cycleRepeat);

  const pages = useSongPages();

  return (
    <footer className="m3-player-bar glint-player-bar relative z-20 shrink-0 border-t border-border bg-card/65 md:pb-[var(--safe-bottom)] backdrop-blur-2xl">
      <BarGlow />
      <BarSeekLine />
      <ProgramCard />

      {/* Mobile compact mini-player. Above the seek line's touch area, so its buttons keep their full size. */}
      <div className="pointer-events-none relative z-10 flex md:hidden [&>*]:pointer-events-auto items-center justify-between gap-3 px-3 py-2">
        <button
          type="button"
          aria-label={track ? `Open the Ambient player: ${track.title} by ${track.artist}` : "Open the Ambient player"}
          onClick={() => setAmbientOpen(true)}
          className="flex min-w-0 flex-1 items-center gap-3 text-left cursor-pointer"
        >
          <div data-cover-flight="bar" className={cn("h-10 w-10 shrink-0 overflow-hidden bg-muted", getCompactCoverShapeClass(coverShape, isPlaying))}>
            <CrossfadeCover
              src={track?.coverUrl}
              alt=""
              fallback={
                <div className="flex h-full w-full items-center justify-center text-muted-foreground">♪</div>
              }
            />
          </div>
          <div className="min-w-0 flex-1">
            <p className="truncate text-sm font-medium">{track?.title ?? "Waiting for music..."}</p>
            <p className="truncate text-xs text-muted-foreground">
              {track?.artist ?? (isAndroidRuntime() ? "Play any media on this device" : "Play any media on your PC")}
            </p>
          </div>
        </button>

        {sleep && (
          <Button aria-label={sleep.full} variant="ghost" size="icon-sm" className="-mr-1 shrink-0 text-primary" onClick={() => setSleepOpen(true)}>
            <Moon className="h-4 w-4" />
          </Button>
        )}
        <TapeChip />
        {mixing && (
          <Button aria-label="Two records play. Open Two decks" variant="ghost" size="icon-sm" className="shrink-0 text-primary" onClick={openDecks}>
            <Blend className="h-4 w-4" />
          </Button>
        )}
        {effectsWork && <EffectsSign open={effectsOpen} onClick={toggleEffects} className="shrink-0" />}
        {canPlayLocal() && <FavoriteButton />}
        <PlayPauseButton isPlaying={isPlaying} onClick={togglePlay} size="sm" />
        <Button aria-label="Next" variant="ghost" size="icon" className="-ml-1 shrink-0 rounded-full" onClick={nextTrack}>
          <SkipForward className="h-5 w-5" />
        </Button>
      </div>

      {/* Desktop 3-column player bar */}
      <div className="hidden md:grid md:grid-cols-[1fr_1.4fr_1fr] items-center gap-4 px-4 py-2.5">
        <div className="flex min-w-0 items-center gap-3">
          <Tooltip>
            <TooltipTrigger asChild>
              <button
                type="button"
                aria-label="Open the Ambient player"
                data-cover-flight="bar"
                onClick={() => setAmbientOpen(true)}
                className={cn(
                  "glint-bar-cover group relative h-12 w-12 shrink-0 overflow-hidden bg-muted shadow-sm cursor-pointer",
                  getCompactCoverShapeClass(coverShape, isPlaying)
                )}
              >
                <CrossfadeCover
                  src={track?.coverUrl}
                  alt=""
                  imgClassName="transition-transform duration-300 group-hover:scale-105"
                  fallback={
                    <div className="flex h-full w-full items-center justify-center text-muted-foreground">♪</div>
                  }
                />
              </button>
            </TooltipTrigger>
            <TooltipContent>Open the Ambient player</TooltipContent>
          </Tooltip>
          <div className="glint-bar-meta relative min-w-0 flex-1">
            <span
              aria-hidden="true"
              className="glint-hifi-led"
              data-playing={isPlaying ? "true" : "false"}
            />
            {track ? (
              <>
                <div className="flex min-w-0 items-center gap-1.5">
                  <p className="truncate text-sm font-medium"><PageLink page={pages.album} label="Open the album">{track.title}</PageLink></p>
                  {meaningfulSource && (
                    <Tooltip>
                      <TooltipTrigger asChild>
                        <span className="shrink-0 rounded-full border border-border/60 bg-muted/50 px-1.5 py-0.5 text-[10px] font-medium leading-none text-muted-foreground">
                          {sourceLabel}
                        </span>
                      </TooltipTrigger>
                      <TooltipContent>Playing from {sourceLabel}</TooltipContent>
                    </Tooltip>
                  )}
                </div>
                <p className="truncate text-xs text-muted-foreground"><PageLink page={pages.artist} label="Open the artist">{track.artist}</PageLink></p>
              </>
            ) : (
              <p className="text-xs text-muted-foreground">Play something in any app</p>
            )}
          </div>
        </div>

        <div className="flex flex-col items-center gap-1.5">
          <div className="glint-bar-transport flex items-center gap-2">
            {canShuffle && (
              <Tooltip>
                <TooltipTrigger asChild>
                  <Button aria-label="Shuffle" aria-pressed={shuffle}
                    variant="ghost"
                    size="icon-sm"
                    data-active={shuffle ? "true" : "false"}
                    className={cn("m3-toggle-btn glint-bar-btn", shuffle && "text-primary")}
                    onClick={toggleShuffle}
                  >
                    <Shuffle className="h-3.5 w-3.5" />
                  </Button>
                </TooltipTrigger>
                <TooltipContent>{shuffle ? "Shuffle on" : "Shuffle off"}</TooltipContent>
              </Tooltip>
            )}
            <Button title="Previous" variant="ghost" size="icon-sm" className="m3-tonal-btn glint-bar-btn" onClick={previousTrack}>
              <SkipBack className="h-4 w-4" />
            </Button>
            <PlayPauseButton isPlaying={isPlaying} onClick={togglePlay} size="md" className="glint-bar-play" />
            <Button title="Next" variant="ghost" size="icon-sm" className="m3-tonal-btn glint-bar-btn" onClick={nextTrack}>
              <SkipForward className="h-4 w-4" />
            </Button>
            {canShuffle && (
              <Tooltip>
                <TooltipTrigger asChild>
                  <Button aria-label={repeat === "track" ? "Repeat one" : repeat === "context" ? "Repeat all" : "Repeat off"}
                    variant="ghost"
                    size="icon-sm"
                    data-active={repeat !== "off" ? "true" : "false"}
                    className={cn("m3-toggle-btn glint-bar-btn", repeat !== "off" && "text-primary")}
                    onClick={cycleRepeat}
                  >
                    {repeat === "track" ? <Repeat1 className="h-3.5 w-3.5" /> : <Repeat className="h-3.5 w-3.5" />}
                  </Button>
                </TooltipTrigger>
                <TooltipContent>
                  {repeat === "track" ? "Repeat one" : repeat === "context" ? "Repeat all" : "Repeat off"}
                </TooltipContent>
              </Tooltip>
            )}
          </div>
          <div className="flex w-full max-w-md items-center gap-2">
            <span className="glint-bar-time w-9 text-right text-xs tabular-nums text-muted-foreground">
              {formatDuration(progressMs)}
            </span>
            <SeekBar />
            <EndTime />
          </div>
        </div>

        <div className="flex items-center justify-end gap-1">
          <TapeChip className="mr-1.5" />
          {/* Narrow windows only have room for the sleep timer */}
          {anyToolActive && (
            <div className={cn("mr-0.5 items-center gap-1", sleep ? "flex" : "hidden lg:flex")}>
              {playbackSpeed !== 1 && (
                <Tooltip>
                  <TooltipTrigger asChild>
                    <button
                      type="button"
                      onClick={() => setPracticeOpen(true)}
                      className="hidden h-6 shrink-0 items-center rounded-full border border-primary/30 bg-primary/10 px-2 text-[11px] font-semibold tabular-nums text-primary transition-colors hover:bg-primary/20 cursor-pointer lg:inline-flex"
                    >
                      {speedLabel}
                    </button>
                  </TooltipTrigger>
                  <TooltipContent>Playback speed: {speedLabel}</TooltipContent>
                </Tooltip>
              )}
              {equalizerOn && (
                <Tooltip>
                  <TooltipTrigger asChild>
                    <button
                      type="button"
                      onClick={() => {
                        if (hasDesktopPages() || isAndroidRuntime()) {
                          navigate({ type: "settings", tab: "sound" });
                        } else {
                          setThemeOpen(true);
                        }
                      }}
                      className="hidden h-6 shrink-0 items-center rounded-full border border-primary/30 bg-primary/10 px-2 text-[11px] font-semibold text-primary transition-colors hover:bg-primary/20 cursor-pointer lg:inline-flex"
                    >
                      EQ
                    </button>
                  </TooltipTrigger>
                  <TooltipContent>Equalizer active</TooltipContent>
                </Tooltip>
              )}
              {mixing && (
                <Tooltip>
                  <TooltipTrigger asChild>
                    <button
                      type="button"
                      onClick={openDecks}
                      className="hidden h-6 shrink-0 items-center whitespace-nowrap rounded-full border border-primary/30 bg-primary/10 px-2 text-[11px] font-semibold text-primary transition-colors hover:bg-primary/20 cursor-pointer lg:inline-flex"
                    >
                      Two decks
                    </button>
                  </TooltipTrigger>
                  <TooltipContent>Both records play on. Go back to them</TooltipContent>
                </Tooltip>
              )}
              {loopOn && (
                <Tooltip>
                  <TooltipTrigger asChild>
                    <button
                      type="button"
                      onClick={() => setPracticeOpen(true)}
                      className="hidden h-6 shrink-0 items-center rounded-full border border-primary/30 bg-primary/10 px-2 text-[11px] font-semibold text-primary transition-colors hover:bg-primary/20 cursor-pointer lg:inline-flex"
                    >
                      A–B
                    </button>
                  </TooltipTrigger>
                  <TooltipContent>
                    Looping {formatDuration(loopA)} → {formatDuration(loopB)}
                  </TooltipContent>
                </Tooltip>
              )}
              {sleep && (
                <Tooltip>
                  <TooltipTrigger asChild>
                    <button
                      type="button"
                      aria-label={sleep.full}
                      onClick={() => setSleepOpen(true)}
                      className="inline-flex h-6 shrink-0 items-center gap-1 rounded-full border border-primary/30 bg-primary/10 px-2 text-[11px] font-semibold tabular-nums text-primary transition-colors hover:bg-primary/20 cursor-pointer"
                    >
                      <Moon className="h-3 w-3" />
                      {sleep.short}
                    </button>
                  </TooltipTrigger>
                  <TooltipContent>{sleep.full}</TooltipContent>
                </Tooltip>
              )}
              {pomodoroRunning && (
                <Tooltip>
                  <TooltipTrigger asChild>
                    <button
                      type="button"
                      onClick={() => setFocusOpen(true)}
                      className="hidden h-6 shrink-0 items-center gap-1 rounded-full border border-primary/30 bg-primary/10 px-2 text-[11px] font-semibold tabular-nums text-primary transition-colors hover:bg-primary/20 cursor-pointer lg:inline-flex"
                    >
                      <Timer className="h-3 w-3" />
                      {pomoLabel}
                    </button>
                  </TooltipTrigger>
                  <TooltipContent>
                    {pomodoroMode === "focus" ? "Focus" : "Break"} timer running
                  </TooltipContent>
                </Tooltip>
              )}
            </div>
          )}
          {canPlayLocal() && <FavoriteButton />}
          {canPlayLocal() && <RatingButton />}
          <Tooltip>
            <TooltipTrigger asChild>
              <Button aria-label="Karaoke"
                aria-pressed={route.type === "lyrics"}
                variant="ghost"
                size="icon-sm"
                onClick={() => (route.type === "lyrics" ? goBack() : navigate({ type: "lyrics" }))}
                className={cn(route.type === "lyrics" && "text-primary")}
              >
                <Mic2 className="h-4 w-4" />
              </Button>
            </TooltipTrigger>
            <TooltipContent>Karaoke and lyrics</TooltipContent>
          </Tooltip>

          <SteerDj small className="max-xl:hidden" />
          {canReorder && (
            <Tooltip>
              <TooltipTrigger asChild>
                <Button aria-label="Up next"
                  aria-expanded={queueOpen}
                  variant="ghost"
                  size="icon-sm"
                  data-theme-morph-trigger="true"
                  onClick={() => {
                    setThemeOpen(false);
                    setEffectsOpen(false);
                    setQueueOpen((v) => !v);
                  }}
                  className={cn(queueOpen && "text-primary")}
                >
                  <ListMusic className="h-4 w-4" />
                </Button>
              </TooltipTrigger>
              <TooltipContent>Up next</TooltipContent>
            </Tooltip>
          )}

          {effectsWork && <EffectsButton open={effectsOpen} onClick={toggleEffects} />}

          <VolumeControl />

          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button aria-label="More" title="More" variant="ghost" size="icon-sm" className={cn(anyToolActive && "text-primary")}>
                <MoreHorizontal className="h-4 w-4" />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent
              align="end"
              side="top"
              onCloseAutoFocus={() => {
                // Wait until the menu has given focus back, so what opens next can take it
                const run = afterMenu.current;
                afterMenu.current = null;
                if (run) window.setTimeout(run);
              }}
            >
              {track && (
                <>
                  <DropdownMenuLabel>{track.title}</DropdownMenuLabel>
                  <DropdownMenuItem onSelect={() => (afterMenu.current = () => setNotesOpen(true))}><StickyNote /> Notes and bookmarks</DropdownMenuItem>
                  {canPlayLocal() && <PlayingRatingSubmenu />}
                  {moment.save && <DropdownMenuItem onSelect={() => (afterMenu.current = moment.save)}><Flag /> Save this moment</DropdownMenuItem>}
                  <DropdownMenuItem onSelect={() => (afterMenu.current = () => setLyricsOpen(true))}><PencilLine /> Change lyrics</DropdownMenuItem>
                  {hasCredits && <DropdownMenuItem onSelect={() => (afterMenu.current = () => setCreditsOpen(true))}><ScrollText /> View credits</DropdownMenuItem>}
                  {nerdStats && <DropdownMenuItem onSelect={() => (afterMenu.current = () => setDetailsOpen(true))}><Info /> Song details</DropdownMenuItem>}
                  <DropdownMenuItem onSelect={() => void openExternalUrl(track.spotifySearchUrl)}><ExternalLink /> Find this song on Spotify</DropdownMenuItem>
                  <DropdownMenuSeparator />
                  <DropdownMenuLabel>Player</DropdownMenuLabel>
                </>
              )}
              <DropdownMenuItem onSelect={() => (afterMenu.current = () => setSleepOpen(true))} className={cn(sleep && "text-primary")}><Moon /> Sleep timer</DropdownMenuItem>
              {canWake() && <DropdownMenuItem onSelect={() => (afterMenu.current = () => useWindowStore.getState().ask("alarm"))}><AlarmClock /> Alarm</DropdownMenuItem>}
              <DropdownMenuItem onSelect={() => (afterMenu.current = () => setPracticeOpen(true))} className={cn((loopOn || playbackSpeed !== 1) && "text-primary")}>
                {localActive ? <GraduationCap /> : <Repeat />} {practiceName(localActive)}
              </DropdownMenuItem>
              <DropdownMenuItem onSelect={() => (afterMenu.current = () => setFocusOpen(true))} className={cn(pomodoroRunning && "text-primary")}><Timer /> Focus timer</DropdownMenuItem>
              <DropdownMenuItem onSelect={() => (afterMenu.current = () => setThemeOpen(true))}><Palette /> Theme and layout</DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>

          {!isAndroidRuntime() && (
            <Tooltip>
              <TooltipTrigger asChild>
                <Button aria-label="Mini widget" variant="ghost" size="icon-sm" className="hidden lg:inline-flex" onClick={() => setMiniMode(true)}>
                  <PictureInPicture2 className="h-4 w-4" />
                </Button>
              </TooltipTrigger>
              <TooltipContent>Mini widget</TooltipContent>
            </Tooltip>
          )}

          <Tooltip>
            <TooltipTrigger asChild>
              <Button aria-label="Ambient player" variant="ghost" size="icon-sm" onClick={() => setAmbientOpen(true)}>
                <Maximize2 className="h-4 w-4" />
              </Button>
            </TooltipTrigger>
            <TooltipContent>Ambient player</TooltipContent>
          </Tooltip>
        </div>
      </div>

      <UpNextPanel open={queueOpen && canReorder} onClose={() => setQueueOpen(false)} />
      {effectsWork && <EffectsPanel open={effectsOpen} onClose={() => setEffectsOpen(false)} />}
      <PlayerThemePanel open={themeOpen} onClose={() => setThemeOpen(false)} />
      <SleepTimerDialog open={sleepOpen} onOpenChange={setSleepOpen} />
      <PracticeDialog open={practiceOpen} onOpenChange={setPracticeOpen} />
      <FocusTimerDialog open={focusOpen} onOpenChange={setFocusOpen} />
      {moment.dialog}
      <TrackNotesDialog track={track} open={notesOpen} onOpenChange={setNotesOpen} />
      <EditLyricsDialog open={lyricsOpen} onOpenChange={setLyricsOpen} />
      <LyricCardDialog open={cardOpen} onOpenChange={setCardOpen} />
      <SongCreditsDialog open={creditsOpen} onOpenChange={setCreditsOpen} />
      <TrackDetailsDialog open={detailsOpen} onOpenChange={setDetailsOpen} />
    </footer>
  );
}
