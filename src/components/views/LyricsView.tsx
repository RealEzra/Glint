import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { AudioWaveform, Maximize2, PencilLine, Repeat, Share2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useRepeatLines } from "@/components/effects/RepeatLines";
import { ScrollArea } from "@/components/ui/scroll-area";
import { AmbientBackdrop } from "@/components/shared/AmbientBackdrop";
import { LyricCardDialog } from "@/components/shared/LyricCardDialog";
import { EditLyricsDialog } from "@/components/shared/EditLyricsDialog";
import { SongTiming } from "@/components/settings/LyricsTiming";
import { PlayLyrics, usePlayLyrics } from "@/components/shared/PlayLyrics";
import { SyncedLyrics } from "@/components/shared/SyncedLyrics";
import { useAppStore } from "@/store/appStore";
import { usePlayerStore } from "@/store/playerStore";

/** Longer than the slowest fade in index.css. */
const FADE_MS = 450;

/**
 * Behind the whole window while the lyrics page is open. It fades over the other pages' backdrop, so it isn't part of
 * the page itself. `still` holds it while something covers it.
 */
export function LyricsBackdrop({ shown, still }: { shown: boolean; still: boolean }) {
  const coverUrl = usePlayerStore((s) => s.track?.coverUrl);
  const isPlaying = usePlayerStore((s) => s.isPlaying);
  const [mounted, setMounted] = useState(shown);
  if (shown && !mounted) setMounted(true);
  useEffect(() => {
    if (shown) return;
    // A timer, because there's no animation to wait for when motion is reduced
    const timer = window.setTimeout(() => setMounted(false), FADE_MS);
    return () => window.clearTimeout(timer);
  }, [shown]);
  if (!mounted) return null;
  return (
    <div aria-hidden data-lyrics-backdrop={shown} className="pointer-events-none absolute inset-0 bg-background">
      <AmbientBackdrop coverUrl={coverUrl} isPlaying={isPlaying && !still} />
    </div>
  );
}

export function LyricsView() {
  const track = usePlayerStore((s) => s.track);
  const ambientOpen = useAppStore((s) => s.ambientOpen);
  const setAmbientOpen = useAppStore((s) => s.setAmbientOpen);
  const [cardOpen, setCardOpen] = useState(false);
  const [editOpen, setEditOpen] = useState(false);

  // As tall as the page's own scroll area, so only the lyrics scroll and the title and buttons stay in place
  const viewRef = useRef<HTMLDivElement | null>(null);
  useLayoutEffect(() => {
    const view = viewRef.current;
    const page = view?.closest<HTMLElement>("[data-radix-scroll-area-viewport]");
    if (!view || !page) return;
    const fit = () => (view.style.height = `${page.clientHeight}px`);
    fit();
    const watcher = new ResizeObserver(fit);
    watcher.observe(page);
    return () => watcher.disconnect();
  }, []);

  const repeat = useRepeatLines();
  const words = usePlayLyrics();

  const actions = [
    ...(repeat.canStart && !words.on ? [{ label: "Repeat a verse", icon: Repeat, onClick: repeat.start }] : []),
    ...(words.can && !words.on && !repeat.picking ? [{ label: "Play the lyrics", icon: AudioWaveform, onClick: words.start }] : []),
    { label: "Change lyrics", icon: PencilLine, onClick: () => setEditOpen(true) },
    { label: "Share a lyric card", icon: Share2, onClick: () => setCardOpen(true) },
    { label: "Ambient player", icon: Maximize2, onClick: () => setAmbientOpen(true) },
  ];

  return (
    // Takes back the room the page leaves at its end
    <div ref={viewRef} className="lyrics-page relative -mb-8 flex min-h-80 flex-col overflow-clip">
      <div className="relative z-10 mx-auto flex w-full max-w-5xl flex-wrap items-center justify-between gap-x-6 gap-y-3 px-5 pt-5 pb-2 sm:px-10">
        <div className="min-w-0 max-w-full flex-1 basis-52">
          <h1 className="truncate text-xl font-bold tracking-tight">{track?.title ?? "Nothing playing"}</h1>
          {track && <p className="truncate text-sm text-foreground/75">{track.artist}</p>}
        </div>
        {track && (
          <div className="flex items-center gap-1.5">
            <SongTiming song={track} />
            {actions.map(({ label, icon: Icon, onClick }) => (
              <Button key={label} variant="ghost" size="sm" aria-label={label} title={label} onClick={onClick} className="rounded-full bg-foreground/8 hover:bg-foreground/15">
                <Icon className="h-3.5 w-3.5" />
                <span className="hidden lg:inline">{label}</span>
              </Button>
            ))}
          </div>
        )}
      </div>

      {!words.on && repeat.bar}

      {words.on ? <PlayLyrics onEnd={words.stop} /> : <ScrollArea className="lyrics-fade relative z-10 min-h-0 flex-1">
        <div className="mx-auto max-w-5xl px-2 sm:px-7">
          <SyncedLyrics large furigana visible={!ambientOpen} picking={repeat.picking} onEdit={() => setEditOpen(true)} />
        </div>
      </ScrollArea>}

      <LyricCardDialog open={cardOpen} onOpenChange={setCardOpen} />
      <EditLyricsDialog open={editOpen} onOpenChange={setEditOpen} />
    </div>
  );
}
