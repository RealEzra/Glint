import { type CSSProperties, memo, type PointerEvent, useCallback, useMemo, useRef, useState } from "react";
import { useTrackFinder } from "@/components/library/useLibrary";
import { Slider } from "@/components/ui/slider";
import { useLyrics } from "@/hooks/useLyrics";
import { useSongLoop } from "@/hooks/useSongLoop";
import { useSongShape } from "@/hooks/useSongShape";
import { buildTimeline, itemAt } from "@/lib/lyrics/timeline";
import { labelAt, markNear, type SeekMark, seekMarks } from "@/lib/player/seekMarks";
import { cn, formatDuration } from "@/lib/utils";
import { useAppStore } from "@/store/appStore";
import { libraryCopy } from "@/store/djStore";
import { type TrackBookmark, useExtrasStore } from "@/store/extrasStore";
import { useMomentsStore } from "@/store/momentsStore";
import { usePlayerStore } from "@/store/playerStore";

/** A click this close to a bookmark goes right to it. */
const NEAR_PX = 7;
const NEAR_PX_TOUCH = 14;
const NO_BOOKMARKS: TrackBookmark[] = [];

/** The bookmarks, moments and loop of the song that plays. */
function useSeekMarks(): SeekMark[] {
  const track = usePlayerStore((s) => s.track);
  const bookmarks = useExtrasStore((s) => (track && s.trackNotes[track.id]?.bookmarks) || NO_BOOKMARKS);
  const saved = useMomentsStore((s) => s.moments);
  const finder = useTrackFinder();
  const loop = useSongLoop();
  const moments = useMemo(() => {
    const path = saved.length > 0 && libraryCopy(track, finder)?.path;
    return path ? saved.filter((m) => finder.find(m)?.path === path) : [];
  }, [saved, track, finder]);
  const durationMs = track?.durationMs ?? 0;
  const [from, to] = [loop?.from ?? null, loop?.to ?? null];
  return useMemo(
    () => seekMarks({ durationMs, bookmarks, moments, loop: from !== null && to !== null ? { from, to } : null }),
    [durationMs, bookmarks, moments, from, to]
  );
}

const Marks = memo(function Marks({ marks, durationMs }: { marks: SeekMark[]; durationMs: number }) {
  if (marks.length === 0) return null;
  return (
    <div aria-hidden className="seek-marks">
      {marks.map(({ id, kind, fromMs, toMs }) => (
        <span key={id} data-kind={kind} style={{ left: `${(fromMs / durationMs) * 100}%`, width: `${((toMs - fromMs) / durationMs) * 100}%` }} />
      ))}
    </div>
  );
});

const SHAPE_HEIGHT = 20;

/** How loud each part of the song is, like a drawing of it. What was played already is in color. */
const Shape = memo(function Shape({ bars }: { bars: number[] }) {
  // Quiet parts would hardly show otherwise
  const path = bars.map((bar, i) => {
    const half = Math.max(1, (Math.sqrt(bar) * SHAPE_HEIGHT) / 2);
    return `M${i + 0.5} ${SHAPE_HEIGHT / 2 - half}v${half * 2}`;
  }).join("");
  return (
    <svg aria-hidden viewBox={`0 0 ${bars.length} ${SHAPE_HEIGHT}`} preserveAspectRatio="none" className="seek-shape" style={{ height: SHAPE_HEIGHT }}>
      <path d={path} />
      <path d={path} data-played />
    </svg>
  );
});

/** The time at a place on the seek bar, with what's sung there. */
export function SeekPreview({ ms, durationMs, label, className }: { ms: number; durationMs: number; label?: string | null; className?: string }) {
  const track = usePlayerStore((s) => s.track);
  const offsetMs = useAppStore((s) => s.lyricsOffsetMs);
  const { data } = useLyrics(track, Boolean(track), false);
  const lines = data?.syncedLines;
  const timeline = useMemo(() => buildTimeline(lines ?? [], durationMs), [lines, durationMs]);
  const item = timeline[itemAt(timeline, ms + offsetMs)];
  // One line, or it would cover the buttons above the seek bar
  const here = label ?? (item?.kind === "lyric" ? item.text : null);
  const at = Math.min(1, Math.max(0, ms / durationMs)) * 100;
  return (
    <div aria-hidden className={cn("pointer-events-none absolute inset-x-0 bottom-full z-20 mb-1", className)}>
      {/* Moves less than the pointer, so it never sticks out at the ends */}
      <div className="absolute bottom-0 w-max max-w-[min(100%,20rem)] rounded-md bg-foreground px-2 py-0.5 text-center text-xs font-medium text-background shadow-sm" style={{ left: `${at}%`, transform: `translateX(-${at}%)` }}>
        <p className="truncate"><span className="tabular-nums">{formatDuration(ms)}</span>{here && ` · ${here}`}</p>
      </div>
    </div>
  );
}

/** Where the song is. It also shows bookmarks, moments and the loop, and what's sung at the place someone points at. */
export function SeekBar() {
  const progressMs = usePlayerStore((s) => s.progressMs);
  const durationMs = usePlayerStore((s) => s.track?.durationMs) || 0;
  const isPlaying = usePlayerStore((s) => s.isPlaying);
  const { seek, setProgressPreview } = usePlayerStore.getState();
  const marks = useSeekMarks();
  const shape = useSongShape();
  const box = useRef<HTMLDivElement>(null);
  /** Where someone points, from 0 to 1. */
  const [pointsAt, setPointsAt] = useState<number | null>(null);
  /** A press that hasn't moved. Dragging goes exactly where it's let go. */
  const press = useRef<{ x: number; touch: boolean } | null>(null);

  const near = (touch: boolean) => ((touch ? NEAR_PX_TOUCH : NEAR_PX) / (box.current?.clientWidth || 1)) * durationMs;
  const point = (e: PointerEvent) => {
    const { left, width } = box.current!.getBoundingClientRect();
    if (width > 0) setPointsAt(Math.min(1, Math.max(0, (e.clientX - left) / width)));
  };
  const leave = useCallback(() => setPointsAt(null), []);
  const ms = pointsAt === null ? 0 : pointsAt * durationMs;
  return (
    <div
      ref={box}
      data-shaped={shape ? "" : undefined}
      style={shape ? ({ "--played": `${durationMs ? Math.min(100, (progressMs / durationMs) * 100) : 0}%` } as CSSProperties) : undefined}
      className="glint-bar-seek relative min-w-0 flex-1"
      onPointerDownCapture={(e) => {
        press.current = { x: e.clientX, touch: e.pointerType === "touch" };
        point(e);
      }}
      onPointerMove={(e) => {
        if (press.current && Math.abs(e.clientX - press.current.x) > 4) press.current = null;
        // A finger only points while it's down
        if (e.pointerType !== "touch" || e.buttons > 0) point(e);
      }}
      onPointerUp={(e) => {
        press.current = null;
        if (e.pointerType === "touch") leave();
      }}
      onPointerCancel={() => {
        press.current = null;
        leave();
      }}
      onPointerLeave={leave}
    >
      {pointsAt !== null && durationMs > 0 && <SeekPreview ms={ms} durationMs={durationMs} label={labelAt(marks, ms, near(false))} />}
      {shape && <Shape bars={shape} />}
      <Marks marks={marks} durationMs={durationMs} />
      <Slider
        aria-label="Seek"
        aria-valuetext={formatDuration(progressMs)}
        wavy={isPlaying}
        value={[durationMs ? progressMs : 0]}
        max={durationMs || 100}
        disabled={!durationMs}
        step={1000}
        onValueChange={([value]) => setProgressPreview(value)}
        onValueCommit={([value]) => void seek((press.current && markNear(marks, value, near(press.current.touch))?.fromMs) ?? value)}
      />
    </div>
  );
}
