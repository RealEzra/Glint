import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { AudioWaveform, GraduationCap, Keyboard, Maximize2, Mic2, MicOff, MoreHorizontal, PencilLine, Repeat, Share2, TextCursorInput, Waypoints, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { PracticeTools } from "@/components/effects/Practice";
import { useRepeatLines } from "@/components/effects/RepeatLines";
import { PracticeDialog } from "@/components/player/PracticeDialog";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { ScrollArea } from "@/components/ui/scroll-area";
import { AmbientBackdrop } from "@/components/shared/AmbientBackdrop";
import { CatchWord, useCatchWord } from "@/components/shared/CatchWord";
import { LyricCardDialog } from "@/components/shared/LyricCardDialog";
import { EditLyricsDialog } from "@/components/shared/EditLyricsDialog";
import { SongTiming } from "@/components/settings/LyricsTiming";
import { PlayLyrics, usePlayLyrics } from "@/components/shared/PlayLyrics";
import { SingBack, useSingBack } from "@/components/shared/SingBack";
import { SyncedLyrics } from "@/components/shared/SyncedLyrics";
import { TypeAlong, useTypeAlong } from "@/components/shared/TypeAlong";
import { useWordWalk, WordWalk } from "@/components/shared/WordWalk";
import { useMediaQuery } from "@/hooks/useMediaQuery";
import { practiceName, useEffectsWork } from "@/lib/effects/available";
import { setQuieterVocals } from "@/lib/effects/karaoke";
import { cn } from "@/lib/utils";
import { useAppStore } from "@/store/appStore";
import { useEffectsStore } from "@/store/effectsStore";
import { usePlayerStore } from "@/store/playerStore";
import { useAskedWindow } from "@/store/windowStore";

/** Longer than the slowest fade in index.css. */
const FADE_MS = 450;

/**
 * Behind the whole window while the Karaoke page is open. It fades over the other pages' backdrop, so it isn't part of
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

/** Lyrics to sing along with, and what helps with that: quieter vocals, another key, and practicing part by part. */
export function LyricsView() {
  const track = usePlayerStore((s) => s.track);
  const localActive = usePlayerStore((s) => s.localActive);
  const ambientOpen = useAppStore((s) => s.ambientOpen);
  const setAmbientOpen = useAppStore((s) => s.setAmbientOpen);
  const works = useEffectsWork();
  const quieter = useEffectsStore((s) => s.effects.lessVocals > 0);
  const [cardOpen, setCardOpen] = useState(false);
  const [editOpen, setEditOpen] = useState(false);
  const [practicing, setPracticing] = useState(false);
  // Beside the lyrics there's only room in wider windows
  const wide = useMediaQuery("(min-width: 1024px)");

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

  const repeat = useRepeatLines(() => setPracticing(true));
  const words = usePlayLyrics();
  const typing = useTypeAlong();
  const walk = useWordWalk();
  const catching = useCatchWord();
  const singing = useSingBack();
  const game = words.on || typing.song !== null || walk.on || catching.song !== null || singing.on;
  // The words may still be on their way
  useAskedWindow({ type: typing.start }, typing.can && !game);
  useAskedWindow({ catch: catching.start }, catching.can && !game);
  const afterMenu = useRef<(() => void) | null>(null);

  const more = [
    ...(repeat.canStart && !game ? [{ label: "Repeat a verse", icon: Repeat, run: repeat.start }] : []),
    ...(words.can && !game && !repeat.picking ? [{ label: "Play the lyrics", icon: AudioWaveform, run: words.start }] : []),
    ...(typing.can && !game && !repeat.picking ? [{ label: "Type along", icon: Keyboard, run: typing.start }] : []),
    ...(catching.can && !game && !repeat.picking ? [{ label: "Catch the word", icon: TextCursorInput, run: catching.start }] : []),
    ...(walk.can && !game && !repeat.picking ? [{ label: "Follow a word", icon: Waypoints, run: walk.start }] : []),
    ...(singing.can && !game && !repeat.picking ? [{ label: "Sing it back", icon: Mic2, run: singing.start }] : []),
    { label: "Change lyrics", icon: PencilLine, run: () => setEditOpen(true) },
    { label: "Share a lyric card", icon: Share2, run: () => setCardOpen(true) },
    { label: "Ambient player", icon: Maximize2, run: () => setAmbientOpen(true) },
  ];
  const pill = "rounded-full bg-foreground/8 hover:bg-foreground/15";
  const docked = practicing && wide && Boolean(track);

  return (
    // Takes back the room the page leaves at its end
    <div ref={viewRef} className="lyrics-page relative -mb-8 flex min-h-80 flex-col overflow-clip">
      <div className={cn("relative z-10 mx-auto flex w-full flex-wrap items-center justify-between gap-x-6 gap-y-3 px-5 pt-5 pb-2 sm:px-10", docked ? "max-w-7xl" : "max-w-5xl")}>
        <div className="min-w-0 max-w-full flex-1 basis-52">
          <h1 className="truncate text-xl font-bold tracking-tight">{track?.title ?? "Nothing playing"}</h1>
          <p className="truncate text-sm text-foreground/75">{track?.artist ?? "Play a song to sing along."}</p>
        </div>
        {track && (
          <div className="flex flex-wrap items-center gap-1.5">
            <SongTiming song={track} />
            {works && (
              <Button variant="ghost" size="sm" aria-pressed={quieter} title="Turns the singer down. It works best with studio recordings." onClick={() => setQuieterVocals(!quieter)} className={cn(pill, quieter && "bg-primary text-primary-foreground hover:bg-primary/90 hover:text-primary-foreground")}>
                <MicOff className="h-3.5 w-3.5" /> Quieter vocals
              </Button>
            )}
            <Button variant="ghost" size="sm" aria-expanded={practicing} onClick={() => setPracticing((on) => !on)} className={cn(pill, practicing && "text-primary")}>
              {localActive ? <GraduationCap className="h-3.5 w-3.5" /> : <Repeat className="h-3.5 w-3.5" />} {practiceName(localActive)}
            </Button>
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button variant="ghost" size="sm" className={pill}><MoreHorizontal className="h-3.5 w-3.5" /> More</Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent
                align="end"
                onCloseAutoFocus={() => {
                  // Wait until the menu has given focus back, so what opens next can take it
                  const run = afterMenu.current;
                  afterMenu.current = null;
                  if (run) window.setTimeout(run);
                }}
              >
                {more.map(({ label, icon: Icon, run }) => (
                  <DropdownMenuItem key={label} onSelect={() => (afterMenu.current = run)}><Icon /> {label}</DropdownMenuItem>
                ))}
              </DropdownMenuContent>
            </DropdownMenu>
          </div>
        )}
      </div>

      {!game && repeat.bar}

      <div className={cn("relative z-10 mx-auto flex min-h-0 w-full flex-1", docked ? "max-w-7xl" : "max-w-none")}>
        <div className="flex min-h-0 min-w-0 flex-1 flex-col">
          {words.on ? <PlayLyrics onEnd={words.stop} /> : typing.song ? <TypeAlong song={typing.song} onEnd={typing.stop} /> : catching.song ? <CatchWord song={catching.song} onEnd={catching.stop} /> : walk.on ? <WordWalk onEnd={walk.stop} /> : singing.on ? <SingBack onEnd={singing.stop} /> : <ScrollArea className="lyrics-fade min-h-0 flex-1">
            <div className="mx-auto max-w-5xl px-2 sm:px-7">
              <SyncedLyrics large furigana visible={!ambientOpen} picking={repeat.picking} onEdit={() => setEditOpen(true)} />
            </div>
          </ScrollArea>}
        </div>
        {docked && (
          <aside aria-label={practiceName(localActive)} className="mb-5 mr-10 flex w-80 shrink-0 flex-col self-start overflow-hidden rounded-3xl border border-border/60 bg-card/85 shadow-lg xl:w-88" style={{ maxHeight: "calc(100% - 1.25rem)" }}>
            <div className="flex items-center justify-between py-2.5 pl-5 pr-3">
              <h2 className="text-base font-semibold">{practiceName(localActive)}</h2>
              <Button aria-label="Close practice" variant="ghost" size="icon-sm" className="rounded-full" onClick={() => setPracticing(false)}><X /></Button>
            </div>
            <div className="min-h-0 overflow-y-auto px-5 pb-5"><PracticeTools /></div>
          </aside>
        )}
      </div>

      <PracticeDialog open={practicing && !wide} onOpenChange={setPracticing} />
      <LyricCardDialog open={cardOpen} onOpenChange={setCardOpen} />
      <EditLyricsDialog open={editOpen} onOpenChange={setEditOpen} />
    </div>
  );
}
