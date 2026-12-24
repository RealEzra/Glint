import { useRef, useState } from "react";
import {
  AlertCircle,
  ExternalLink,
  Info,
  ListMusic,
  Maximize2,
  Mic2,
  MoreHorizontal,
  Palette,
  PictureInPicture2,
  Repeat,
  Repeat1,
  Shuffle,
  SkipBack,
  SkipForward,
  PencilLine, StickyNote,
  Timer,
  Volume2,
  VolumeX,
  X,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Slider } from "@/components/ui/slider";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { PlaybackToolsDialog } from "@/components/player/PlaybackToolsDialog";
import { FavoriteButton } from "@/components/library/FavoriteButton";
import { PlayPauseButton } from "@/components/player/PlayPauseButton";
import { PlayerThemePanel } from "@/components/player/PlayerThemePanel";
import { UpNextPanel } from "@/components/player/UpNextPanel";
import { EditLyricsDialog } from "@/components/shared/EditLyricsDialog";
import { TrackDetailsDialog } from "@/components/shared/TrackDetailsDialog";
import { TrackNotesDialog } from "@/components/shared/TrackNotesDialog";
import { getCompactCoverShapeClass } from "@/lib/coverShape";
import { canPlayLocal, isAndroidRuntime, openExternalUrl } from "@/lib/runtime";
import { cn, formatDuration } from "@/lib/utils";
import { useAppStore } from "@/store/appStore";
import { useExtrasStore } from "@/store/extrasStore";
import { canShuffleAndRepeat, usePlayerStore } from "@/store/playerStore";

export function PlayerBar() {
  const route = useAppStore((s) => s.route);
  const navigate = useAppStore((s) => s.navigate);
  const goBack = useAppStore((s) => s.goBack);
  const setAmbientOpen = useAppStore((s) => s.setAmbientOpen);
  const setMiniMode = useAppStore((s) => s.setMiniMode);
  const coverShape = useAppStore((s) => s.coverShape);

  const [toolsOpen, setToolsOpen] = useState(false);
  const [notesOpen, setNotesOpen] = useState(false);
  const [detailsOpen, setDetailsOpen] = useState(false);
  const nerdStats = useAppStore((s) => s.nerdStats);
  const [themeOpen, setThemeOpen] = useState(false);
  const [queueOpen, setQueueOpen] = useState(false);
  const [lyricsOpen, setLyricsOpen] = useState(false);
  const afterMenu = useRef<(() => void) | null>(null);
  const hasActiveTool = useExtrasStore((s) =>
    Boolean(s.sleepEndsAt || s.sleepEndOfTrack || (s.loopA !== null && s.loopB !== null) || s.pomodoroRunning)
  );

  const track = usePlayerStore((s) => s.track);
  const isPlaying = usePlayerStore((s) => s.isPlaying);
  const progressMs = usePlayerStore((s) => s.progressMs);
  const volumePercent = usePlayerStore((s) => s.volumePercent);
  const shuffle = usePlayerStore((s) => s.shuffle);
  const localActive = usePlayerStore((s) => s.localActive);
  // On Android, the queue only works for Glint's own music
  const canReorder = !isAndroidRuntime() || localActive;
  const canShuffle = usePlayerStore(canShuffleAndRepeat);
  const repeat = usePlayerStore((s) => s.repeat);
  const actionError = usePlayerStore((s) => s.actionError);
  const clearActionError = usePlayerStore((s) => s.clearActionError);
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

  const progressPct = track?.durationMs ? Math.min(100, (progressMs / track.durationMs) * 100) : 0;

  return (
    <footer className="m3-player-bar relative z-20 shrink-0 border-t border-white/10 bg-card/65 md:pb-[var(--safe-bottom)] backdrop-blur-2xl">
      <div className="md:hidden h-0.5 w-full bg-secondary overflow-hidden">
        <div className="h-full bg-primary transition-[width] duration-300" style={{ width: `${progressPct}%` }} />
      </div>

      {actionError && (
        <div className="flex items-center justify-between gap-2 border-b bg-destructive/15 px-4 py-1.5 text-xs text-destructive">
          <div className="flex items-center gap-2 truncate">
            <AlertCircle className="h-3.5 w-3.5 shrink-0" />
            <span className="truncate">{actionError}</span>
          </div>
          <button type="button" aria-label="Dismiss" onClick={clearActionError} className="cursor-pointer">
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      )}

      {/* Mobile compact mini-player */}
      <div className="flex md:hidden items-center justify-between gap-3 px-3 py-2">
        <button
          type="button"
          aria-label={track ? `Open the Ambient player: ${track.title} by ${track.artist}` : "Open the Ambient player"}
          onClick={() => setAmbientOpen(true)}
          className="flex min-w-0 flex-1 items-center gap-3 text-left cursor-pointer"
        >
          <div className={cn("h-10 w-10 shrink-0 overflow-hidden bg-muted", getCompactCoverShapeClass(coverShape, isPlaying))}>
            {track?.coverUrl ? (
              <img src={track.coverUrl} alt="" className="h-full w-full object-cover" />
            ) : (
              <div className="flex h-full w-full items-center justify-center text-muted-foreground">♪</div>
            )}
          </div>
          <div className="min-w-0 flex-1">
            <p className="truncate text-sm font-medium">{track?.title ?? "Waiting for music..."}</p>
            <p className="truncate text-xs text-muted-foreground">
              {track?.artist ?? (isAndroidRuntime() ? "Play any media on this device" : "Play any media on your PC")}
            </p>
          </div>
        </button>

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
                onClick={() => track && setAmbientOpen(true)}
                className={cn(
                  "group relative h-12 w-12 shrink-0 overflow-hidden bg-muted shadow-sm cursor-pointer",
                  getCompactCoverShapeClass(coverShape, isPlaying)
                )}
              >
                {track?.coverUrl ? (
                  <img
                    src={track.coverUrl}
                    alt=""
                    className="h-full w-full object-cover transition-transform duration-300 group-hover:scale-105"
                  />
                ) : (
                  <div className="flex h-full w-full items-center justify-center text-muted-foreground">♪</div>
                )}
              </button>
            </TooltipTrigger>
            <TooltipContent>Open the Ambient player</TooltipContent>
          </Tooltip>
          <div className="min-w-0 flex-1">
            {track ? (
              <>
                <p className="truncate text-sm font-medium">{track.title}</p>
                <p className="truncate text-xs text-muted-foreground">{track.artist}</p>
              </>
            ) : (
              <p className="text-xs text-muted-foreground">Waiting for media...</p>
            )}
          </div>
        </div>

        <div className="flex flex-col items-center gap-1.5">
          <div className="flex items-center gap-2">
            {canShuffle && (
              <Tooltip>
                <TooltipTrigger asChild>
                  <Button aria-label="Shuffle" aria-pressed={shuffle}
                    variant="ghost"
                    size="icon-sm"
                    data-active={shuffle ? "true" : "false"}
                    className={cn("m3-toggle-btn", shuffle && "text-primary")}
                    onClick={toggleShuffle}
                  >
                    <Shuffle className="h-3.5 w-3.5" />
                  </Button>
                </TooltipTrigger>
                <TooltipContent>{shuffle ? "Shuffle on" : "Shuffle off"}</TooltipContent>
              </Tooltip>
            )}
            <Button title="Previous" variant="ghost" size="icon-sm" className="m3-tonal-btn" onClick={previousTrack}>
              <SkipBack className="h-4 w-4" />
            </Button>
            <PlayPauseButton isPlaying={isPlaying} onClick={togglePlay} size="md" />
            <Button title="Next" variant="ghost" size="icon-sm" className="m3-tonal-btn" onClick={nextTrack}>
              <SkipForward className="h-4 w-4" />
            </Button>
            {canShuffle && (
              <Tooltip>
                <TooltipTrigger asChild>
                  <Button aria-label={repeat === "track" ? "Repeat one" : repeat === "context" ? "Repeat all" : "Repeat off"}
                    variant="ghost"
                    size="icon-sm"
                    data-active={repeat !== "off" ? "true" : "false"}
                    className={cn("m3-toggle-btn", repeat !== "off" && "text-primary")}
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
            <span className="w-9 text-right text-xs tabular-nums text-muted-foreground">
              {formatDuration(progressMs)}
            </span>
            <Slider aria-label="Seek" aria-valuetext={formatDuration(progressMs)}
              wavy={isPlaying}
              value={[progressMs]}
              max={track?.durationMs || 100}
              step={1000}
              onValueChange={([val]) => setProgressPreview(val)}
              onValueCommit={([val]) => seek(val)}
              className="flex-1"
            />
            <span className="w-9 text-xs tabular-nums text-muted-foreground">
              {formatDuration(track?.durationMs)}
            </span>
          </div>
        </div>

        <div className="flex items-center justify-end gap-1">
          {canPlayLocal() && <FavoriteButton />}
          <Tooltip>
            <TooltipTrigger asChild>
              <Button aria-label="Lyrics"
                aria-pressed={route.type === "lyrics"}
                variant="ghost"
                size="icon-sm"
                onClick={() => (route.type === "lyrics" ? goBack() : navigate({ type: "lyrics" }))}
                className={cn(route.type === "lyrics" && "text-primary")}
              >
                <Mic2 className="h-4 w-4" />
              </Button>
            </TooltipTrigger>
            <TooltipContent>Lyrics</TooltipContent>
          </Tooltip>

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

          <div className="flex items-center gap-1.5 lg:w-28">
            <Button title={volumePercent === 0 ? "Unmute" : "Mute"} variant="ghost" size="icon-sm" className="shrink-0" onClick={toggleMute}>
              {volumePercent === 0 ? <VolumeX className="h-4 w-4 text-muted-foreground" /> : <Volume2 className="h-4 w-4 text-muted-foreground" />}
            </Button>
            <Slider aria-label="Volume"
              value={[volumePercent]}
              max={100}
              step={1}
              onValueChange={([val]) => setVolumePreview(val)}
              onValueCommit={([val]) => setVolume(val)}
              className="hidden lg:flex"
            />
          </div>

          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button aria-label="More" title="More" variant="ghost" size="icon-sm" className={cn(hasActiveTool && "text-primary")}>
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
              <DropdownMenuItem onSelect={() => (afterMenu.current = () => setThemeOpen(true))}><Palette /> Theme and layout</DropdownMenuItem>
              <DropdownMenuItem onSelect={() => (afterMenu.current = () => setToolsOpen(true))} className={cn(hasActiveTool && "text-primary")}>
                <Timer /> Sleep timer, loop, speed and focus
              </DropdownMenuItem>
              {track && (
                <>
                  <DropdownMenuItem onSelect={() => (afterMenu.current = () => setNotesOpen(true))}><StickyNote /> Notes and bookmarks</DropdownMenuItem>
                  <DropdownMenuItem onSelect={() => (afterMenu.current = () => setLyricsOpen(true))}><PencilLine /> Change lyrics</DropdownMenuItem>
                  {nerdStats && <DropdownMenuItem onSelect={() => (afterMenu.current = () => setDetailsOpen(true))}><Info /> Song details</DropdownMenuItem>}
                  <DropdownMenuItem onSelect={() => void openExternalUrl(track.spotifySearchUrl)}><ExternalLink /> Find this song on Spotify</DropdownMenuItem>
                </>
              )}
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
      <PlayerThemePanel open={themeOpen} onClose={() => setThemeOpen(false)} />
      <PlaybackToolsDialog open={toolsOpen} onOpenChange={setToolsOpen} />
      <TrackNotesDialog track={track} open={notesOpen} onOpenChange={setNotesOpen} />
      <EditLyricsDialog open={lyricsOpen} onOpenChange={setLyricsOpen} />
      <TrackDetailsDialog open={detailsOpen} onOpenChange={setDetailsOpen} />
    </footer>
  );
}
