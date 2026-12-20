import { Maximize2, Pause, Play, SkipBack, SkipForward } from "lucide-react";
import { Button } from "@/components/ui/button";
import { AmbientBackdrop } from "@/components/shared/AmbientBackdrop";
import { EqualizerBars } from "@/components/shared/EqualizerBars";
import { usePlayerStore } from "@/store/playerStore";

interface MiniPlayerViewProps {
  onExit: () => void;
}

export function MiniPlayerView({ onExit }: MiniPlayerViewProps) {
  const track = usePlayerStore((s) => s.track);
  const isPlaying = usePlayerStore((s) => s.isPlaying);
  const progressMs = usePlayerStore((s) => s.progressMs);
  const currentLyric = usePlayerStore((s) => s.currentLyric);
  const togglePlay = usePlayerStore((s) => s.togglePlay);
  const nextTrack = usePlayerStore((s) => s.nextTrack);
  const previousTrack = usePlayerStore((s) => s.previousTrack);

  const progressPct = track?.durationMs ? Math.min(100, (progressMs / track.durationMs) * 100) : 0;

  return (
    <div className="relative flex h-full w-full flex-col justify-between overflow-hidden bg-background text-foreground p-3.5 select-none">
      <AmbientBackdrop coverUrl={track?.coverUrl} isPlaying={isPlaying} />

      <div className="glass-panel relative z-10 flex h-full flex-col justify-between rounded-2xl p-3">
        <div className="flex items-center gap-3">
          <div className="h-14 w-14 shrink-0 overflow-hidden rounded-xl bg-muted shadow-md ring-1 ring-white/15">
            {track?.coverUrl ? (
              <img src={track.coverUrl} alt="" className="h-full w-full object-cover" />
            ) : (
              <div className="flex h-full w-full items-center justify-center text-lg text-muted-foreground">♪</div>
            )}
          </div>

          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-1.5">
              <EqualizerBars bars={3} className="h-3" />
              <p className="truncate text-sm font-bold">{track?.title ?? "Nothing Playing"}</p>
            </div>
            <p className="truncate text-xs text-foreground/70">{track?.artist ?? "Glint Mini"}</p>
            {currentLyric && (
              <p className="mt-1 truncate text-[11px] font-medium text-primary">{currentLyric}</p>
            )}
          </div>

          <Button variant="ghost" size="icon-sm" className="shrink-0 rounded-full" onClick={onExit}>
            <Maximize2 className="h-3.5 w-3.5" />
          </Button>
        </div>

        <div className="space-y-2 pt-2">
          <div className="h-1 w-full overflow-hidden rounded-full bg-foreground/15">
            <div className="h-full rounded-full bg-primary transition-[width] duration-300" style={{ width: `${progressPct}%` }} />
          </div>

          <div className="flex items-center justify-center gap-2">
            <Button variant="ghost" size="icon-sm" className="rounded-full" onClick={previousTrack}>
              <SkipBack className="h-4 w-4" />
            </Button>
            <Button size="icon-sm" data-playing={isPlaying ? "true" : "false"} className="m3-play-fab h-8 w-8 rounded-full" onClick={togglePlay}>
              {isPlaying ? <Pause className="h-3.5 w-3.5 fill-current" /> : <Play className="h-3.5 w-3.5 fill-current ml-0.5" />}
            </Button>
            <Button variant="ghost" size="icon-sm" className="rounded-full" onClick={nextTrack}>
              <SkipForward className="h-4 w-4" />
            </Button>
          </div>
        </div>
      </div>
    </div>
  );
}
