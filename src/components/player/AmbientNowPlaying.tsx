import { useEffect, useRef, useState } from "react";
import { getCurrentWindow } from "@tauri-apps/api/window";
import {
  AudioWaveform,
  ExternalLink,
  ListMusic,
  Mic2,
  Minimize2,
  Minus,
  Palette,
  Play,
  Plus,
  RefreshCw,
  Repeat,
  Repeat1,
  RotateCcw,
  Share2,
  Shuffle,
  SkipBack,
  SkipForward,
  SlidersHorizontal,
  Square,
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
import { AmbientBackdrop } from "@/components/shared/AmbientBackdrop";
import { CustomVisualizerStudio } from "@/components/shared/CustomVisualizerStudio";
import { EqualizerBars } from "@/components/shared/EqualizerBars";
import { LyricCardDialog } from "@/components/shared/LyricCardDialog";
import { SingleLineKaraoke } from "@/components/shared/SingleLineKaraoke";
import { SyncedLyrics } from "@/components/shared/SyncedLyrics";
import { TrackNotesDialog } from "@/components/shared/TrackNotesDialog";
import { VinylRecord } from "@/components/shared/VinylRecord";
import { PlaybackToolsDialog } from "@/components/player/PlaybackToolsDialog";
import { PlayPauseButton } from "@/components/player/PlayPauseButton";
import { PlayerThemePanel } from "@/components/player/PlayerThemePanel";
import { useAudioVisualizerStore } from "@/lib/audio/systemAudioVisualizer";
import { getCoverShapeClass } from "@/lib/coverShape";
import {
  getAndroidAudioHud,
  getAndroidBridge,
  getShizukuStatus,
  isAndroidRuntime,
  isTauriRuntime,
  openExternalUrl,
  parseShizukuExec,
  type AndroidAudioHud,
} from "@/lib/runtime";
import { cn, formatDuration } from "@/lib/utils";
import {
  BACKGROUND_EFFECT_OPTIONS,
  EQ_PRESETS,
  type EqPreset,
  type EqStyle,
  type VisualizerColorMode,
  useAppStore,
} from "@/store/appStore";
import { usePlayerStore } from "@/store/playerStore";

export function AmbientNowPlaying({ locked = false }: { locked?: boolean }) {
  const open = useAppStore((s) => s.ambientOpen);
  const setOpen = useAppStore((s) => s.setAmbientOpen);
  const coverShape = useAppStore((s) => s.coverShape);
  const widgetLayout = useAppStore((s) => s.widgetLayout);
  const pillSingleLyric = useAppStore((s) => s.pillSingleLyric);
  const animateWidgetLyrics = useAppStore((s) => s.animateWidgetLyrics);
  const lyricsOffsetMs = useAppStore((s) => s.lyricsOffsetMs);
  const setLyricsOffsetMs = useAppStore((s) => s.setLyricsOffsetMs);
  const backgroundEffect = useAppStore((s) => s.backgroundEffect);
  const setBackgroundEffect = useAppStore((s) => s.setBackgroundEffect);
  const visualizerOptions = useAppStore((s) => s.visualizerOptions);
  const setVisualizerOptions = useAppStore((s) => s.setVisualizerOptions);
  const resetVisualizerOptions = useAppStore((s) => s.resetVisualizerOptions);
  const eqStyle = useAppStore((s) => s.eqStyle);
  const setEqStyle = useAppStore((s) => s.setEqStyle);
  const eqPreset = useAppStore((s) => s.eqPreset);
  const setEqPreset = useAppStore((s) => s.setEqPreset);
  const eqBarCount = useAppStore((s) => s.eqBarCount);
  const setEqBarCount = useAppStore((s) => s.setEqBarCount);
  const eqMirrored = useAppStore((s) => s.eqMirrored);
  const setEqMirrored = useAppStore((s) => s.setEqMirrored);
  const eqPeakCaps = useAppStore((s) => s.eqPeakCaps);
  const setEqPeakCaps = useAppStore((s) => s.setEqPeakCaps);
  const shizukuDockMode = useAppStore((s) => s.shizukuDockMode);
  const shizukuDockDnd = useAppStore((s) => s.shizukuDockDnd);
  const visualizerActive = useAudioVisualizerStore((s) => s.active);
  const startVisualizer = useAudioVisualizerStore((s) => s.start);
  const stopVisualizer = useAudioVisualizerStore((s) => s.stop);

  const track = usePlayerStore((s) => s.track);
  const isPlaying = usePlayerStore((s) => s.isPlaying);
  const progressMs = usePlayerStore((s) => s.progressMs);
  const volumePercent = usePlayerStore((s) => s.volumePercent);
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
  const seek = usePlayerStore((s) => s.seek);
  const setProgressPreview = usePlayerStore((s) => s.setProgressPreview);
  const setVolume = usePlayerStore((s) => s.setVolume);
  const setVolumePreview = usePlayerStore((s) => s.setVolumePreview);
  const toggleMute = usePlayerStore((s) => s.toggleMute);
  const toggleShuffle = usePlayerStore((s) => s.toggleShuffle);
  const cycleRepeat = usePlayerStore((s) => s.cycleRepeat);
  const refreshQueue = usePlayerStore((s) => s.refreshQueue);
  const addToQueue = usePlayerStore((s) => s.addToQueue);
  const playTrackUri = usePlayerStore((s) => s.playTrackUri);

  const [lyricsOpen, setLyricsOpen] = useState(true);
  const [queueOpen, setQueueOpen] = useState(false);
  const [toolsOpen, setToolsOpen] = useState(false);
  const [notesOpen, setNotesOpen] = useState(false);
  const [cardOpen, setCardOpen] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const [themeOpen, setThemeOpen] = useState(false);
  const [vizStudioOpen, setVizStudioOpen] = useState(false);
  const [audioHud, setAudioHud] = useState<AndroidAudioHud | null>(null);
  const menuTriggerRef = useRef<HTMLDivElement | null>(null);
  const [menuAnchor, setMenuAnchor] = useState<{ top: number; right: number }>({ top: 64, right: 24 });
  const isDesktopTauri = isTauriRuntime() && !isAndroidRuntime();
  const isAndroid = isAndroidRuntime();
  const [queueInput, setQueueInput] = useState("");
  const [queueFeedback, setQueueFeedback] = useState<string | null>(null);

  const updateMenuAnchor = () => {
    const rect = menuTriggerRef.current?.getBoundingClientRect();
    if (!rect) return;
    setMenuAnchor({
      top: Math.round(rect.bottom + 8),
      right: Math.max(16, Math.round(window.innerWidth - rect.right)),
    });
  };

  useEffect(() => {
    if (!menuOpen && !themeOpen && !vizStudioOpen) return;
    updateMenuAnchor();
    const onResize = () => updateMenuAnchor();
    window.addEventListener("resize", onResize);
    return () => window.removeEventListener("resize", onResize);
  }, [menuOpen, themeOpen, vizStudioOpen]);

  const isOpen = locked || open;

  useEffect(() => {
    if (!isOpen || !isAndroid) return;
    const pollHud = () => setAudioHud(getAndroidAudioHud());
    pollHud();
    const id = window.setInterval(pollHud, 8000);
    return () => window.clearInterval(id);
  }, [isOpen, isAndroid]);

  useEffect(() => {
    if (!isAndroid) return;
    const bridge = getAndroidBridge();
    if (!bridge?.setImmersiveDockMode) return;
    if (isOpen && shizukuDockMode) {
      bridge.setImmersiveDockMode(true, shizukuDockDnd);
      return () => {
        bridge.setImmersiveDockMode?.(false, shizukuDockDnd);
      };
    }
    bridge.setImmersiveDockMode(false, false);
  }, [isOpen, isAndroid, shizukuDockMode, shizukuDockDnd]);

  useEffect(() => {
    if (!isOpen || locked) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(false);
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [isOpen, locked, setOpen]);

  if (!isOpen) return null;

  const effectiveShape = widgetLayout === "vinyl-card" ? "vinyl" : coverShape;
  const progressRatio =
    track && track.durationMs > 0 ? Math.min(1, Math.max(0, progressMs / track.durationMs)) : 0;

  const renderVolumeControl = (widthClass = "w-32") => (
    <div className={cn("flex items-center gap-2", widthClass)}>
      <Button variant="ghost" size="icon-sm" onClick={toggleMute} title={volumePercent === 0 ? "Unmute" : "Mute"}>
        {volumePercent === 0 ? (
          <VolumeX className="h-4 w-4 text-muted-foreground" />
        ) : (
          <Volume2 className="h-4 w-4 text-muted-foreground" />
        )}
      </Button>
      <Slider
        value={[volumePercent]}
        max={100}
        step={1}
        onValueChange={([v]) => setVolumePreview(v)}
        onValueCommit={([v]) => setVolume(v)}
      />
    </div>
  );

  const renderTransport = (compactBtns = false) => (
    <div className="flex items-center justify-center gap-3">
      <Button
        variant="ghost"
        size="icon"
        data-active={shuffle ? "true" : "false"}
        className={cn("m3-toggle-btn h-9 w-9 rounded-full", shuffle && "text-primary")}
        onClick={toggleShuffle}
        title={shuffle ? "Shuffle On" : "Shuffle Off"}
      >
        <Shuffle className="h-4 w-4" />
      </Button>
      <Button
        variant="ghost"
        size="icon"
        className={cn("m3-tonal-btn rounded-full", compactBtns ? "h-10 w-10" : "h-11 w-11")}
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
      <Button
        variant="ghost"
        size="icon"
        className={cn("m3-tonal-btn rounded-full", compactBtns ? "h-10 w-10" : "h-11 w-11")}
        onClick={nextTrack}
      >
        <SkipForward className={compactBtns ? "h-4 w-4" : "h-5 w-5"} />
      </Button>
      <Button
        variant="ghost"
        size="icon"
        data-active={repeat !== "off" ? "true" : "false"}
        className={cn("m3-toggle-btn h-9 w-9 rounded-full", repeat !== "off" && "text-primary")}
        onClick={cycleRepeat}
        title={repeat === "track" ? "Repeat One" : repeat === "context" ? "Repeat All" : "Repeat Off"}
      >
        {repeat === "track" ? <Repeat1 className="h-4 w-4" /> : <Repeat className="h-4 w-4" />}
      </Button>
    </div>
  );

  const renderQueuePanel = () => (
    <aside
      aria-hidden={!queueOpen}
      data-open={queueOpen ? "true" : "false"}
      className={cn(
        "queue-morph-panel relative hidden lg:flex h-full max-h-[72vh] shrink-0 overflow-hidden rounded-3xl transition-[width,margin,opacity,transform] duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] will-change-[width,opacity,transform]",
        queueOpen
          ? "w-[380px] xl:w-[430px] ml-4 xl:ml-5 opacity-100 translate-x-0 scale-100 pointer-events-auto"
          : "w-0 ml-0 opacity-0 translate-x-4 scale-[0.97] pointer-events-none"
      )}
    >
      <div className="queue-morph-inner relative flex h-full w-[380px] xl:w-[430px] shrink-0 flex-col overflow-hidden rounded-[inherit]">
        <div aria-hidden className="glass-panel pointer-events-none absolute inset-0 rounded-[inherit]" />
        <div className="queue-morph-content relative z-10 flex h-full min-h-0 flex-col">
          <ScrollArea className="h-full w-full p-5">
            <div className="space-y-4">
              <div className="flex items-center justify-between gap-2">
                <div>
                  <h3 className="text-sm font-semibold uppercase tracking-wider text-foreground/75">
                    Up Next
                  </h3>
                  <span className="text-xs text-muted-foreground">
                    {soloistStatus === "connected" ? "Live via Spotify Soloist" : "Connect Soloist in Settings"}
                  </span>
                </div>
                <div className="flex items-center gap-1">
                  {soloistStatus === "connected" && (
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
                    title="Close Up Next"
                  >
                    <X className="h-3.5 w-3.5" />
                  </Button>
                </div>
              </div>

              {/* Add to Queue form */}
              {soloistStatus === "connected" && (
                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    const res = addToQueue(queueInput);
                    if (res.ok) {
                      setQueueInput("");
                      setQueueFeedback("Added to queue!");
                      window.setTimeout(() => setQueueFeedback(null), 2000);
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
                      placeholder="Paste Spotify track link or spotify:track: URI..."
                      className="h-8 bg-white/5 text-xs border-white/15"
                    />
                    <Button type="submit" size="sm" className="h-8 rounded-full px-3 text-xs shrink-0">
                      <Plus className="h-3.5 w-3.5" />
                      Queue
                    </Button>
                  </div>
                  {queueFeedback && (
                    <p className="text-[11px] text-primary">{queueFeedback}</p>
                  )}
                </form>
              )}

              {queue.length === 0 ? (
                <div className="flex flex-col items-center justify-center gap-2 py-14 text-center text-sm text-muted-foreground">
                  <ListMusic className="h-8 w-8 opacity-40" />
                  <p>
                    {soloistStatus === "connected"
                      ? "No upcoming tracks in the Soloist queue."
                      : isAndroid
                      ? "Your playback queue is managed by your active Android media app."
                      : "Start Spotify Soloist locally to manage your live Up Next queue."}
                  </p>
                </div>
              ) : (
                <div className="space-y-1.5">
                  {queue.map((item, idx) => (
                    <div
                      key={`${item.id}-${idx}`}
                      className="group flex items-center gap-3 rounded-2xl border border-white/10 bg-white/5 px-3 py-2 hover:bg-white/10 transition-colors"
                    >
                      <span className="w-5 text-center text-xs tabular-nums text-muted-foreground">
                        {idx + 1}
                      </span>
                      <div className="h-10 w-10 shrink-0 overflow-hidden rounded-lg bg-muted/40">
                        {item.coverUrl ? (
                          <img src={item.coverUrl} alt="" className="h-full w-full object-cover" />
                        ) : (
                          <div className="flex h-full w-full items-center justify-center text-xs text-muted-foreground">♪</div>
                        )}
                      </div>
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-1.5">
                          <p className="truncate text-sm font-medium">{item.title}</p>
                          {item.queueSource === "queue" && (
                            <span className="shrink-0 rounded-full bg-primary/20 px-1.5 py-0.5 text-[10px] font-semibold text-primary">
                              Queued
                            </span>
                          )}
                        </div>
                        <p className="truncate text-xs text-foreground/70">{item.artist}</p>
                      </div>
                      {item.durationMs > 0 && (
                        <span className="shrink-0 text-xs tabular-nums text-muted-foreground">
                          {formatDuration(item.durationMs)}
                        </span>
                      )}
                      {item.uri && (
                        <Button
                          variant="ghost"
                          size="icon-sm"
                          className="h-7 w-7 shrink-0 rounded-full opacity-75 group-hover:opacity-100"
                          title="Play now"
                          onClick={() => playTrackUri(item.uri!)}
                        >
                          <Play className="h-3.5 w-3.5 fill-current" />
                        </Button>
                      )}
                    </div>
                  ))}
                </div>
              )}

              {previousTracks.length > 0 && (
                <div className="space-y-2 pt-3 border-t border-white/10">
                  <h4 className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                    Previously Played
                  </h4>
                  <div className="space-y-1.5">
                    {previousTracks.slice(0, 6).map((item, idx) => (
                      <div
                        key={`prev-${item.id}-${idx}`}
                        className="group flex items-center gap-3 rounded-xl border border-white/5 bg-white/[0.03] px-3 py-2 hover:bg-white/10 transition-colors"
                      >
                        <div className="h-8 w-8 shrink-0 overflow-hidden rounded-md bg-muted/40">
                          {item.coverUrl ? (
                            <img src={item.coverUrl} alt="" className="h-full w-full object-cover" />
                          ) : (
                            <div className="flex h-full w-full items-center justify-center text-xs text-muted-foreground">♪</div>
                          )}
                        </div>
                        <div className="min-w-0 flex-1">
                          <p className="truncate text-xs font-medium">{item.title}</p>
                          <p className="truncate text-[11px] text-foreground/60">{item.artist}</p>
                        </div>
                        {item.uri && (
                          <div className="flex items-center gap-1">
                            <Button
                              variant="ghost"
                              size="icon-sm"
                              className="h-7 w-7 rounded-full"
                              title="Add to queue"
                              onClick={() => addToQueue(item.uri!)}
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
    </aside>
  );

  const handleHeaderDrag = (e: React.MouseEvent) => {
    if (!isDesktopTauri || e.button !== 0) return;
    const target = e.target as HTMLElement | null;
    if (target?.closest("button, input, a, [data-no-drag='true']")) return;
    if (e.detail === 2) {
      getCurrentWindow().toggleMaximize().catch(() => {});
    } else {
      getCurrentWindow().startDragging().catch(() => {});
    }
  };

  return (
    <div className="ambient-shell fixed inset-0 z-50 flex flex-col overflow-hidden bg-background text-foreground">
      <AmbientBackdrop coverUrl={track?.coverUrl} isPlaying={isPlaying} />

      <div
        data-tauri-drag-region
        onMouseDown={handleHeaderDrag}
        className="relative z-20 flex items-center justify-between px-4 sm:px-6 pt-3.5 pb-2 select-none"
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
                onClick={() => {
                  const status = getShizukuStatus();
                  if (status?.granted) {
                    const res = parseShizukuExec(
                      getAndroidBridge()?.shizukuGrantNotificationAccess?.()
                    );
                    if (res.ok) return;
                  }
                  getAndroidBridge()?.openNotificationAccessSettings();
                }}
                className="ml-1 rounded-full bg-primary px-2 py-0.5 text-[10px] font-bold text-primary-foreground cursor-pointer"
              >
                Grant Access
              </button>
            )}
          </div>
          {isAndroid && audioHud?.badge && (
            <div
              title={audioHud.privileged ? "Shizuku Hardware Audio Signal" : "Audio Output"}
              className="glass-panel hidden sm:flex items-center gap-1.5 rounded-full px-3 py-1.5 font-mono text-[10px] font-semibold text-primary/95 opacity-85"
            >
              <span>{audioHud.badge}</span>
            </div>
          )}
        </div>

        <div className="flex items-center gap-1.5">
          <div
            ref={menuTriggerRef}
            className="glass-panel flex items-center gap-0.5 rounded-full p-1 opacity-85 hover:opacity-100 transition-opacity"
          >
            <Button
              variant={menuOpen || themeOpen || vizStudioOpen ? "secondary" : "ghost"}
              size="icon-sm"
              className={cn(
                "rounded-full h-7 w-7",
                (menuOpen || themeOpen || vizStudioOpen) && "text-primary"
              )}
              title="Player Controls & Studio"
              onClick={() => {
                updateMenuAnchor();
                setThemeOpen(false);
                setVizStudioOpen(false);
                setMenuOpen((v) => !v);
              }}
            >
              <SlidersHorizontal className="h-3.5 w-3.5" />
            </Button>
            {!locked && (
              <Button
                variant="ghost"
                size="icon-sm"
                className="rounded-full h-7 w-7"
                title="Exit Ambient"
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
                className="flex h-7 w-7 items-center justify-center rounded-full text-foreground/75 hover:bg-white/10 hover:text-foreground cursor-pointer"
              >
                <Minus className="h-3.5 w-3.5" />
              </button>
              <button
                type="button"
                aria-label="Maximize window"
                onClick={() => getCurrentWindow().toggleMaximize().catch(() => {})}
                className="flex h-7 w-7 items-center justify-center rounded-full text-foreground/75 hover:bg-white/10 hover:text-foreground cursor-pointer"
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

      {/* Clean Unified Ambient Quick Menu (outside drag-region & flex header) */}
      {menuOpen && (
        <>
          <div
            className="fixed inset-0 z-30"
            onClick={() => setMenuOpen(false)}
          />
          <div
            style={{ top: menuAnchor.top, right: menuAnchor.right }}
            className="glass-panel fixed z-40 w-[268px] rounded-2xl p-2 shadow-2xl space-y-1 text-xs"
          >
              {widgetLayout === "split-karaoke" && (
                <button
                  type="button"
                  onClick={() => setLyricsOpen((v) => !v)}
                  className={cn(
                    "flex w-full items-center justify-between rounded-xl px-3 py-2 font-medium cursor-pointer transition-colors",
                    lyricsOpen ? "bg-primary/15 text-foreground" : "text-foreground/80 hover:bg-white/10"
                  )}
                >
                  <span className="flex items-center gap-2.5">
                    <Mic2 className="h-3.5 w-3.5 text-primary" />
                    Synced Lyrics
                  </span>
                  <span className="text-[10px] font-bold uppercase text-primary">
                    {lyricsOpen ? "On" : "Off"}
                  </span>
                </button>
              )}

              <div className="flex items-center justify-between rounded-xl bg-white/[0.04] px-3 py-1.5">
                <span className="text-[11px] text-muted-foreground">Lyrics Sync</span>
                <div className="flex items-center gap-1 tabular-nums text-[11px]">
                  <button
                    type="button"
                    className="rounded-md px-1.5 py-0.5 hover:bg-white/10 cursor-pointer"
                    onClick={() => setLyricsOffsetMs(lyricsOffsetMs - 200)}
                  >
                    −0.2s
                  </button>
                  <button
                    type="button"
                    title="Reset sync offset"
                    className={cn(
                      "rounded-md px-1.5 py-0.5 font-semibold cursor-pointer",
                      lyricsOffsetMs !== 0 ? "text-primary" : "text-muted-foreground"
                    )}
                    onClick={() => setLyricsOffsetMs(0)}
                  >
                    {lyricsOffsetMs >= 0
                      ? `+${(lyricsOffsetMs / 1000).toFixed(1)}s`
                      : `${(lyricsOffsetMs / 1000).toFixed(1)}s`}
                  </button>
                  <button
                    type="button"
                    className="rounded-md px-1.5 py-0.5 hover:bg-white/10 cursor-pointer"
                    onClick={() => setLyricsOffsetMs(lyricsOffsetMs + 200)}
                  >
                    +0.2s
                  </button>
                </div>
              </div>

              {!isAndroid && (
                <button
                  type="button"
                  onClick={() => {
                    setQueueOpen((v) => !v);
                    setMenuOpen(false);
                  }}
                  className={cn(
                    "flex w-full items-center justify-between rounded-xl px-3 py-2 font-medium cursor-pointer transition-colors",
                    queueOpen ? "bg-primary/15 text-foreground" : "text-foreground/80 hover:bg-white/10"
                  )}
                >
                  <span className="flex items-center gap-2.5">
                    <ListMusic className="h-3.5 w-3.5 text-primary" />
                    Up Next Queue
                  </span>
                  {queue.length > 0 && (
                    <span className="rounded-full bg-white/10 px-2 py-0.5 text-[10px] font-bold tabular-nums">
                      {queue.length}
                    </span>
                  )}
                </button>
              )}

              <button
                type="button"
                onClick={() => {
                  setMenuOpen(false);
                  setThemeOpen(false);
                  setVizStudioOpen(true);
                }}
                className="flex w-full items-center justify-between rounded-xl px-3 py-2 font-medium text-foreground/85 hover:bg-white/10 cursor-pointer transition-colors"
              >
                <span className="flex items-center gap-2.5">
                  <AudioWaveform className="h-3.5 w-3.5 text-primary" />
                  Visualizer Studio
                </span>
                <span className="text-[10px] capitalize text-muted-foreground">
                  {backgroundEffect}
                </span>
              </button>

              <button
                type="button"
                data-theme-morph-trigger="true"
                onClick={() => {
                  setMenuOpen(false);
                  setVizStudioOpen(false);
                  setThemeOpen(true);
                }}
                className="flex w-full items-center justify-between rounded-xl px-3 py-2 font-medium text-foreground/85 hover:bg-white/10 cursor-pointer transition-colors"
              >
                <span className="flex items-center gap-2.5">
                  <Palette className="h-3.5 w-3.5 text-primary" />
                  Theme &amp; Layout
                </span>
              </button>

              {track && (
                <button
                  type="button"
                  onClick={() => {
                    setMenuOpen(false);
                    setCardOpen(true);
                  }}
                  className="flex w-full items-center gap-2.5 rounded-xl px-3 py-2 font-medium text-foreground/85 hover:bg-white/10 cursor-pointer transition-colors"
                >
                  <Share2 className="h-3.5 w-3.5 text-primary" />
                  Share Lyric Card
                </button>
              )}
          </div>
        </>
      )}

      <div
        style={{ top: Math.max(0, menuAnchor.top - 10) }}
        className="pointer-events-none fixed inset-x-0 z-40"
      >
        <PlayerThemePanel
          open={themeOpen}
          onClose={() => setThemeOpen(false)}
          placement="top-right"
        />
      </div>

      {/* Realtime Popout Visualizer Studio (floating translucent panel so edits preview live behind it) */}
      {vizStudioOpen && (
        <div
          style={{ top: menuAnchor.top }}
          className="glass-panel fixed right-4 sm:right-6 z-40 flex w-[440px] max-w-[calc(100vw-2rem)] max-h-[82vh] flex-col overflow-hidden rounded-3xl shadow-2xl"
        >
            <div className="flex shrink-0 items-center justify-between gap-2 border-b border-white/10 px-4 py-3">
              <div className="flex items-center gap-2 text-sm font-bold">
                <AudioWaveform className="h-4 w-4 text-primary" />
                <span>Live Visualizer Studio</span>
              </div>
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => (visualizerActive ? stopVisualizer() : void startVisualizer())}
                  className={cn(
                    "inline-flex items-center gap-1 rounded-full border px-2.5 py-1 text-[10px] font-semibold cursor-pointer",
                    visualizerActive
                      ? "border-primary bg-primary/15 text-primary"
                      : "border-border/70 text-muted-foreground hover:bg-accent/50"
                  )}
                >
                  {visualizerActive ? "Live Audio On" : "Enable Audio"}
                </button>
                <Button
                  variant="ghost"
                  size="icon-sm"
                  className="h-7 w-7 rounded-full"
                  onClick={() => setVizStudioOpen(false)}
                >
                  <X className="h-3.5 w-3.5" />
                </Button>
              </div>
            </div>

            <div className="min-h-0 flex-1 overflow-y-auto">
              <div className="space-y-3.5 p-4">

            <div className="grid grid-cols-5 gap-1">
              {BACKGROUND_EFFECT_OPTIONS.map((fx) => (
                <button
                  key={fx.id}
                  type="button"
                  title={fx.desc}
                  onClick={() => setBackgroundEffect(fx.id)}
                  className={cn(
                    "rounded-lg border py-1.5 px-1 text-[10px] font-medium cursor-pointer transition-colors truncate",
                    backgroundEffect === fx.id
                      ? "border-primary bg-primary/15 text-foreground"
                      : "border-border/70 text-muted-foreground hover:bg-accent/50"
                  )}
                >
                  {fx.label}
                </button>
              ))}
            </div>

            {backgroundEffect !== "aurora" && (
              <div className="space-y-2 rounded-2xl border border-border/60 bg-background/30 p-3 text-[11px]">
                <div className="flex items-center justify-between">
                  <span className="font-semibold uppercase tracking-wider text-muted-foreground text-[10px]">
                    Realtime Tuning
                  </span>
                  <button
                    type="button"
                    onClick={resetVisualizerOptions}
                    className="inline-flex items-center gap-1 text-[10px] text-muted-foreground hover:text-foreground cursor-pointer"
                  >
                    <RotateCcw className="h-3 w-3" />
                    Reset
                  </button>
                </div>
                <div className="grid grid-cols-2 gap-x-3 gap-y-2">
                  <div className="space-y-1">
                    <div className="flex justify-between text-muted-foreground">
                      <span>Speed</span>
                      <span className="tabular-nums">{visualizerOptions.speed.toFixed(1)}×</span>
                    </div>
                    <Slider
                      value={[visualizerOptions.speed]}
                      min={0.3}
                      max={2.4}
                      step={0.1}
                      onValueChange={([v]) => setVisualizerOptions({ speed: v })}
                    />
                  </div>
                  <div className="space-y-1">
                    <div className="flex justify-between text-muted-foreground">
                      <span>Intensity</span>
                      <span className="tabular-nums">{visualizerOptions.intensity.toFixed(1)}×</span>
                    </div>
                    <Slider
                      value={[visualizerOptions.intensity]}
                      min={0.3}
                      max={2.4}
                      step={0.1}
                      onValueChange={([v]) => setVisualizerOptions({ intensity: v })}
                    />
                  </div>
                  <div className="space-y-1">
                    <div className="flex justify-between text-muted-foreground">
                      <span>Density</span>
                      <span className="tabular-nums">{visualizerOptions.density.toFixed(1)}×</span>
                    </div>
                    <Slider
                      value={[visualizerOptions.density]}
                      min={0.4}
                      max={2.0}
                      step={0.1}
                      onValueChange={([v]) => setVisualizerOptions({ density: v })}
                    />
                  </div>
                  <div className="space-y-1">
                    <div className="flex justify-between text-muted-foreground">
                      <span>Glow</span>
                      <span className="tabular-nums">{Math.round(visualizerOptions.glow * 100)}%</span>
                    </div>
                    <Slider
                      value={[visualizerOptions.glow]}
                      min={0.3}
                      max={1.5}
                      step={0.05}
                      onValueChange={([v]) => setVisualizerOptions({ glow: v })}
                    />
                  </div>
                </div>
                <div className="grid grid-cols-4 gap-1 pt-1">
                  {(
                    [
                      { id: "album", label: "Album" },
                      { id: "accent", label: "Accent" },
                      { id: "rainbow", label: "Rainbow" },
                      { id: "custom", label: "Custom" },
                    ] as { id: VisualizerColorMode; label: string }[]
                  ).map((m) => (
                    <button
                      key={m.id}
                      type="button"
                      onClick={() => setVisualizerOptions({ colorMode: m.id })}
                      className={cn(
                        "rounded-md border py-1 text-[10px] font-medium cursor-pointer",
                        visualizerOptions.colorMode === m.id
                          ? "border-primary bg-primary/15 text-foreground"
                          : "border-border/70 text-muted-foreground"
                      )}
                    >
                      {m.label}
                    </button>
                  ))}
                </div>
              </div>
            )}

            {backgroundEffect === "spectrum" && (
              <div className="space-y-2 rounded-2xl border border-border/60 bg-background/30 p-3 text-[11px]">
                <div className="flex items-center justify-between gap-2">
                  <span className="font-semibold uppercase tracking-wider text-muted-foreground text-[10px]">
                    Spectrum EQ Options
                  </span>
                  {eqPreset === "custom" && (
                    <span className="text-[10px] font-semibold text-primary">Custom Curve</span>
                  )}
                </div>
                <div className="grid grid-cols-5 gap-1">
                  {(
                    [
                      { id: "bars", label: "Bars" },
                      { id: "segmented", label: "LED" },
                      { id: "mirror", label: "Mirror" },
                      { id: "dots", label: "Dots" },
                      { id: "wave", label: "Curve" },
                    ] as { id: EqStyle; label: string }[]
                  ).map((s) => (
                    <button
                      key={s.id}
                      type="button"
                      onClick={() => setEqStyle(s.id)}
                      className={cn(
                        "rounded-lg border py-1 text-[11px] font-medium cursor-pointer transition-colors",
                        eqStyle === s.id
                          ? "border-primary bg-primary/15 text-foreground"
                          : "border-border/70 text-muted-foreground hover:bg-accent/50"
                      )}
                    >
                      {s.label}
                    </button>
                  ))}
                </div>
                <div className="grid grid-cols-5 gap-1">
                  {(Object.keys(EQ_PRESETS) as Exclude<EqPreset, "custom">[]).map((id) => (
                    <button
                      key={id}
                      type="button"
                      onClick={() => setEqPreset(id)}
                      className={cn(
                        "rounded-lg border py-1 text-[10px] font-medium cursor-pointer transition-colors truncate px-1",
                        eqPreset === id
                          ? "border-primary bg-primary/15 text-foreground"
                          : "border-border/70 text-muted-foreground hover:bg-accent/50"
                      )}
                    >
                      {EQ_PRESETS[id].label}
                    </button>
                  ))}
                </div>
                <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
                  <button
                    type="button"
                    onClick={() => setEqMirrored(!eqMirrored)}
                    className={cn(
                      "rounded-full border px-2.5 py-0.5 text-[10px] font-medium cursor-pointer",
                      eqMirrored
                        ? "border-primary bg-primary/15 text-primary"
                        : "border-border/70 text-muted-foreground"
                    )}
                  >
                    Mirrored: {eqMirrored ? "On" : "Off"}
                  </button>
                  <button
                    type="button"
                    onClick={() => setEqPeakCaps(!eqPeakCaps)}
                    className={cn(
                      "rounded-full border px-2.5 py-0.5 text-[10px] font-medium cursor-pointer",
                      eqPeakCaps
                        ? "border-primary bg-primary/15 text-primary"
                        : "border-border/70 text-muted-foreground"
                    )}
                  >
                    Peak Caps: {eqPeakCaps ? "On" : "Off"}
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      const sizes = [16, 24, 32, 48, 64];
                      const next = sizes[(sizes.indexOf(eqBarCount) + 1) % sizes.length];
                      setEqBarCount(next);
                    }}
                    className="rounded-full border border-border/70 px-2.5 py-0.5 text-[10px] font-medium text-foreground cursor-pointer"
                  >
                    Bars: {eqBarCount}
                  </button>
                </div>
              </div>
            )}

            {backgroundEffect === "custom" && <CustomVisualizerStudio />}
              </div>
            </div>
          </div>
        )}

      {widgetLayout === "classic-deck" ? (
        <div className="relative z-10 flex min-h-0 flex-1 items-center justify-center overflow-y-auto px-4 sm:px-8 pb-8">
          <div className="glass-panel grid w-full max-w-[880px] grid-cols-1 md:grid-cols-[290px_1fr] items-center gap-7 rounded-[26px] p-5 sm:p-7">
            <div className="flex justify-center">
              {effectiveShape === "vinyl" ? (
                <VinylRecord
                  coverUrl={track?.coverUrl}
                  isPlaying={isPlaying}
                  progressRatio={progressRatio}
                  discClassName="h-[260px] w-[260px] sm:h-[290px] sm:w-[290px]"
                />
              ) : (
                <div
                  className={cn(
                    "relative h-[260px] w-[260px] sm:h-[290px] sm:w-[290px] overflow-hidden bg-white/[0.08] ring-1 ring-white/15 shadow-[0_20px_50px_rgba(0,0,0,0.6)] transition-all duration-500",
                    effectiveShape === "rounded"
                      ? "rounded-[26px]"
                      : getCoverShapeClass(effectiveShape, isPlaying)
                  )}
                >
                  {track?.coverUrl ? (
                    <img src={track.coverUrl} alt="" className="h-full w-full object-cover" />
                  ) : (
                    <div className="flex h-full w-full items-center justify-center text-6xl text-muted-foreground">♪</div>
                  )}
                </div>
              )}
            </div>

            <div className="flex min-w-0 flex-col gap-3.5 text-center md:text-left">
              <div className="text-xs font-bold uppercase tracking-[0.08em] text-primary">
                {sourceLabel}
              </div>
              <div className="space-y-1">
                <h2 className="truncate text-3xl sm:text-[34px] font-extrabold leading-[1.1] tracking-tight">
                  {track?.title ?? "Waiting for media..."}
                </h2>
                <p className="truncate text-lg sm:text-[20px] text-foreground/75">
                  {track?.artist ?? "Play any song to begin"}
                </p>
              </div>

              {pillSingleLyric && (
                <div className="rounded-2xl border border-white/15 bg-white/[0.08] px-4 py-2.5 min-h-[44px] flex items-center justify-center md:justify-start">
                  <SingleLineKaraoke
                    animate={animateWidgetLyrics}
                    className="text-base sm:text-[18px] font-semibold text-foreground justify-center md:justify-start"
                  />
                </div>
              )}

              <div className="space-y-1.5 pt-1">
                <Slider
                  wavy={isPlaying}
                  value={[progressMs]}
                  max={track?.durationMs || 100}
                  step={1000}
                  onValueChange={([v]) => setProgressPreview(v)}
                  onValueCommit={([v]) => seek(v)}
                />
                <div className="flex justify-between text-[11px] tabular-nums text-foreground/60">
                  <span>{formatDuration(progressMs)}</span>
                  <span>{formatDuration(track?.durationMs)}</span>
                </div>
              </div>

              <div className="flex flex-wrap items-center justify-center md:justify-between gap-4 pt-1">
                <div className="flex items-center gap-4">
                  <Button
                    variant="ghost"
                    size="icon"
                    className="m3-tonal-btn h-[58px] w-[58px] rounded-full border border-white/15 bg-white/10 hover:bg-white/20"
                    onClick={previousTrack}
                  >
                    <SkipBack className="h-5 w-5" />
                  </Button>
                  <PlayPauseButton
                    isPlaying={isPlaying}
                    onClick={togglePlay}
                    size="lg"
                    className="h-[72px] w-[72px] shadow-xl"
                  />
                  <Button
                    variant="ghost"
                    size="icon"
                    className="m3-tonal-btn h-[58px] w-[58px] rounded-full border border-white/15 bg-white/10 hover:bg-white/20"
                    onClick={nextTrack}
                  >
                    <SkipForward className="h-5 w-5" />
                  </Button>
                </div>
                {renderVolumeControl("w-32")}
              </div>
            </div>
          </div>
          {renderQueuePanel()}
        </div>
      ) : widgetLayout === "pill-player" ? (
        <div className="relative z-10 flex min-h-0 flex-1 items-center justify-center overflow-y-auto px-4 sm:px-8 pb-8">
          <div className="flex min-w-0 flex-1 max-w-3xl flex-col items-center justify-center gap-5">
            <div className="glass-panel flex w-full flex-col sm:flex-row items-center gap-5 rounded-3xl sm:rounded-full px-6 py-5 shadow-2xl">
            {effectiveShape === "vinyl" ? (
              <VinylRecord
                coverUrl={track?.coverUrl}
                isPlaying={isPlaying}
                compact
                discClassName="h-24 w-24 shrink-0"
              />
            ) : (
              <div
                className={cn(
                  "relative h-24 w-24 shrink-0 overflow-hidden bg-muted/40 ring-1 ring-white/15 shadow-xl transition-all duration-500",
                  getCoverShapeClass(effectiveShape, isPlaying)
                )}
              >
                {track?.coverUrl ? (
                  <img src={track.coverUrl} alt="" className="h-full w-full object-cover" />
                ) : (
                  <div className="flex h-full w-full items-center justify-center text-3xl text-muted-foreground">♪</div>
                )}
              </div>
            )}

            <div className="flex w-full min-w-0 flex-1 flex-col gap-2.5">
              <div className="flex flex-col sm:flex-row items-center justify-between gap-3 text-center sm:text-left">
                <div className="min-w-0">
                  <h2 className="truncate text-xl font-bold tracking-tight">
                    {track?.title ?? "Waiting for media..."}
                  </h2>
                  <p className="truncate text-sm text-foreground/75">
                    {track?.artist ?? "Play any song to begin"}
                  </p>
                </div>
                {renderTransport(true)}
              </div>
              <div className="space-y-1">
                <Slider wavy={isPlaying} value={[progressMs]} max={track?.durationMs || 100} step={1000} onValueChange={([v]) => setProgressPreview(v)} onValueCommit={([v]) => seek(v)} />
                <div className="flex items-center justify-between gap-3 text-[11px] tabular-nums text-foreground/70">
                  <span>{formatDuration(progressMs)}</span>
                  {renderVolumeControl("w-28 sm:w-32")}
                  <span>{formatDuration(track?.durationMs)}</span>
                </div>
              </div>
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
          </div>
          {renderQueuePanel()}
        </div>
      ) : widgetLayout === "big-art" || widgetLayout === "vinyl-card" ? (
        <div className="relative z-10 flex min-h-0 flex-1 items-center justify-center overflow-y-auto px-4 sm:px-8 pb-8">
          <div className="glass-panel grid w-full max-w-4xl grid-cols-1 md:grid-cols-[auto_1fr] items-center gap-8 rounded-3xl p-6 sm:p-8 shadow-2xl">
            {effectiveShape === "vinyl" ? (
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
                className={cn("mx-auto", widgetLayout === "vinyl-card" && "pr-4")}
                discClassName="h-64 w-64 sm:h-72 sm:w-72"
              />
            ) : (
              <div
                className={cn(
                  "relative mx-auto h-64 w-64 sm:h-72 sm:w-72 overflow-hidden bg-muted/40 ring-1 ring-white/15 transition-all duration-500 ease-[cubic-bezier(0.34,1.56,0.64,1)]",
                  getCoverShapeClass(effectiveShape, isPlaying),
                  isPlaying ? "scale-100 shadow-2xl saturate-100" : "scale-[0.93] shadow-lg saturate-75"
                )}
              >
                {track?.coverUrl ? (
                  <img src={track.coverUrl} alt="" className="h-full w-full object-cover" />
                ) : (
                  <div className="flex h-full w-full items-center justify-center text-5xl text-muted-foreground">♪</div>
                )}
              </div>
            )}

            <div className="flex min-w-0 flex-col gap-5 text-center md:text-left">
              <div className="space-y-1">
                <h2 className="truncate text-3xl font-extrabold tracking-tight">
                  {track?.title ?? "Waiting for media..."}
                </h2>
                <p className="truncate text-base text-foreground/75">
                  {track?.artist ?? "Play any song to begin"}
                </p>
                {track?.album && <p className="truncate text-xs text-muted-foreground">{track.album}</p>}
              </div>

              {pillSingleLyric && (
                <div className="rounded-2xl bg-white/5 px-4 py-2.5">
                  <SingleLineKaraoke
                    animate={animateWidgetLyrics}
                    className="text-base font-bold text-foreground/95 justify-center md:justify-start"
                  />
                </div>
              )}

              <div className="space-y-2">
                <Slider wavy={isPlaying} value={[progressMs]} max={track?.durationMs || 100} step={1000} onValueChange={([v]) => setProgressPreview(v)} onValueCommit={([v]) => seek(v)} />
                <div className="flex justify-between text-xs tabular-nums text-foreground/70">
                  <span>{formatDuration(progressMs)}</span>
                  <span>{formatDuration(track?.durationMs)}</span>
                </div>
              </div>

              {renderTransport(false)}

              <div className="flex w-full items-center justify-between gap-4 border-t border-white/10 pt-3">
                <div className="flex items-center gap-1">
                  <Button variant="ghost" size="icon-sm" onClick={() => setToolsOpen(true)}><Timer className="h-4 w-4" /></Button>
                  {track && <Button variant="ghost" size="icon-sm" onClick={() => setNotesOpen(true)}><StickyNote className="h-4 w-4" /></Button>}
                  {track && <Button variant="ghost" size="icon-sm" onClick={() => openExternalUrl(track.spotifySearchUrl)}><ExternalLink className="h-4 w-4" /></Button>}
                </div>
                {renderVolumeControl("w-36")}
              </div>
            </div>
          </div>
          {renderQueuePanel()}
        </div>
      ) : (
      <div className="relative z-10 flex min-h-0 flex-1 flex-col lg:flex-row items-center justify-start lg:justify-center overflow-y-auto px-4 sm:px-6 pb-6 pt-2 lg:pt-0 lg:px-8">
        <div
          className={cn(
            "glass-panel flex w-full flex-col items-center justify-center gap-5 rounded-3xl p-6 sm:p-8 transition-all duration-300",
            lyricsOpen && queueOpen
              ? "lg:w-[340px] xl:w-[375px] shrink-0"
              : lyricsOpen || queueOpen
              ? "lg:w-[380px] xl:w-[410px] shrink-0"
              : "max-w-lg"
          )}
        >
          {effectiveShape === "vinyl" ? (
            <div className="relative flex w-full max-w-[300px] sm:max-w-[340px] items-center justify-center">
              <VinylRecord
                coverUrl={track?.coverUrl}
                isPlaying={isPlaying}
                progressRatio={progressRatio}
                className="w-full"
                discClassName="aspect-square w-full"
              />
              <div
                className={cn(
                  "pointer-events-none absolute inset-x-0 bottom-3 flex justify-center transition-all duration-300",
                  isPlaying ? "translate-y-3 opacity-0" : "translate-y-0 opacity-100"
                )}
              >
                <span className="rounded-full bg-black/55 px-3 py-1 text-[11px] font-medium tracking-wide text-white/90 backdrop-blur-md">
                  Paused
                </span>
              </div>
            </div>
          ) : (
            <div
              className={cn(
                "relative aspect-square w-full max-w-[300px] sm:max-w-[340px] overflow-hidden bg-muted/40 ring-1 ring-white/15 transition-all duration-500 ease-[cubic-bezier(0.34,1.56,0.64,1)]",
                getCoverShapeClass(effectiveShape, isPlaying),
                isPlaying
                  ? "scale-100 shadow-2xl saturate-100 brightness-100"
                  : "scale-[0.92] shadow-lg saturate-75 brightness-90"
              )}
            >
              {track?.coverUrl ? (
                <img src={track.coverUrl} alt="" className="h-full w-full object-cover" />
              ) : (
                <div className="flex h-full w-full items-center justify-center text-5xl text-muted-foreground">♪</div>
              )}
              <div
                className={cn(
                  "pointer-events-none absolute inset-x-0 bottom-3 flex justify-center transition-all duration-300",
                  isPlaying ? "translate-y-3 opacity-0" : "translate-y-0 opacity-100"
                )}
              >
                <span className="rounded-full bg-black/55 px-3 py-1 text-[11px] font-medium tracking-wide text-white/90 backdrop-blur-md">
                  Paused
                </span>
              </div>
            </div>
          )}

          <div className="w-full space-y-1 text-center">
            <h2 className="truncate text-2xl font-bold tracking-tight">{track?.title ?? "Waiting for media..."}</h2>
            <p className="truncate text-sm text-foreground/75">{track?.artist ?? "Play any song to begin"}</p>
            {track?.album && <p className="truncate text-xs text-muted-foreground">{track.album}</p>}
          </div>

          <div className="w-full space-y-2">
            <Slider wavy={isPlaying} value={[progressMs]} max={track?.durationMs || 100} step={1000} onValueChange={([v]) => setProgressPreview(v)} onValueCommit={([v]) => seek(v)} />
            <div className="flex justify-between text-xs tabular-nums text-foreground/70">
              <span>{formatDuration(progressMs)}</span>
              <span>{formatDuration(track?.durationMs)}</span>
            </div>
          </div>

          {renderTransport(false)}

          <div className="flex w-full items-center justify-between gap-4 border-t border-white/10 pt-3">
            <div className="flex items-center gap-1">
              <Button variant="ghost" size="icon-sm" onClick={() => setToolsOpen(true)}><Timer className="h-4 w-4" /></Button>
              {track && <Button variant="ghost" size="icon-sm" onClick={() => setNotesOpen(true)}><StickyNote className="h-4 w-4" /></Button>}
              {track && <Button variant="ghost" size="icon-sm" onClick={() => openExternalUrl(track.spotifySearchUrl)}><ExternalLink className="h-4 w-4" /></Button>}
            </div>

            <div className="flex w-32 items-center gap-2">
              <Button variant="ghost" size="icon-sm" onClick={toggleMute}>
                {volumePercent === 0 ? <VolumeX className="h-4 w-4 text-muted-foreground" /> : <Volume2 className="h-4 w-4 text-muted-foreground" />}
              </Button>
              <Slider value={[volumePercent]} max={100} step={1} onValueChange={([v]) => setVolumePreview(v)} onValueCommit={([v]) => setVolume(v)} />
            </div>
          </div>
        </div>

        <div
          aria-hidden={!lyricsOpen}
          className={cn(
            "relative flex shrink-0 overflow-hidden rounded-3xl transition-[width,height,margin,opacity,transform] duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] will-change-[width,opacity,transform]",
            lyricsOpen
              ? queueOpen
                ? "mt-4 lg:mt-0 h-[36vh] min-h-[210px] w-full max-w-lg lg:h-full lg:max-h-[68vh] lg:w-[340px] xl:w-[390px] lg:ml-4 xl:ml-5 opacity-100 translate-x-0 scale-100 pointer-events-auto"
                : "mt-4 lg:mt-0 h-[36vh] min-h-[210px] w-full max-w-lg lg:h-full lg:max-h-[68vh] lg:w-[380px] xl:w-[420px] lg:ml-5 opacity-100 translate-x-0 scale-100 pointer-events-auto"
              : "h-0 lg:h-full w-0 ml-0 opacity-0 translate-x-3 scale-[0.97] pointer-events-none"
          )}
        >
          <div
            className={cn(
              "relative flex h-full w-full shrink-0 flex-col overflow-hidden rounded-3xl",
              queueOpen ? "lg:w-[340px] xl:w-[390px]" : "lg:w-[380px] xl:w-[420px]"
            )}
          >
            <div aria-hidden className="glass-panel pointer-events-none absolute inset-0 rounded-3xl" />
            <div className="relative z-10 flex h-full min-h-0 flex-col">
              <ScrollArea className="h-full px-6">
                <SyncedLyrics compact />
              </ScrollArea>
            </div>
          </div>
        </div>

        {renderQueuePanel()}
      </div>
      )}

      {queueOpen && (
        <div
          className="fixed inset-0 z-40 flex items-end bg-black/55 backdrop-blur-sm lg:hidden"
          onClick={() => setQueueOpen(false)}
        >
          <div
            className="glass-panel flex max-h-[75vh] w-full flex-col rounded-t-3xl p-5 shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="mb-3 flex items-center justify-between">
              <h3 className="text-sm font-semibold uppercase tracking-wider text-foreground/80">
                Up Next
              </h3>
              <Button
                variant="ghost"
                size="icon-sm"
                className="h-7 w-7 rounded-full"
                onClick={() => setQueueOpen(false)}
              >
                <X className="h-4 w-4" />
              </Button>
            </div>
            <ScrollArea className="flex-1 min-h-0">
              {queue.length === 0 ? (
                <p className="py-10 text-center text-xs text-muted-foreground">
                  No upcoming tracks in queue.
                </p>
              ) : (
                <div className="space-y-1.5 pb-4">
                  {queue.map((item, idx) => (
                    <div
                      key={`mob-${item.id}-${idx}`}
                      className="flex items-center gap-3 rounded-2xl border border-white/10 bg-white/5 px-3 py-2"
                    >
                      <span className="w-5 text-center text-xs tabular-nums text-muted-foreground">
                        {idx + 1}
                      </span>
                      <div className="h-10 w-10 shrink-0 overflow-hidden rounded-lg bg-muted/40">
                        {item.coverUrl ? (
                          <img src={item.coverUrl} alt="" className="h-full w-full object-cover" />
                        ) : (
                          <div className="flex h-full w-full items-center justify-center text-xs text-muted-foreground">♪</div>
                        )}
                      </div>
                      <div className="min-w-0 flex-1">
                        <p className="truncate text-sm font-medium">{item.title}</p>
                        <p className="truncate text-xs text-foreground/70">{item.artist}</p>
                      </div>
                      {item.uri && (
                        <Button
                          variant="ghost"
                          size="icon-sm"
                          className="h-8 w-8 rounded-full"
                          onClick={() => {
                            playTrackUri(item.uri!);
                            setQueueOpen(false);
                          }}
                        >
                          <Play className="h-3.5 w-3.5 fill-current" />
                        </Button>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </ScrollArea>
          </div>
        </div>
      )}

      <PlaybackToolsDialog open={toolsOpen} onOpenChange={setToolsOpen} />
      <TrackNotesDialog track={track} open={notesOpen} onOpenChange={setNotesOpen} />
      <LyricCardDialog open={cardOpen} onOpenChange={setCardOpen} />
    </div>
  );
}
