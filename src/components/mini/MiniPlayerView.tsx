import { type CSSProperties, type ReactNode, useEffect, useLayoutEffect, useRef, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { Check, ChevronRight, Heart, MoreHorizontal, Pause, Play, SkipBack, SkipForward, Volume2, VolumeX, X } from "lucide-react";
import { useWidgetFavorite } from "@/components/library/usePlayingFavorite";
import { buildMiniMenu, type MenuEntry, showNativeMenu } from "@/components/mini/miniMenu";
import { AmbientBackdrop } from "@/components/shared/AmbientBackdrop";
import { Marquee } from "@/components/shared/Marquee";
import { SingleLineKaraoke } from "@/components/shared/SingleLineKaraoke";
import { SyncedLyrics } from "@/components/shared/SyncedLyrics";
import { VinylRecord } from "@/components/shared/VinylRecord";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuSub, DropdownMenuSubContent,
  DropdownMenuSubTrigger, DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { ScrollArea } from "@/components/ui/scroll-area";
import { Slider } from "@/components/ui/slider";
import { getCoverShapeClass } from "@/lib/coverShape";
import { miniBackgroundOpacity, type MiniSurface, type Size } from "@/lib/miniWidget";
import { keyAction, pressesControl, WIDGET_KEYS } from "@/lib/playerKeys";
import { isMiniWindow } from "@/lib/runtime";
import { cn, formatDuration } from "@/lib/utils";
import { useAppStore } from "@/store/appStore";
import { usePlayerStore } from "@/store/playerStore";

const SEEK_STEP_MS = 5000;
const VOLUME_STEP = 5;
/** Things that use clicks or drags themselves, so they never move the window. */
const CONTROLS = "button, input, [role='slider'], [data-slot='slider-root'], [data-radix-scroll-area-viewport]";

interface MiniPlayerViewProps {
  onExit: () => void;
  onOpenGlint: () => void;
  onResize: (size: Size) => void;
}

/** The mini widget: its own window on the desktop, or a box in the web demo. */
export function MiniPlayerView({ onExit, onOpenGlint, onResize }: MiniPlayerViewProps) {
  const layout = useAppStore((s) => s.miniLayout);
  const opacity = useAppStore((s) => s.miniOpacity);
  const onTop = useAppStore((s) => s.miniOnTop);
  const locked = useAppStore((s) => s.miniLocked);
  const autoHide = useAppStore((s) => s.ambientAutoHide);
  const track = usePlayerStore((s) => s.track);
  const isPlaying = usePlayerStore((s) => s.isPlaying);

  const root = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState({ w: 0, h: 0 });
  const [surface, setSurface] = useState<{ kind: MiniSurface; radius: number }>({
    kind: isMiniWindow() ? "solid" : "clear",
    radius: isMiniWindow() ? 0 : 14,
  });
  const [pointed, setPointed] = useState(false);
  const [keyboard, setKeyboard] = useState(false);
  const [clickThrough, setClickThrough] = useState(false);
  const [menu, setMenu] = useState<{ x: number; y: number; entries: MenuEntry[] } | null>(null);

  useLayoutEffect(() => {
    if (!root.current) return;
    const watcher = new ResizeObserver(([entry]) => setSize({ w: entry.contentRect.width, h: entry.contentRect.height }));
    watcher.observe(root.current);
    return () => watcher.disconnect();
  }, []);

  useEffect(() => {
    if (!isMiniWindow()) return;
    invoke<{ kind: MiniSurface; radius: number }>("configure_widget", { options: { layout, alwaysOnTop: onTop, locked } })
      .then(setSurface)
      .catch(() => {});
  }, [layout, onTop, locked]);

  useEffect(() => {
    if (!isMiniWindow()) return;
    const pending = listen<boolean>("glint-widget-click-through", (e) => {
      setClickThrough(e.payload);
      setPointed(false);
    });
    return () => void pending.then((stop) => stop()).catch(() => {});
  }, []);

  const volumeNote = useWidgetInput(root);

  const openMenu = (x: number, y: number) => {
    const entries = buildMiniMenu(surface.kind, onResize, onExit);
    if (isMiniWindow()) void showNativeMenu(entries).catch(() => {});
    else setMenu({ x, y, entries });
  };

  const drag = (e: React.MouseEvent) => {
    if (e.button !== 0 || locked || !isMiniWindow() || (e.target as HTMLElement).closest(CONTROLS)) return;
    getCurrentWindow().startDragging().catch(() => {});
  };

  const showControls = !clickThrough && (!autoHide || !isPlaying || !track || pointed || keyboard || menu !== null);
  const alpha = miniBackgroundOpacity(opacity, surface.kind);
  const shared = { ...size, showControls, onExit, onOpenGlint, onMenu: openMenu };

  return (
    <div
      ref={root}
      data-mini-widget={layout}
      data-see-through={alpha < 1}
      onMouseDown={drag}
      onContextMenu={(e) => {
        e.preventDefault();
        openMenu(e.clientX, e.clientY);
      }}
      onPointerEnter={() => setPointed(true)}
      onPointerLeave={() => setPointed(false)}
      onFocus={(e) => setKeyboard(e.target.matches(":focus-visible"))}
      onBlur={() => setKeyboard(false)}
      className={cn(
        "relative h-full w-full select-none overflow-hidden text-foreground transition-[border-radius] duration-300 ease-out",
        !locked && isMiniWindow() && "cursor-grab active:cursor-grabbing"
      )}
      style={{ borderRadius: surface.radius }}
    >
      <div aria-hidden className="pointer-events-none absolute inset-0 overflow-hidden bg-background transition-[opacity,border-radius] duration-300 ease-out" style={{ opacity: alpha, borderRadius: surface.radius }}>
        <AmbientBackdrop coverUrl={track?.coverUrl} isPlaying={isPlaying} />
        <div className="glass-panel absolute inset-0" style={{ borderRadius: surface.radius }} />
      </div>
      {size.w > 0 && (
        <div key={layout} className="widget-switch-anim relative h-full w-full">
          {layout === "bar" ? <Bar {...shared} /> : layout === "large" ? <Large {...shared} /> : <Card {...shared} />}
        </div>
      )}
      <div
        role="status"
        className={cn(
          "pointer-events-none absolute left-1/2 top-1.5 z-20 -translate-x-1/2 rounded-full bg-foreground px-2.5 py-0.5 text-xs font-semibold tabular-nums text-background transition-opacity",
          volumeNote === null && "opacity-0"
        )}
      >
        {volumeNote}
      </div>
      <DropdownMenu open={menu !== null} onOpenChange={(open) => !open && setMenu(null)}>
        <DropdownMenuTrigger tabIndex={-1} aria-hidden className="pointer-events-none fixed h-0 w-0" style={{ left: menu?.x, top: menu?.y }} />
        <DropdownMenuContent align="start" sideOffset={0}>{menu && <MenuRows entries={menu.entries} />}</DropdownMenuContent>
      </DropdownMenu>
    </div>
  );
}

/** Keys and the scroll wheel. Returns the volume to show for a moment after it changes. */
function useWidgetInput(root: React.RefObject<HTMLDivElement | null>): string | null {
  const [note, setNote] = useState<string | null>(null);
  useEffect(() => {
    const el = root.current;
    if (!el) return;
    let timer = 0;
    const changeVolume = (by: number) => {
      const player = usePlayerStore.getState();
      player.setVolumePreview(player.volumePercent + by);
      setNote(`Volume ${usePlayerStore.getState().volumePercent}%`);
      window.clearTimeout(timer);
      timer = window.setTimeout(() => setNote(null), 1200);
    };
    // Trackpads send many small steps, so they add up to one
    let turned = 0;
    const onWheel = (e: WheelEvent) => {
      if ((e.target as HTMLElement).closest("[data-radix-scroll-area-viewport]")) return;
      e.preventDefault();
      turned += e.deltaMode === WheelEvent.DOM_DELTA_PIXEL ? e.deltaY : e.deltaY * 40;
      const steps = Math.trunc(turned / 100);
      if (steps === 0) return;
      turned -= steps * 100;
      changeVolume(-steps * VOLUME_STEP);
    };
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement;
      if (e.ctrlKey || e.metaKey || e.altKey || target.closest("[role='slider'], [role='menu']")) return;
      const player = usePlayerStore.getState();
      const seekBy = (ms: number) =>
        player.track?.durationMs && void player.seek(Math.min(player.track.durationMs, Math.max(0, player.progressMs + ms)));
      const action = keyAction(WIDGET_KEYS, e.key);
      if (action === "play" && !pressesControl(e)) void player.togglePlay();
      else if (action === "back") seekBy(-SEEK_STEP_MS);
      else if (action === "forward") seekBy(SEEK_STEP_MS);
      else if (action === "louder") changeVolume(VOLUME_STEP);
      else if (action === "quieter") changeVolume(-VOLUME_STEP);
      else return;
      e.preventDefault();
    };
    el.addEventListener("wheel", onWheel, { passive: false });
    window.addEventListener("keydown", onKeyDown);
    return () => {
      window.clearTimeout(timer);
      el.removeEventListener("wheel", onWheel);
      window.removeEventListener("keydown", onKeyDown);
    };
  }, [root]);
  return note;
}

/* ---- Layouts ---- */

interface LayoutProps {
  w: number;
  h: number;
  showControls: boolean;
  onExit: () => void;
  onOpenGlint: () => void;
  onMenu: (x: number, y: number) => void;
}

function Bar({ w, h, showControls, onExit, onOpenGlint, onMenu }: LayoutProps) {
  const lyricLine = useAppStore((s) => s.pillSingleLyric);
  const artist = usePlayerStore((s) => s.track?.artist);
  return (
    <div className="relative flex h-full items-center gap-3 px-2.5 pb-1">
      <Cover px={h - 20} onOpenGlint={onOpenGlint} />
      <div className="min-w-0 flex-1">
        <Title className="text-sm" />
        {!showControls && lyricLine ? (
          <LyricLine className="text-xs text-left" />
        ) : (
          <p className="truncate text-xs text-foreground/70">{artist ?? "Play something to see it here"}</p>
        )}
      </div>
      {/* Hidden ones take no room, but stay, so that Tab still finds them and brings them back */}
      <div className={cn("flex shrink-0 items-center gap-0.5", !showControls && "pointer-events-none absolute right-2.5 opacity-0")}>
        <Transport small previous={w >= 340} />
        <MenuButton onMenu={onMenu} />
        <CloseButton onExit={onExit} />
      </div>
      <SeekBar className="absolute inset-x-2 bottom-0" thin />
    </div>
  );
}

function Card({ w, h, showControls, onExit, onOpenGlint, onMenu }: LayoutProps) {
  const lyricLine = useAppStore((s) => s.pillSingleLyric);
  const autoHide = useAppStore((s) => s.ambientAutoHide);
  // The lyric takes the buttons' place while they're hidden. When they never hide, it needs a taller widget.
  const lyricAbove = lyricLine && !autoHide && h >= 160;
  return (
    <div className="relative flex h-full flex-col p-3">
      <div className="flex min-h-0 flex-1 items-center gap-3">
        <Cover px={Math.min(h - 88, 176)} onOpenGlint={onOpenGlint} />
        <div className="min-w-0 flex-1">
          <div className={cn("transition-[padding]", showControls && "pr-14")}><Title className={h >= 210 ? "text-lg" : "text-sm"} /></div>
          <Artist />
          {lyricAbove && <LyricLine className="mt-0.5 text-left text-xs" />}
        </div>
      </div>
      <Fade show={showControls} className="absolute right-2 top-2 flex">
        <MenuButton onMenu={onMenu} />
        <CloseButton onExit={onExit} />
      </Fade>
      <SeekBar className="mt-1.5 shrink-0" />
      <div className="relative h-9 shrink-0">
        <Fade show={showControls} className="absolute inset-0 grid grid-cols-[1fr_auto_1fr] items-center gap-2">
          <Volume />
          <Transport />
          <div className="flex min-w-0 items-center justify-end gap-1">
            {w >= 400 && <UpNext className="text-right" />}
            <FavoriteHeart />
          </div>
        </Fade>
        {!showControls && (
          <div className="absolute inset-0 flex items-center justify-center">
            {lyricLine ? <LyricLine className="w-full text-center text-sm" /> : <PlayTime />}
          </div>
        )}
      </div>
    </div>
  );
}

function Large({ w, h, showControls, onExit, onOpenGlint, onMenu }: LayoutProps) {
  const lyrics = useAppStore((s) => s.pillSingleLyric);
  // Whatever the cover leaves free goes to the lyrics
  const cover = Math.max(120, Math.min(w - 32, (h - 172) * (lyrics ? 0.62 : 1)));
  return (
    <div className="relative flex h-full flex-col p-4">
      <div className="flex shrink-0 justify-center"><Cover px={cover} onOpenGlint={onOpenGlint} /></div>
      <Fade show={showControls} className="absolute right-2 top-2 flex rounded-full bg-background/70">
        <MenuButton onMenu={onMenu} />
        <CloseButton onExit={onExit} />
      </Fade>
      <div className="mt-3 flex shrink-0 items-center gap-2">
        <div className="min-w-0 flex-1">
          <Title className="text-base" />
          <Artist />
        </div>
        <FavoriteHeart />
      </div>
      {lyrics ? (
        <ScrollArea className="mini-lyrics my-1 min-h-0 flex-1"><SyncedLyrics compact className="py-6" /></ScrollArea>
      ) : (
        <div className="flex-1" />
      )}
      <SeekBar className="shrink-0" />
      <div className="relative h-10 shrink-0">
        <Fade show={showControls} className="absolute inset-0 grid grid-cols-[1fr_auto_1fr] items-center gap-2">
          {/* A narrow widget has no room for the slider. The scroll wheel and arrow keys still work. */}
          <Volume slider={w >= 320} />
          <Transport />
          <span />
        </Fade>
        {!showControls && <div className="absolute inset-0 flex items-center justify-center"><PlayTime /></div>}
      </div>
      <UpNext className="shrink-0 text-center" />
    </div>
  );
}

/* ---- Pieces ---- */

/** Hidden controls can't be clicked, but moving to one with Tab brings them all back. */
function Fade({ show, className, children }: { show: boolean; className?: string; children: ReactNode }) {
  return <div className={cn("transition-opacity duration-200", !show && "pointer-events-none opacity-0", className)}>{children}</div>;
}

function Cover({ px, onOpenGlint }: { px: number; onOpenGlint: () => void }) {
  const coverUrl = usePlayerStore((s) => s.track?.coverUrl);
  const isPlaying = usePlayerStore((s) => s.isPlaying);
  const shape = useAppStore((s) => (s.miniShape === "same" ? s.coverShape : s.miniShape));
  const box: CSSProperties = { width: px, height: px };
  return (
    <div className="shrink-0" style={box} title="Double-click to open Glint" onDoubleClick={onOpenGlint}>
      {shape === "vinyl" ? (
        <VinylRecord coverUrl={coverUrl} isPlaying={isPlaying} compact discClassName="h-full w-full" className="h-full w-full" />
      ) : (
        <div className={cn("h-full w-full overflow-hidden bg-muted shadow-md ring-1 ring-white/15", getCoverShapeClass(shape, isPlaying), px < 70 && shape === "rounded" && "rounded-lg")}>
          {coverUrl ? (
            <img src={coverUrl} alt="" draggable={false} className="h-full w-full object-cover" />
          ) : (
            <div className="flex h-full w-full items-center justify-center text-lg text-muted-foreground">♪</div>
          )}
        </div>
      )}
    </div>
  );
}

function Title({ className }: { className?: string }) {
  const title = usePlayerStore((s) => s.track?.title) ?? "Nothing playing";
  return <Marquee className={cn("font-bold leading-tight", className)}>{title}</Marquee>;
}

function Artist() {
  const artist = usePlayerStore((s) => s.track?.artist);
  return <Marquee className="text-xs text-foreground/70">{artist ?? "Play something to see it here"}</Marquee>;
}

function LyricLine({ className }: { className?: string }) {
  const animate = useAppStore((s) => s.animateWidgetLyrics);
  return <SingleLineKaraoke oneLine animate={animate} className={cn("min-w-0 max-w-full font-semibold text-primary", className)} />;
}

function PlayTime() {
  const progressMs = usePlayerStore((s) => s.progressMs);
  const durationMs = usePlayerStore((s) => s.track?.durationMs ?? 0);
  return <p className="text-xs tabular-nums text-foreground/70">{formatDuration(progressMs)} / {formatDuration(durationMs)}</p>;
}

function UpNext({ className }: { className?: string }) {
  const next = usePlayerStore((s) => s.queue[0]);
  if (!next) return null;
  return (
    <p title={`Up next: ${next.title} by ${next.artist}`} className={cn("min-w-0 truncate text-xs text-foreground/70", className)}>
      Next: {next.title}
    </p>
  );
}

function SeekBar({ thin, className }: { thin?: boolean; className?: string }) {
  const progressMs = usePlayerStore((s) => s.progressMs);
  const durationMs = usePlayerStore((s) => s.track?.durationMs ?? 0);
  const isPlaying = usePlayerStore((s) => s.isPlaying);
  const seek = usePlayerStore((s) => s.seek);
  const preview = usePlayerStore((s) => s.setProgressPreview);
  const [at, setAt] = useState<number | null>(null);
  return (
    <div
      className={cn("relative", className)}
      onPointerMove={(e) => {
        const box = e.currentTarget.getBoundingClientRect();
        setAt(Math.min(1, Math.max(0, (e.clientX - box.left) / box.width)));
      }}
      onPointerLeave={() => setAt(null)}
    >
      {at !== null && durationMs > 0 && (
        <span
          aria-hidden
          className="pointer-events-none absolute bottom-full z-20 -translate-x-1/2 rounded-md bg-foreground px-1.5 py-0.5 text-xs font-medium tabular-nums text-background"
          style={{ left: `clamp(2.75rem, ${at * 100}%, calc(100% - 2.75rem))` }}
        >
          {formatDuration(at * durationMs)} / {formatDuration(durationMs)}
        </span>
      )}
      <Slider
        aria-label="Seek"
        aria-valuetext={formatDuration(progressMs)}
        wavy={isPlaying && !thin}
        className={thin ? "py-1" : undefined}
        value={[progressMs]}
        max={durationMs || 100}
        step={1000}
        disabled={!durationMs}
        onValueChange={([v]) => preview(v)}
        onValueCommit={([v]) => void seek(v)}
      />
    </div>
  );
}

function Transport({ small, previous: showPrevious = true }: { small?: boolean; previous?: boolean }) {
  const isPlaying = usePlayerStore((s) => s.isPlaying);
  const togglePlay = usePlayerStore((s) => s.togglePlay);
  const next = usePlayerStore((s) => s.nextTrack);
  const previous = usePlayerStore((s) => s.previousTrack);
  const Icon = isPlaying ? Pause : Play;
  return (
    <div className="flex items-center gap-1">
      {showPrevious && <IconButton label="Previous" onClick={() => void previous()}><SkipBack className="h-4 w-4" /></IconButton>}
      <Button
        title={isPlaying ? "Pause" : "Play"}
        aria-label={isPlaying ? "Pause" : "Play"}
        size="icon-sm"
        data-playing={isPlaying ? "true" : "false"}
        className={cn("m3-play-fab m3-play-glow relative rounded-full", small ? "h-8 w-8" : "h-9 w-9")}
        onClick={() => void togglePlay()}
      >
        <Icon className={cn("h-4 w-4 fill-current", !isPlaying && "ml-0.5")} />
      </Button>
      <IconButton label="Next" onClick={() => void next()}><SkipForward className="h-4 w-4" /></IconButton>
    </div>
  );
}

function Volume({ slider = true }: { slider?: boolean }) {
  const volume = usePlayerStore((s) => s.volumePercent);
  const setVolume = usePlayerStore((s) => s.setVolume);
  const preview = usePlayerStore((s) => s.setVolumePreview);
  const toggleMute = usePlayerStore((s) => s.toggleMute);
  const Icon = volume === 0 ? VolumeX : Volume2;
  return (
    <div className="flex min-w-0 items-center gap-1">
      <IconButton label={volume === 0 ? "Unmute" : "Mute"} onClick={toggleMute}><Icon className="h-4 w-4" /></IconButton>
      {slider && <Slider aria-label="Volume" className="max-w-20" value={[volume]} max={100} step={1} onValueChange={([v]) => preview(v)} onValueCommit={([v]) => setVolume(v)} />}
    </div>
  );
}

function FavoriteHeart() {
  const favorite = useWidgetFavorite();
  if (!favorite) return null;
  return (
    <IconButton label={favorite.saved ? "Remove from favorites" : "Add to favorites"} pressed={favorite.saved} onClick={favorite.toggle}>
      <Heart className={cn("h-4 w-4", favorite.saved && "fill-current text-primary")} />
    </IconButton>
  );
}

function MenuButton({ onMenu }: { onMenu: (x: number, y: number) => void }) {
  return (
    <IconButton label="Widget options" onClick={(e) => { const box = e.currentTarget.getBoundingClientRect(); onMenu(box.left, box.bottom); }}>
      <MoreHorizontal className="h-4 w-4" />
    </IconButton>
  );
}

function CloseButton({ onExit }: { onExit: () => void }) {
  return <IconButton label="Close widget" onClick={onExit}><X className="h-4 w-4" /></IconButton>;
}

function IconButton({ label, pressed, onClick, children }: {
  label: string; pressed?: boolean; onClick: (e: React.MouseEvent<HTMLButtonElement>) => void; children: ReactNode;
}) {
  return (
    <Button title={label} aria-label={label} aria-pressed={pressed} variant="ghost" size="icon-sm" className="h-7 w-7 shrink-0 rounded-full" onClick={onClick}>
      {children}
    </Button>
  );
}

function MenuRows({ entries }: { entries: MenuEntry[] }) {
  return entries.map((entry, i) => {
    if (entry === "separator") return <DropdownMenuSeparator key={i} />;
    if ("items" in entry) {
      return (
        <DropdownMenuSub key={entry.label}>
          <DropdownMenuSubTrigger>{entry.label}<ChevronRight className="ml-auto" /></DropdownMenuSubTrigger>
          <DropdownMenuSubContent><MenuRows entries={entry.items} /></DropdownMenuSubContent>
        </DropdownMenuSub>
      );
    }
    return (
      <DropdownMenuItem key={entry.label} onSelect={entry.onSelect}>
        {entry.label}
        {entry.checked && <Check className="ml-auto" />}
      </DropdownMenuItem>
    );
  });
}
