import { type ReactNode, useEffect, useLayoutEffect, useRef, useState } from "react";
import { Mic2 } from "lucide-react";
import { SongNote } from "@/components/party/SongNote";
import { AmbientCover } from "@/components/player/AmbientCover";
import { SeekRow } from "@/components/player/SeekRow";
import { FadeSwap } from "@/components/shared/FadeSwap";
import { SyncedLyrics } from "@/components/shared/SyncedLyrics";
import { Button } from "@/components/ui/button";
import { ScrollArea } from "@/components/ui/scroll-area";
import { useLyrics } from "@/hooks/useLyrics";
import { useSharpCover } from "@/hooks/useSharpCover";
import { inInterlude } from "@/lib/lyrics/interlude";
import { useReducedMotion } from "@/lib/motion";
import { cn } from "@/lib/utils";
import { type CoverShape, useAppStore } from "@/store/appStore";
import { type CompanionTrack, usePlayerStore } from "@/store/playerStore";

/** Whether this song has lyrics to show. While they're looked up it stays as it was, so the cover doesn't move twice. */
function useHasLyrics() {
  const track = usePlayerStore((s) => s.track);
  const { data, isLoading } = useLyrics(track, Boolean(track));
  const synced = Boolean(data && !data.instrumental && data.syncedLines.length > 0);
  const found = synced || Boolean(data && !data.instrumental && data.plainLyrics);
  const [has, setHas] = useState(true);
  useEffect(() => {
    if (!isLoading) setHas(found);
  }, [isLoading, found]);
  return { hasLyrics: Boolean(track) && (isLoading ? has : found), synced };
}

/** True during a long part without singing. */
function useInterlude(): boolean {
  const [active, setActive] = useState(inInterlude);
  useEffect(() => {
    setActive(inInterlude());
    const onInterlude = (e: Event) => setActive(Boolean((e as CustomEvent<{ active?: boolean }>).detail?.active));
    window.addEventListener("glint:interlude", onInterlude);
    return () => window.removeEventListener("glint:interlude", onInterlude);
  }, []);
  return active;
}

/** From about this many letters, a title takes two lines on phones. */
const LONG_TITLE = 22;

interface StageLayoutProps {
  /** The song on show, which waits a moment for its cover. */
  track: CompanionTrack | null;
  shape: CoverShape;
  queueOpen: boolean;
  queuePanel: ReactNode;
  tools: ReactNode;
  transport: ReactNode;
  volume: ReactNode;
  onEditLyrics: () => void;
}

/** The cover and large lyrics fill the window. Everything is placed with transforms, so nothing wraps again as the controls hide. */
export function StageLayout({ track, shape, queueOpen, queuePanel, tools, transport, volume, onEditLyrics }: StageLayoutProps) {
  const lyricsOn = useAppStore((s) => s.ambientLyrics);
  const setLyricsOn = useAppStore((s) => s.setAmbientLyrics);
  const song = usePlayerStore((s) => s.track?.id);
  const { hasLyrics, synced } = useHasLyrics();
  const showsLyrics = lyricsOn && hasLyrics;
  const cover = useSharpCover(track);
  const interlude = useInterlude() && showsLyrics && !queueOpen;

  const lines = useRef<HTMLDivElement>(null);
  const lastSong = useRef(song);
  const reducedMotion = useReducedMotion();
  useLayoutEffect(() => {
    if (lastSong.current === song) return;
    lastSong.current = song;
    if (!reducedMotion) lines.current?.animate?.({ opacity: [0, 1] }, { duration: 700, easing: "ease-in" });
  }, [song, reducedMotion]);

  return (
    <div className="stage-box widget-switch-anim relative z-10 min-h-0 flex-1">
      <div className="stage" data-lyrics={showsLyrics} data-queue={queueOpen} data-interlude={interlude} data-long={(track?.title.length ?? 0) > LONG_TITLE || undefined}>
        <div aria-hidden className="stage-scrim" />
        <div className="stage-scene">
          <div className="stage-song">
            <AmbientCover coverUrl={cover} shape={shape} size="h-(--c) w-(--c)" roundedClassName="rounded-3xl" noteClassName="text-8xl" shrinks pausedLabel />
            <FadeSwap id={track?.id ?? ""} className="stage-title">
              <h2 className="line-clamp-2 break-words text-balance sm:block sm:truncate" title={track?.title}>{track?.title ?? "Waiting for music..."}</h2>
              <p className="truncate">{track?.artist ?? "Play any song to begin"}</p>
              <SongNote song={track?.id} />
            </FadeSwap>
          </div>
          <div className="stage-lyrics">
            <ScrollArea className="h-full">
              <div ref={lines}>
                <SyncedLyrics large visible={showsLyrics} onEdit={onEditLyrics} className={cn("stage-lines", synced && "stage-lines-synced")} />
              </div>
            </ScrollArea>
          </div>
        </div>
        <div className="stage-queue">{queuePanel}</div>
        <div className="stage-controls ambient-chrome">
          <SeekRow inline />
          <div className="stage-buttons">
            <div className="stage-tools">{tools}</div>
            {transport}
            <div className="stage-volume">
              <Button
                variant="ghost"
                size="icon-sm"
                aria-label="Show lyrics"
                aria-pressed={lyricsOn}
                title={!hasLyrics && track ? "No lyrics for this song" : lyricsOn ? "Hide lyrics" : "Show lyrics"}
                className={cn(lyricsOn && hasLyrics && "text-primary")}
                onClick={() => setLyricsOn(!lyricsOn)}
              >
                <Mic2 className="h-4 w-4" />
              </Button>
              {volume}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
