import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { getCurrentWindow } from "@tauri-apps/api/window";
import {
  AlarmClock,
  Disc3,
  ExternalLink,
  GraduationCap,
  Info,
  ListMusic,
  Maximize,
  Mic2,
  MicOff,
  Minimize,
  Minimize2,
  Moon,
  Minus,
  PencilLine,
  Play,
  Plus,
  RefreshCw,
  Repeat,
  Repeat1,
  ScrollText,
  Share2,
  Shuffle,
  SkipBack,
  SkipForward,
  SlidersHorizontal,
  Square,
  Flag,
  Star,
  StickyNote,
  Timer,
  Volume2,
  VolumeX,
  X,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { ScrollArea } from "@/components/ui/scroll-area";
import { Slider } from "@/components/ui/slider";
import { AmbientBackdrop, preloadAlbumVisuals } from "@/components/shared/AmbientBackdrop";
import { SongNote } from "@/components/party/SongNote";
import { EditLyricsDialog } from "@/components/shared/EditLyricsDialog";
import { EqualizerBars } from "@/components/shared/EqualizerBars";
import { LyricCardDialog } from "@/components/shared/LyricCardDialog";
import { SingleLineKaraoke } from "@/components/shared/SingleLineKaraoke";
import { SyncedLyrics } from "@/components/shared/SyncedLyrics";
import { FadeSwap } from "@/components/shared/FadeSwap";
import { FpsCounter } from "@/components/shared/FpsCounter";
import { SongCreditsDialog, useHasCredits } from "@/components/shared/SongCreditsDialog";
import { TrackDetailsDialog } from "@/components/shared/TrackDetailsDialog";
import { TrackNotesDialog } from "@/components/shared/TrackNotesDialog";
import { FavoriteButton } from "@/components/library/FavoriteButton";
import { RatingButton, RatingDialog } from "@/components/library/Rating";
import { usePlayingRating, useRatings } from "@/components/library/useRatings";
import { CompanionLibraryButton } from "@/components/deskthing/CompanionLibrary";
import { HostRemoteButton } from "@/components/deskthing/HostRemote";
import { PhoneEffectsButton } from "@/components/deskthing/PhoneEffects";
import { PhoneKaraokeButton } from "@/components/deskthing/PhoneKaraoke";
import { PhoneQuizButton } from "@/components/deskthing/PhoneQuiz";
import { DeskThingPlayer } from "@/components/deskthing/DeskThingPlayer";
import { EffectsButton, useAnyEffect } from "@/components/effects/EffectsButton";
import { EffectsPanel } from "@/components/effects/EffectsPanel";
import { AmbientCover } from "@/components/player/AmbientCover";
import { useSaveMoment } from "@/components/foryou/useSaveMoment";
import { FocusTimerDialog } from "@/components/player/FocusTimerDialog";
import { PracticeDialog } from "@/components/player/PracticeDialog";
import { SleepTimerDialog } from "@/components/player/SleepTimerDialog";
import { PlayPauseButton } from "@/components/player/PlayPauseButton";
import { ProgramNote } from "@/components/foryou/ProgramNote";
import { SteerDj } from "@/components/foryou/SteerDj";
import { JamUpNext } from "@/components/jam/JamQueue";
import { QueueActions } from "@/components/player/QueueActions";
import { QueueList } from "@/components/player/QueueList";
import { isJamOn, useJamStore } from "@/store/jamStore";
import { PlayerThemePanel } from "@/components/player/PlayerThemePanel";
import { ReactPrompt } from "@/components/player/ReactPrompt";
import { SeekRow } from "@/components/player/SeekRow";
import { StageLayout } from "@/components/player/StageLayout";
import { type PlayerTool, ToolSheet } from "@/components/player/ToolSheet";
import { useAudioDetails } from "@/hooks/useAudioDetails";
import { useFullscreen } from "@/hooks/useFullscreen";
import { useIdleControls } from "@/hooks/useIdleControls";
import { useKeepAwake } from "@/hooks/useKeepAwake";
import { useMediaQuery } from "@/hooks/useMediaQuery";
import { usePhoneLandscape } from "@/hooks/usePhoneLandscape";
import { useShownTrack } from "@/hooks/useShownTrack";
import { useSleepLabel } from "@/hooks/useSleepLabel";
import { flyCover } from "@/lib/coverFlight";
import { coverReady } from "@/lib/coverReady";
import { allowOnPhone } from "@/lib/android/phone";
import { practiceName, useEffectsWork } from "@/lib/effects/available";
import { startKaraoke, stopKaraoke } from "@/lib/effects/karaoke";
import { useReducedMotion } from "@/lib/motion";
import { usePartyStore } from "@/lib/party/partyStore";
import {
  canPlayLocal,
  isAndroidRuntime,
  isMainWindow,
  isTauriRuntime,
  openExternalUrl,
} from "@/lib/runtime";
import { cn } from "@/lib/utils";
import { canWake } from "@/store/alarmStore";
import {
  useAppStore,
} from "@/store/appStore";
import { useEffectsStore } from "@/store/effectsStore";
import { useExtrasStore } from "@/store/extrasStore";
import { useMessageStore } from "@/store/messageStore";
import { canShuffleAndRepeat, type CompanionTrack, usePlayerStore } from "@/store/playerStore";
import { useAskedWindow, useWindowStore } from "@/store/windowStore";

export function AmbientNowPlaying({ locked = false }: { locked?: boolean }) {
  // Kept out here, because turning the phone swaps the whole player and shouldn't lose what someone is writing
  const [editing, setEditing] = useState(false);
  const isOpen = useAppStore((s) => s.ambientOpen) || locked;
  return (
    <>
      <AmbientScreen locked={locked} editingLyrics={editing} onEditLyrics={() => setEditing(true)} />
      <EditLyricsDialog open={editing && isOpen} onOpenChange={setEditing} />
    </>
  );
}

function AmbientScreen({ locked, editingLyrics, onEditLyrics }: { locked: boolean; editingLyrics: boolean; onEditLyrics: () => void }) {
  const open = useAppStore((s) => s.ambientOpen);
  const setOpen = useAppStore((s) => s.setAmbientOpen);
  const coverShape = useAppStore((s) => s.coverShape);
  const widgetLayout = useAppStore((s) => s.widgetLayout);
  const pillSingleLyric = useAppStore((s) => s.pillSingleLyric);
  const animateWidgetLyrics = useAppStore((s) => s.animateWidgetLyrics);

  const track = usePlayerStore((s) => s.track);
  const isPlaying = usePlayerStore((s) => s.isPlaying);
  const sourceLabel = usePlayerStore((s) => s.sourceLabel);
  const androidNeedsPermission = usePlayerStore((s) => s.androidNeedsPermission);
  const shuffle = usePlayerStore((s) => s.shuffle);
  const repeat = usePlayerStore((s) => s.repeat);
  const queue = usePlayerStore((s) => s.queue);
  const previousTracks = usePlayerStore((s) => s.previousTracks);
  const soloistStatus = usePlayerStore((s) => s.soloistStatus);
  const togglePlay = usePlayerStore((s) => s.togglePlay);
  const nextTrack = usePlayerStore((s) => s.nextTrack);
  const previousTrack = usePlayerStore((s) => s.previousTrack);
  const toggleShuffle = usePlayerStore((s) => s.toggleShuffle);
  const cycleRepeat = usePlayerStore((s) => s.cycleRepeat);
  const refreshQueue = usePlayerStore((s) => s.refreshQueue);
  const addToQueue = usePlayerStore((s) => s.addToQueue);
  const playTrackUri = usePlayerStore((s) => s.playTrackUri);

  const lyricsOpen = useAppStore((s) => s.ambientLyrics);
  const setLyricsOpen = useAppStore((s) => s.setAmbientLyrics);
  const autoHide = useAppStore((s) => s.ambientAutoHide);
  const localActive = usePlayerStore((s) => s.localActive);
  const queueEditable = (canPlayLocal() && localActive) || (isMainWindow() && soloistStatus === "connected");
  // On Android, the queue only works for Glint's own music
  // While a Jam is on, its own queue says what's next
  const inJam = useJamStore(isJamOn);
  const jamCount = useJamStore((s) => s.queue.length);
  const waiting = inJam ? jamCount : queue.length;
  const canReorder = !isAndroidRuntime() || localActive || inJam;
  const canShuffle = usePlayerStore(canShuffleAndRepeat);
  const [queueOpen, setQueueOpen] = useState(false);
  const [sleepOpen, setSleepOpen] = useState(false);
  const [practiceOpen, setPracticeOpen] = useState(false);
  const [focusOpen, setFocusOpen] = useState(false);
  const [moreOpen, setMoreOpen] = useState(false);
  const loopOn = useExtrasStore((s) => s.loopB !== null && s.loopTrackId === track?.id);
  const focusing = useExtrasStore((s) => s.pomodoroRunning);
  const [notesOpen, setNotesOpen] = useState(false);
  const moment = useSaveMoment();
  const [ratingOpen, setRatingOpen] = useState(false);
  const canRate = usePlayingRating() !== null && canPlayLocal();
  const rates = useRatings().size > 0;
  const sleep = useSleepLabel();
  const [detailsOpen, setDetailsOpen] = useState(false);
  const [creditsOpen, setCreditsOpen] = useState(false);
  const hasCredits = useHasCredits();
  const nerdStats = useAppStore((s) => s.nerdStats);
  const [cardOpen, setCardOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [effectsOpen, setEffectsOpen] = useState(false);
  const effectsWork = useEffectsWork();
  const effectsOn = useAnyEffect();
  const karaokeOn = useEffectsStore((s) => s.effects.lessVocals > 0);
  const small = useMediaQuery("(max-width: 639px)");
  const menuTriggerRef = useRef<HTMLDivElement | null>(null);
  const [panelTop, setPanelTop] = useState(64);
  const isDesktopTauri = isTauriRuntime() && !isAndroidRuntime();
  const isAndroid = isAndroidRuntime();
  const [queueInput, setQueueInput] = useState("");
  const { show, showError } = useMessageStore.getState();
  const [queueFeedback, setQueueFeedback] = useState<string | null>(null);

  const updatePanelTop = () => {
    const rect = menuTriggerRef.current?.getBoundingClientRect();
    if (rect) setPanelTop(Math.round(rect.bottom + 8));
  };

  useEffect(() => {
    if (!settingsOpen && !effectsOpen) return;
    updatePanelTop();
    window.addEventListener("resize", updatePanelTop);
    return () => window.removeEventListener("resize", updatePanelTop);
  }, [settingsOpen, effectsOpen]);

  const openEffects = () => {
    updatePanelTop();
    setSettingsOpen(false);
    setEffectsOpen(true);
  };

  const isOpen = locked || open;
  const hush = usePartyStore((s) => s.hush);
  const reducedMotion = useReducedMotion();
  const [mounted, setMounted] = useState(isOpen);
  const audioDetails = useAudioDetails(isOpen);
  const phoneLandscape = usePhoneLandscape();
  const shown = useShownTrack();
  const nextCover = queue[0]?.coverUrl;
  const fullscreen = useFullscreen(isOpen);
  const { on: isFull, set: setFull } = fullscreen;
  const shellRef = useRef<HTMLDivElement | null>(null);
  const lyricsRef = useRef<HTMLDivElement | null>(null);
  // The web player is often just the remote on someone's phone
  useKeepAwake(isOpen && isPlaying && !locked, false);

  useEffect(() => {
    if (!isOpen || !nextCover) return;
    preloadAlbumVisuals(nextCover);
    void coverReady(nextCover);
  }, [isOpen, nextCover]);

  useEffect(() => {
    if (isOpen) {
      setMounted(true);
      return;
    }
    const timer = window.setTimeout(() => setMounted(false), reducedMotion ? 120 : 180);
    return () => window.clearTimeout(timer);
  }, [isOpen, reducedMotion]);

  // The cover grows out of the player bar, and goes back into it
  useLayoutEffect(() => {
    if (mounted && !locked && shellRef.current) flyCover(isOpen ? "open" : "close", shellRef.current);
  }, [mounted, isOpen, locked]);

  useEffect(() => {
    if (!isOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      // An open panel or dialog takes Escape for itself
      if (e.key !== "Escape" || e.defaultPrevented) return;
      if (queueOpen) setQueueOpen(false);
      else if (isFull) void setFull(false);
      else if (!locked) setOpen(false);
      else return;
      e.preventDefault();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [isOpen, locked, queueOpen, setOpen, isFull, setFull]);

  useAskedWindow(
    {
      queue: () => setQueueOpen(true),
      effects: openEffects,
      sleep: () => setSleepOpen(true),
      practice: () => setPracticeOpen(true),
      focus: () => setFocusOpen(true),
      notes: () => setNotesOpen(true),
      lyrics: onEditLyrics,
      card: () => setCardOpen(true),
      credits: () => setCreditsOpen(true),
    },
    isOpen && !phoneLandscape
  );

  const controls = useIdleControls(
    isOpen && !phoneLandscape && autoHide && isPlaying && !androidNeedsPermission && !settingsOpen && !effectsOpen && !queueOpen && !sleepOpen && !practiceOpen && !focusOpen && !moreOpen && !notesOpen && !ratingOpen && !moment.dialog && !cardOpen && !detailsOpen && !creditsOpen && !editingLyrics
  );

  if (!mounted) return null;

  // Sideways phones get the DeskThing layout, which puts lyrics beside the track
  if (phoneLandscape) {
    return (
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Now playing"
        data-state={isOpen ? "open" : "closing"}
        inert={!isOpen}
        className="ambient-shell fixed inset-0 z-50"
      >
        <DeskThingPlayer
          surface="ambient"
          className="pt-[var(--safe-top)] pr-[var(--safe-right)] pb-[var(--safe-bottom)] pl-[var(--safe-left)]"
        />
        <div className="absolute right-[calc(0.25rem+var(--safe-right))] top-[calc(0.25rem+var(--safe-top))] z-20 flex items-center gap-0.5 rounded-full bg-black/35">
          {canPlayLocal() && <FavoriteButton />}
          {track && (
            <Button variant="ghost" size="icon-sm" aria-label="Change lyrics" className="h-8 w-8 rounded-full" onClick={onEditLyrics}>
              <PencilLine className="h-4 w-4" />
            </Button>
          )}
          {!locked && (
            <Button variant="ghost" size="icon-sm" aria-label="Close player" className="h-8 w-8 rounded-full" onClick={() => setOpen(false)}>
              <X className="h-4 w-4" />
            </Button>
          )}
        </div>
      </div>
    );
  }

  const effectiveShape = widgetLayout === "vinyl-card" ? "vinyl" : coverShape;
  const renderTransport = (compactBtns = false) => (
    <div className="ambient-chrome flex items-center justify-center">
      <div className="glint-bar-transport flex items-center justify-center gap-3">
        {canShuffle && (
          <Button
            variant="ghost"
            size="icon"
            data-active={shuffle ? "true" : "false"}
            className={cn("m3-toggle-btn glint-bar-btn h-9 w-9 rounded-full", shuffle && "text-primary")}
            onClick={toggleShuffle}
            title={shuffle ? "Shuffle on" : "Shuffle off"}
          >
            <Shuffle className="h-4 w-4" />
          </Button>
        )}
        <Button title="Previous"
          variant="ghost"
          size="icon"
          className={cn("m3-tonal-btn glint-bar-btn rounded-full", compactBtns ? "h-10 w-10" : "h-11 w-11")}
          onClick={previousTrack}
        >
          <SkipBack className={compactBtns ? "h-4 w-4" : "h-5 w-5"} />
        </Button>
        <PlayPauseButton
          isPlaying={isPlaying}
          onClick={togglePlay}
          size={compactBtns ? "md" : "lg"}
          className="glint-bar-play shadow-lg"
        />
        <Button title="Next"
          variant="ghost"
          size="icon"
          className={cn("m3-tonal-btn glint-bar-btn rounded-full", compactBtns ? "h-10 w-10" : "h-11 w-11")}
          onClick={nextTrack}
        >
          <SkipForward className={compactBtns ? "h-4 w-4" : "h-5 w-5"} />
        </Button>
        {canShuffle && (
          <Button
            variant="ghost"
            size="icon"
            data-active={repeat !== "off" ? "true" : "false"}
            className={cn("m3-toggle-btn glint-bar-btn h-9 w-9 rounded-full", repeat !== "off" && "text-primary")}
            onClick={cycleRepeat}
            title={repeat === "track" ? "Repeat one" : repeat === "context" ? "Repeat all" : "Repeat off"}
          >
            {repeat === "track" ? <Repeat1 className="h-4 w-4" /> : <Repeat className="h-4 w-4" />}
          </Button>
        )}
      </div>
    </div>
  );

  const toggleLyrics = () => {
    setLyricsOpen(!lyricsOpen);
    // In a low window they're below the card, so go there once they've opened
    if (!lyricsOpen) window.setTimeout(() => lyricsRef.current?.scrollIntoView({ block: "nearest", behavior: reducedMotion ? "auto" : "smooth" }), 320);
  };
  // Everything has a name in "More". Beside it are only the lyrics, and what's on now, so it can be seen and turned off.
  const toolList: PlayerTool[] = [];
  // Stage has its own beside the volume
  if (widgetLayout === "split-karaoke") toolList.push({ label: lyricsOpen ? "Hide lyrics" : "Show lyrics", icon: Mic2, on: lyricsOpen, run: toggleLyrics, group: "Sing and play along", main: true });
  if (effectsWork) {
    toolList.push({ label: karaokeOn ? "Stop karaoke" : "Karaoke: quieter vocals, large lyrics", icon: MicOff, on: karaokeOn, run: karaokeOn ? stopKaraoke : startKaraoke, group: "Sing and play along", main: karaokeOn });
    // Bigger windows have it at the top
    if (small) toolList.push({ label: "Effects, speed and pitch", icon: Disc3, on: effectsOn, run: openEffects, group: "Sing and play along" });
  }
  // In a browser, timers, notes and moments would only live in that page, and song details need the computer's files
  if (!locked && track) {
    toolList.push({ label: practiceName(localActive), icon: localActive ? GraduationCap : Repeat, text: loopOn ? "A–B" : undefined, on: loopOn, run: () => setPracticeOpen(true), group: "Sing and play along", main: loopOn });
  }
  if (track) {
    // Whoever rates songs has the stars beside the heart, where there's room
    if (canRate && (small || !rates)) toolList.push({ label: "Rate this song", icon: Star, run: () => setRatingOpen(true), group: "This song" });
    if (!locked) toolList.push({ label: "Notes and bookmarks", icon: StickyNote, run: () => setNotesOpen(true), group: "This song" });
    if (!locked && moment.save) toolList.push({ label: "Save this moment", icon: Flag, run: moment.save, group: "This song" });
    toolList.push({ label: "Change lyrics", icon: PencilLine, run: onEditLyrics, group: "This song" });
    toolList.push({ label: "Share a lyric card", icon: Share2, run: () => setCardOpen(true), group: "This song" });
    if (hasCredits) toolList.push({ label: "View credits", icon: ScrollText, run: () => setCreditsOpen(true), group: "This song" });
    if (!locked && nerdStats) toolList.push({ label: "Song details", icon: Info, run: () => setDetailsOpen(true), group: "This song" });
    toolList.push({ label: "Find this song on Spotify", icon: ExternalLink, run: () => openExternalUrl(track.spotifySearchUrl), group: "This song" });
  }
  if (!locked) {
    toolList.push({ label: sleep?.full ?? "Sleep timer", icon: Moon, text: sleep?.short, on: sleep ? true : undefined, run: () => setSleepOpen(true), group: "Player", main: Boolean(sleep) });
    if (canWake()) toolList.push({ label: "Alarm", icon: AlarmClock, run: () => useWindowStore.getState().ask("alarm"), group: "Player" });
    toolList.push({ label: "Focus timer", icon: Timer, on: focusing, run: () => setFocusOpen(true), group: "Player" });
  }
  if (small && fullscreen.supported) {
    toolList.push({ label: isFull ? "Leave full screen" : "Full screen", icon: isFull ? Minimize : Maximize, run: () => void setFull(!isFull), group: "Player" });
  }

  const tools = (
    <>
      {canPlayLocal() && <FavoriteButton />}
      {canPlayLocal() && !small && <RatingButton />}
      {toolList.filter((tool) => tool.main).map((tool) => (
        <Button key={tool.icon.displayName} title={tool.label} variant="ghost" size="icon-sm" className={cn(tool.on && "text-primary", tool.text && "w-auto gap-1 px-2 text-xs font-semibold tabular-nums")} onClick={tool.run}>
          <tool.icon className="h-4 w-4" />
          {tool.text}
        </Button>
      ))}
      {toolList.some((tool) => !tool.main) && <ToolSheet tools={toolList.filter((tool) => !tool.main)} sheet={small} open={moreOpen} onOpenChange={setMoreOpen} />}
    </>
  );

  /** The same extras in every layout. Split Karaoke has the volume under the play button instead. */
  const renderTools = (divided = true, withVolume = true) => (
    <div className={cn("ambient-chrome @container w-full", divided && "border-t border-border/60 pt-3")}>
      {/* On one row when everything fits, or else the volume gets a full row of its own */}
      <div className="flex flex-col gap-2 @md:flex-row @md:items-center @md:justify-between @md:gap-4">
        <div className={cn("flex flex-wrap items-center gap-1", withVolume ? "justify-between" : "w-full justify-center gap-3")}>
          {tools}
        </div>
        {withVolume && <VolumeControl className="w-full @md:w-36 @md:shrink-0" />}
      </div>
    </div>
  );

  /** `fit` makes the panel exactly as tall as the card beside it. */
  const renderQueuePanel = (fit = false) => (
    <aside
      inert={!queueOpen}
      data-open={queueOpen ? "true" : "false"}
      className={cn(
        "queue-morph-panel relative hidden lg:grid shrink-0 min-h-0",
        !fit && "h-full max-h-[72vh]",
        queueOpen ? "pointer-events-auto" : "pointer-events-none"
      )}
    >
      <div className="min-w-0 min-h-0 overflow-hidden">
        <div className="relative h-full w-[396px] xl:w-[450px] pl-4 xl:pl-5">
          <div className={cn("queue-morph-inner flex flex-col overflow-hidden rounded-3xl", fit ? "absolute inset-y-0 left-4 xl:left-5 right-0" : "relative h-full w-full")}>
            <div aria-hidden className="glass-panel pointer-events-none absolute inset-0 rounded-[inherit]" />
            <div className="queue-morph-content relative z-10 flex h-full min-h-0 flex-col">
              <ScrollArea className="h-full w-full p-5">
                <div className="space-y-4">
                  <div className="flex items-center justify-between gap-2">
                    <div>
                      <h3 className="text-sm font-semibold text-foreground/75">
                        Up next
                      </h3>
                      <span className="text-xs text-muted-foreground">
                        {inJam ? "In the Jam" : localActive ? isAndroid ? "Music on this phone" : "Files on this computer" : soloistStatus === "connected" ? "Live via Spotify Soloist" : "Connect Soloist in Settings"}
                      </span>
                    </div>
                    <div className="flex items-center gap-1">
                      {!inJam && <QueueActions />}
                      {soloistStatus === "connected" && !localActive && !inJam && (
                        <Button
                          variant="ghost"
                          size="sm"
                          className="h-7 rounded-full px-2.5 text-xs"
                          onClick={refreshQueue}
                        >
                          <RefreshCw className="h-3 w-3" />
                          Refresh
                        </Button>
                      )}
                      <Button
                        variant="ghost"
                        size="icon-sm"
                        className="h-7 w-7 rounded-full"
                        onClick={() => setQueueOpen(false)}
                        title="Close up next"
                      >
                        <X className="h-3.5 w-3.5" />
                      </Button>
                    </div>
                  </div>
                  {!inJam && <SteerDj />}
                  {!inJam && <ProgramNote />}

                  {/* Add to Queue form */}
                  {soloistStatus === "connected" && !localActive && !inJam && (
                    <form
                      onSubmit={(e) => {
                        e.preventDefault();
                        const res = addToQueue(queueInput);
                        if (res.ok) {
                          setQueueInput("");
                          setQueueFeedback(null);
                          show("Added to the queue");
                        } else {
                          setQueueFeedback(res.error ?? "Could not add track.");
                        }
                      }}
                      className="space-y-1.5"
                    >
                      <div className="flex items-center gap-2">
                        <Input
                          value={queueInput}
                          onChange={(e) => setQueueInput(e.target.value)}
                          aria-label="Spotify song link"
                          placeholder="Paste a Spotify song link"
                          className="h-8 bg-foreground/5 text-xs border-border/70"
                        />
                        <Button type="submit" size="sm" className="h-8 rounded-full px-3 text-xs shrink-0">
                          <Plus className="h-3.5 w-3.5" />
                          Queue
                        </Button>
                      </div>
                      {queueFeedback && (
                        <p role="alert" className="text-xs text-destructive">{queueFeedback}</p>
                      )}
                    </form>
                  )}

                  {inJam ? (
                    <JamUpNext />
                  ) : queue.length === 0 ? (
                    <div className="flex flex-col items-center justify-center gap-2 py-14 text-center text-sm text-muted-foreground">
                      <ListMusic className="h-8 w-8 opacity-40" />
                      <p>
                        {localActive
                          ? "Nothing up next. Add songs from your library."
                          : soloistStatus === "connected"
                          ? "Nothing up next on Spotify."
                          : "Play music from your library to see what's next. For Spotify, connect Soloist in Settings."}
                      </p>
                    </div>
                  ) : (
                    <QueueList editable={queueEditable} />
                  )}

                  {previousTracks.length > 0 && (
                    <div className="space-y-2 pt-3 border-t border-border/60">
                      <h4 className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                        Recently played
                      </h4>
                      <div className="space-y-1.5">
                        {previousTracks.slice(0, 6).map((item, idx) => (
                          <div
                            key={`prev-${item.id}-${idx}`}
                            className="group flex items-center gap-3 rounded-xl border border-border/50 bg-foreground/[0.04] px-3 py-2 hover:bg-foreground/10 transition-colors"
                          >
                            <div className="list-cover h-8 w-8 shrink-0 overflow-hidden bg-muted/40">
                              {item.coverUrl ? (
                                <img src={item.coverUrl} alt="" className="h-full w-full object-cover" />
                              ) : (
                                <div className="flex h-full w-full items-center justify-center text-xs text-muted-foreground">♪</div>
                              )}
                            </div>
                            <div className="min-w-0 flex-1">
                              <p className="truncate text-xs font-medium">{item.title}</p>
                              <p className="truncate text-xs text-foreground/60">{item.artist}</p>
                            </div>
                            {item.uri && (
                              <div className="flex items-center gap-1">
                                <Button
                                  variant="ghost"
                                  size="icon-sm"
                                  className="h-7 w-7 rounded-full"
                                  title="Add to queue"
                                  onClick={() => {
                                    const { ok, error } = addToQueue(item.uri!);
                                    if (ok) show(`Added “${item.title}” to the queue`);
                                    else if (error) showError(error);
                                  }}
                                >
                                  <Plus className="h-3.5 w-3.5" />
                                </Button>
                                <Button
                                  variant="ghost"
                                  size="icon-sm"
                                  className="h-7 w-7 rounded-full"
                                  title="Play again"
                                  onClick={() => playTrackUri(item.uri!)}
                                >
                                  <Play className="h-3 w-3 fill-current" />
                                </Button>
                              </div>
                            )}
                          </div>
                        ))}
                      </div>
                    </div>
                  )}
                </div>
              </ScrollArea>
            </div>
          </div>
        </div>
      </div>
    </aside>
  );

  const handleHeaderDrag = (e: React.MouseEvent) => {
    if (!isDesktopTauri || isFull || e.button !== 0) return;
    const target = e.target as HTMLElement | null;
    if (target?.closest("button, input, a, [data-no-drag='true']")) return;
    if (e.detail === 2) {
      getCurrentWindow().toggleMaximize().catch(() => {});
    } else {
      getCurrentWindow().startDragging().catch(() => {});
    }
  };

  return (
    <div
      ref={shellRef}
      role="dialog"
      aria-modal="true"
      aria-label="Now playing"
      data-state={isOpen ? "open" : "closing"}
      inert={!isOpen}
      data-controls={controls}
      className="ambient-shell fixed inset-0 z-50 flex flex-col overflow-hidden bg-background pt-[var(--safe-top)] pr-[var(--safe-right)] pb-[var(--safe-bottom)] pl-[var(--safe-left)] text-foreground"
    >
      <AmbientBackdrop coverUrl={shown?.coverUrl} isPlaying={isPlaying && !hush} />

      <div
        data-tauri-drag-region
        onMouseDown={handleHeaderDrag}
        className="ambient-chrome relative z-20 flex items-center justify-between px-4 sm:px-6 pt-3.5 pb-2 select-none"
      >
        <div className="flex items-center gap-2 min-w-0">
          <div
            data-tauri-drag-region
            className="glass-panel flex items-center gap-2 rounded-full px-3.5 py-1.5 text-xs text-foreground/85 opacity-80 hover:opacity-100 transition-opacity"
          >
            <EqualizerBars bars={3} className="h-3" />
            <span className="max-w-[140px] truncate">{sourceLabel}</span>
            {androidNeedsPermission && (
              <button
                type="button"
                onClick={() => void allowOnPhone("notifications")}
                className="ml-1 rounded-full bg-primary px-2 py-0.5 text-xs font-bold text-primary-foreground cursor-pointer"
              >
                Allow access
              </button>
            )}
          </div>
          {audioDetails && (
            <div
              title={`Sound output: ${audioDetails.outputDevice}`}
              className="glass-panel hidden sm:flex items-center gap-1.5 rounded-full px-3 py-1.5 font-mono text-xs font-semibold text-primary/95 opacity-85"
            >
              <span>{audioDetails.badge}</span>
            </div>
          )}
        </div>

        <div className="flex items-center gap-1.5">
          <div
            ref={menuTriggerRef}
            className="glass-panel flex items-center gap-0.5 rounded-full p-1 opacity-85 hover:opacity-100 transition-opacity"
          >
            {locked && <CompanionLibraryButton className="h-7 w-7" />}
            {locked && <HostRemoteButton className="h-7 w-7" />}
            {locked && <PhoneEffectsButton className="h-7 w-7" />}
            {locked && <PhoneQuizButton className="h-7 w-7" />}
            {locked && <PhoneKaraokeButton className="h-7 w-7" />}
            {/* The web player's own list only knows Soloist's queue */}
            {canReorder && !(locked && soloistStatus !== "connected") && (
              <Button
                variant={queueOpen ? "secondary" : "ghost"}
                size="sm"
                className={cn("h-7 rounded-full px-2.5 text-xs tabular-nums", queueOpen && "text-primary")}
                title="Up next"
                aria-label={waiting > 0 ? `Up next, ${waiting} ${waiting === 1 ? "song" : "songs"}` : "Up next"}
                aria-expanded={queueOpen}
                onClick={() => {
                  setSettingsOpen(false);
                  setEffectsOpen(false);
                  setQueueOpen((v) => !v);
                }}
              >
                <ListMusic className="h-3.5 w-3.5" />
                {waiting > 0 && waiting}
              </Button>
            )}
            {effectsWork && !small && (
              <EffectsButton
                named
                open={effectsOpen}
                className="h-7 rounded-full px-2.5 text-xs"
                onClick={() => {
                  updatePanelTop();
                  setSettingsOpen(false);
                  setEffectsOpen((v) => !v);
                }}
              />
            )}
            <Button
              variant={settingsOpen ? "secondary" : "ghost"}
              size="icon-sm"
              className={cn("rounded-full h-7 w-7", settingsOpen && "text-primary")}
              title="Theme and layout"
              aria-expanded={settingsOpen}
              data-theme-morph-trigger="true"
              onClick={() => {
                updatePanelTop();
                setEffectsOpen(false);
                setSettingsOpen((v) => !v);
              }}
            >
              <SlidersHorizontal className="h-3.5 w-3.5" />
            </Button>
            {fullscreen.supported && !small && (
              <Button
                variant="ghost"
                size="icon-sm"
                className="rounded-full h-7 w-7"
                title={isFull ? "Leave full screen" : "Full screen"}
                onClick={() => void setFull(!isFull)}
              >
                {isFull ? <Minimize className="h-3.5 w-3.5" /> : <Maximize className="h-3.5 w-3.5" />}
              </Button>
            )}
            {!locked && (
              <Button
                variant="ghost"
                size="icon-sm"
                className="rounded-full h-7 w-7"
                title="Close the Ambient player"
                onClick={() => setOpen(false)}
              >
                <Minimize2 className="h-3.5 w-3.5" />
              </Button>
            )}
          </div>

          {isDesktopTauri && (
            <div className="glass-panel flex items-center gap-0.5 rounded-full p-1 opacity-80 hover:opacity-100 transition-opacity">
              <button
                type="button"
                aria-label="Minimize window"
                onClick={() => getCurrentWindow().minimize().catch(() => {})}
                className="flex h-7 w-7 items-center justify-center rounded-full text-foreground/75 hover:bg-foreground/10 hover:text-foreground cursor-pointer"
              >
                <Minus className="h-3.5 w-3.5" />
              </button>
              <button
                type="button"
                aria-label="Maximize window"
                onClick={() => getCurrentWindow().toggleMaximize().catch(() => {})}
                className="flex h-7 w-7 items-center justify-center rounded-full text-foreground/75 hover:bg-foreground/10 hover:text-foreground cursor-pointer"
              >
                <Square className="h-3 w-3" />
              </button>
              <button
                type="button"
                aria-label="Close window"
                onClick={() => getCurrentWindow().close().catch(() => {})}
                className="flex h-7 w-7 items-center justify-center rounded-full text-foreground/75 hover:bg-rose-500/85 hover:text-white cursor-pointer"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </div>
          )}
        </div>
      </div>

      <div style={{ top: Math.max(0, panelTop - 10) }} className="pointer-events-none fixed inset-x-0 z-40">
        <PlayerThemePanel open={settingsOpen} onClose={() => setSettingsOpen(false)} placement="top-right" />
        {effectsWork && <EffectsPanel open={effectsOpen} onClose={() => setEffectsOpen(false)} placement="top-right" />}
      </div>

      {!locked && track && <ReactPrompt />}

      {widgetLayout === "stage" ? (
        <StageLayout
          track={shown}
          shape={coverShape}
          queueOpen={queueOpen && canReorder}
          queuePanel={canReorder && renderQueuePanel()}
          tools={tools}
          transport={renderTransport(true)}
          volume={<VolumeControl />}
          onEditLyrics={onEditLyrics}
        />
      ) : widgetLayout === "classic-deck" ? (
        <div
          key={widgetLayout}
          className="widget-switch-anim relative z-10 flex min-h-0 flex-1 items-center justify-center overflow-y-auto px-4 sm:px-8 pb-8"
        >
          <div className="glass-panel glint-ambient-deck my-auto grid w-full max-w-[880px] grid-cols-1 md:grid-cols-[290px_1fr] items-center gap-7 rounded-[26px] p-5 sm:p-7">
            <div className="flex justify-center">
              <AmbientCover
                coverUrl={shown?.coverUrl}
                shape={effectiveShape}
                size="h-[min(260px,28dvh)] w-[min(260px,28dvh)] sm:h-[290px] sm:w-[290px]"
                roundedClassName="rounded-[26px]"
                frameClassName="shadow-[0_20px_50px_rgba(0,0,0,0.6)]"
                noteClassName="text-6xl"
              />
            </div>

            <div className="flex min-w-0 flex-col gap-3.5 text-center md:text-left">
              <div className="text-xs font-bold uppercase tracking-[0.08em] text-primary">
                {sourceLabel}
              </div>
              <SongText track={shown} titleClassName="text-3xl sm:text-[34px] font-extrabold leading-snug" artistClassName="text-lg sm:text-[20px]" />

              {pillSingleLyric && (
                <div className="rounded-2xl border border-border/60 bg-foreground/[0.05] px-4 py-2.5 min-h-[44px] flex items-center justify-center md:justify-start">
                  <SingleLineKaraoke
                    animate={animateWidgetLyrics}
                    className="text-base sm:text-[18px] font-semibold text-foreground justify-center md:justify-start"
                  />
                </div>
              )}

              <SeekRow className="ambient-chrome space-y-1.5 pt-1" timeClassName="text-foreground/60" />

              {renderTransport(false)}
              {renderTools()}
            </div>
          </div>
          {canReorder && renderQueuePanel()}
        </div>
      ) : widgetLayout === "pill-player" ? (
        <div
          key={widgetLayout}
          className="widget-switch-anim relative z-10 flex min-h-0 flex-1 items-center justify-center overflow-y-auto px-4 sm:px-8 pb-8"
        >
          <div className="my-auto flex min-w-0 flex-1 max-w-3xl flex-col items-center justify-center gap-5">
            <div className="glass-panel glint-ambient-deck flex w-full flex-col sm:flex-row items-center gap-5 rounded-3xl sm:rounded-full px-6 py-5 shadow-2xl">
            <AmbientCover
              coverUrl={shown?.coverUrl}
              shape={effectiveShape}
              size="h-24 w-24"
              className="shrink-0"
              frameClassName="shadow-xl"
              noteClassName="text-3xl"
              compact
            />

            <div className="flex w-full min-w-0 flex-1 flex-col gap-2.5">
              <div className="flex flex-col sm:flex-row items-center justify-between gap-3 text-center sm:text-left">
                <SongText track={shown} titleClassName="text-xl font-bold" artistClassName="text-sm" />
                {renderTransport(true)}
              </div>
              <SeekRow className="ambient-chrome space-y-1" />
            </div>
          </div>

          {pillSingleLyric && (
            <div className="glass-panel flex w-full max-w-2xl min-h-[52px] items-center justify-center rounded-3xl px-7 py-3 text-center shadow-xl">
              <SingleLineKaraoke
                animate={animateWidgetLyrics}
                className="text-lg font-bold text-foreground/95"
              />
            </div>
          )}
          <div className="glass-panel w-full max-w-lg rounded-[26px] px-4 py-1.5">{renderTools(false)}</div>
          </div>
          {canReorder && renderQueuePanel()}
        </div>
      ) : widgetLayout === "big-art" || widgetLayout === "vinyl-card" ? (
        <div
          key={widgetLayout}
          className="widget-switch-anim relative z-10 flex min-h-0 flex-1 items-center justify-center overflow-y-auto px-4 sm:px-8 pb-8"
        >
          <div className="glass-panel glint-ambient-deck my-auto grid w-full max-w-4xl grid-cols-1 md:grid-cols-[auto_1fr] items-center gap-8 rounded-3xl p-6 sm:p-8 shadow-2xl">
            <AmbientCover
              coverUrl={shown?.coverUrl}
              shape={effectiveShape}
              size="h-[min(16rem,28dvh)] w-[min(16rem,28dvh)] sm:h-72 sm:w-72"
              className="mx-auto"
              shrinks
              turntable={widgetLayout === "vinyl-card"}
            />

            <div className="flex min-w-0 flex-col gap-5 text-center md:text-left">
              <SongText track={shown} album titleClassName="text-3xl font-extrabold leading-snug" artistClassName="text-base" />

              {pillSingleLyric && (
                <div className="rounded-2xl bg-foreground/[0.06] px-4 py-2.5">
                  <SingleLineKaraoke
                    animate={animateWidgetLyrics}
                    className="text-base font-bold text-foreground/95 justify-center md:justify-start"
                  />
                </div>
              )}

              <SeekRow className="ambient-chrome space-y-2" />

              {renderTransport(false)}

              {renderTools()}
            </div>
          </div>
          {canReorder && renderQueuePanel()}
        </div>
      ) : (
      <div
        key={widgetLayout}
        className="widget-switch-anim relative z-10 flex min-h-0 flex-1 flex-col items-center overflow-y-auto px-4 sm:px-6 pb-6 pt-2 lg:pt-0 lg:px-8"
      >
        <div data-lyrics={lyricsOpen} className="split-deck flex w-full shrink-0 flex-col items-center lg:my-auto lg:flex-row lg:items-stretch lg:justify-center">
        <div
          className={cn(
            "glass-panel glint-ambient-deck flex w-full max-w-lg flex-col items-center justify-center gap-5 rounded-3xl p-6 sm:p-8 transition-all duration-300",
            lyricsOpen && queueOpen
              ? "lg:w-[340px] xl:w-[375px] shrink-0"
              : lyricsOpen || queueOpen
              ? "lg:w-[380px] xl:w-[410px] shrink-0"
              : ""
          )}
        >
          <AmbientCover coverUrl={shown?.coverUrl} shape={effectiveShape} size="aspect-square w-full" className="split-cover" shrinks pausedLabel />

          <SongText track={shown} album className="w-full text-center" titleClassName="text-2xl font-bold" artistClassName="text-sm" />

          <SeekRow className="ambient-chrome w-full space-y-2" />

          {renderTransport(false)}

          {/* The number is as wide as the button, so the bar sits right under play */}
          <div className="ambient-chrome flex w-64 max-w-full items-center">
            <VolumeControl className="min-w-0 flex-1" showNumber />
          </div>

          {renderTools(true, false)}
        </div>

        <div
          ref={lyricsRef}
          inert={!lyricsOpen}
          className={cn(
            "relative flex shrink-0 overflow-hidden rounded-3xl transition-[width,height,margin,opacity,transform] duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] will-change-[width,opacity,transform]",
            lyricsOpen
              ? queueOpen
                ? "mt-4 lg:mt-0 h-[36vh] min-h-[210px] w-full max-w-lg lg:h-auto lg:w-[340px] xl:w-[390px] lg:ml-4 xl:ml-5 opacity-100 translate-x-0 scale-100 pointer-events-auto"
                : "mt-4 lg:mt-0 h-[36vh] min-h-[210px] w-full max-w-lg lg:h-auto lg:w-[380px] xl:w-[420px] lg:ml-5 opacity-100 translate-x-0 scale-100 pointer-events-auto"
              : "h-0 lg:h-auto w-0 ml-0 opacity-0 translate-x-3 scale-[0.97] pointer-events-none"
          )}
        >
          <div
            className={cn(
              "relative flex h-full w-full shrink-0 flex-col overflow-hidden rounded-3xl lg:absolute lg:inset-y-0 lg:left-0",
              queueOpen ? "lg:w-[340px] xl:w-[390px]" : "lg:w-[380px] xl:w-[420px]"
            )}
          >
            <div aria-hidden className="glass-panel pointer-events-none absolute inset-0 rounded-3xl" />
            <div className="relative z-10 flex h-full min-h-0 flex-col">
              <ScrollArea className="h-full px-6">
                <SyncedLyrics compact visible={lyricsOpen} onEdit={onEditLyrics} />
              </ScrollArea>
            </div>
          </div>
        </div>

        {canReorder && renderQueuePanel(true)}
        </div>
      </div>
      )}

      {queueOpen && canReorder && (
        <div
          className="fixed inset-0 z-40 flex items-end bg-black/55 backdrop-blur-sm lg:hidden"
          onClick={() => setQueueOpen(false)}
        >
          <div
            className="solid-panel flex max-h-[75vh] w-full flex-col rounded-t-3xl p-5 shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="mb-3 flex items-center gap-1">
              <h3 className="mr-auto text-sm font-semibold text-foreground/80">
                Up next
              </h3>
              {!inJam && <QueueActions />}
              <Button aria-label="Close up next"
                variant="ghost"
                size="icon-sm"
                className="h-7 w-7 rounded-full"
                onClick={() => setQueueOpen(false)}
              >
                <X className="h-4 w-4" />
              </Button>
            </div>
            {!inJam && <SteerDj className="mb-3" />}
            {!inJam && <ProgramNote className="mb-3" />}
            <ScrollArea className="flex-1 min-h-0">
              {inJam ? (
                <JamUpNext />
              ) : queue.length === 0 ? (
                <p className="py-10 text-center text-xs text-muted-foreground">
                  Nothing up next.
                </p>
              ) : (
                <QueueList editable={queueEditable} onPlay={() => setQueueOpen(false)} className="pb-4" />
              )}
            </ScrollArea>
          </div>
        </div>
      )}

      <SleepTimerDialog open={sleepOpen} onOpenChange={setSleepOpen} />
      <PracticeDialog open={practiceOpen} onOpenChange={setPracticeOpen} />
      <FocusTimerDialog open={focusOpen} onOpenChange={setFocusOpen} />
      {moment.dialog}
      <RatingDialog open={ratingOpen} onClose={() => setRatingOpen(false)} />
      <TrackNotesDialog track={track} open={notesOpen} onOpenChange={setNotesOpen} />
      <SongCreditsDialog open={creditsOpen} onOpenChange={setCreditsOpen} />
      <TrackDetailsDialog open={detailsOpen} onOpenChange={setDetailsOpen} />
      <FpsCounter />
      <LyricCardDialog open={cardOpen} onOpenChange={setCardOpen} />
    </div>
  );
}

interface SongTextProps {
  track: CompanionTrack | null;
  album?: boolean;
  className?: string;
  titleClassName: string;
  artistClassName: string;
}

/** Title and artist, which fade to the next song together with the cover. */
function SongText({ track, album = false, className, titleClassName, artistClassName }: SongTextProps) {
  return (
    <FadeSwap id={track?.id ?? ""} className={cn("min-w-0", className)} layerClassName="space-y-1">
      <h2 className={cn("line-clamp-3 break-words tracking-tight text-balance sm:block sm:truncate", titleClassName)}>{track?.title ?? "Waiting for music..."}</h2>
      <p className={cn("truncate text-foreground/75", artistClassName)}>{track?.artist ?? "Play any song to begin"}</p>
      {album && track?.album && <p className="truncate text-xs text-muted-foreground">{track.album}</p>}
      <SongNote song={track?.id} />
    </FadeSwap>
  );
}

function VolumeControl({ className = "w-36", showNumber = false }: { className?: string; showNumber?: boolean }) {
  const volumePercent = usePlayerStore((s) => s.volumePercent);
  const volumeKnown = usePlayerStore((s) => s.volumeKnown);
  const { setVolume, setVolumePreview, toggleMute } = usePlayerStore.getState();
  return (
    <>
      <div className={cn("flex items-center gap-2", className)}>
        <Button variant="ghost" size="icon-sm" onClick={toggleMute} title={volumePercent === 0 ? "Unmute" : "Mute"}>
          {volumePercent === 0 ? <VolumeX className="h-4 w-4 text-muted-foreground" /> : <Volume2 className="h-4 w-4 text-muted-foreground" />}
        </Button>
        <Slider
          aria-label="Volume"
          value={[volumePercent]}
          max={100}
          step={1}
          onValueChange={([v]) => setVolumePreview(v)}
          onValueCommit={([v]) => setVolume(v)}
        />
      </div>
      {showNumber && <span aria-hidden className="w-9 shrink-0 text-right text-xs tabular-nums text-foreground/60">{volumeKnown && volumePercent}</span>}
    </>
  );
}
