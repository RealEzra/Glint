import { useEffect, useRef, useState } from "react";
import { Eye, Pause, Play, RotateCcw, Undo2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import type { LyricLine } from "@/lib/lyrics/lrclib";
import { lineAt, lyricsPosition, stepBack, tapLine, type TapTimes, toSyncedLines } from "@/lib/lyrics/tapTiming";
import { pressesControl } from "@/lib/playerKeys";
import { cn, formatDuration } from "@/lib/utils";
import { useAppStore } from "@/store/appStore";
import { type CompanionTrack, usePlayerStore } from "@/store/playerStore";

/** The preview starts this long before the first line. */
const LEAD_MS = 2000;

interface TapTimingProps {
  song: CompanionTrack;
  lines: string[];
  /** Kept by the dialog, so looking at another tab doesn't lose them. */
  times: TapTimes;
  setTimes: (times: TapTimes) => void;
  onSave: (lines: LyricLine[]) => void;
}

const isPlayingSong = (song: CompanionTrack) => {
  const { track } = usePlayerStore.getState();
  return track?.id === song.id && track.queueUid === song.queueUid;
};

const positionNow = () => lyricsPosition(usePlayerStore.getState(), useAppStore.getState().lyricsOffsetMs, Date.now());

/** Gives plain lyrics their timing: one tap for each line while the song plays. */
export function TapTiming({ song, lines, times, setTimes, onSave }: TapTimingProps) {
  const isPlaying = usePlayerStore((s) => s.isPlaying);
  const here = usePlayerStore((s) => s.track?.id === song.id && s.track.queueUid === song.queueUid);
  const { togglePlay, seek } = usePlayerStore.getState();
  const [preview, setPreview] = useState(false);
  const [hint, setHint] = useState("");
  const tapButton = useRef<HTMLButtonElement | null>(null);
  /** The press already counted, so the click after it doesn't. */
  const pressed = useRef(false);

  const next = times.length;
  const done = next === lines.length;

  const tap = () => {
    if (preview || done || !isPlayingSong(song)) return;
    if (!usePlayerStore.getState().isPlaying) {
      setHint("");
      void togglePlay();
      return;
    }
    const added = tapLine(times, lines.length, positionNow());
    setHint(added === times ? "This part already has its timing. Go back a line to change it." : "");
    setTimes(added);
  };
  const back = () => {
    const step = stepBack(times, useAppStore.getState().lyricsOffsetMs);
    setTimes(step.times);
    setHint("");
    void seek(step.seekMs);
    if (!isPlaying) void togglePlay();
    tapButton.current?.focus();
  };
  const restart = () => {
    setTimes([]);
    setHint("");
    void seek(0);
    tapButton.current?.focus();
  };
  const showPreview = () => {
    setPreview(true);
    void seek(Math.max(0, times[0] - useAppStore.getState().lyricsOffsetMs - LEAD_MS));
    if (!isPlaying) void togglePlay();
  };

  if (lines.length === 0) {
    return <p className="py-8 text-center text-sm text-muted-foreground">There are no words yet. Add them under <strong>Write or paste</strong>, or find some, then come back.</p>;
  }

  return (
    <div
      className="flex min-h-0 flex-1 flex-col gap-3"
      onKeyDown={(e) => {
        // Space taps from anywhere here, unless it presses another button that was reached by keyboard
        if (e.key !== " " || preview || (e.target !== tapButton.current && pressesControl(e.nativeEvent))) return;
        e.preventDefault();
        if (!e.repeat) tap();
      }}
    >
      {preview ? (
        <Preview lines={lines} times={times} />
      ) : (
        <>
          <p className="text-xs text-muted-foreground">
            Play the song and press the big button or Space right when each line starts.
          </p>
          <ol aria-live="off" className="space-y-1 rounded-xl border border-border/70 p-3 text-center">
            {[next - 1, next, next + 1].map((i) => (
              <li key={i} className={cn("min-h-[1.5em] break-words", i === next ? "text-lg font-bold" : "text-sm text-muted-foreground")}>
                {lines[i]}
                {i === next - 1 && times[i] !== undefined && <span className="ml-2 text-xs tabular-nums">{formatDuration(times[i])}</span>}
              </li>
            ))}
          </ol>
          <Button
            ref={tapButton}
            autoFocus
            // Not disabled, or it would lose the focus and Space with it
            aria-disabled={!here || done}
            className="aria-disabled:opacity-50 h-24 w-full touch-manipulation select-none whitespace-normal rounded-2xl text-base"
            // On press rather than release, which is closer to the beat
            onPointerDown={(e) => {
              if (e.button !== 0) return;
              pressed.current = true;
              tap();
            }}
            onPointerLeave={() => (pressed.current = false)}
            onPointerCancel={() => (pressed.current = false)}
            onClick={() => {
              if (!pressed.current) tap();
              pressed.current = false;
            }}
          >
            {done ? "Every line has its timing" : !isPlaying ? <><Play className="fill-current" /> Play the song</> : "This line starts now"}
          </Button>
        </>
      )}
      <p role="status" className="min-h-4 text-xs text-muted-foreground">
        {!here ? `Another song is playing. Play “${song.title}” to go on.` : hint || `${next} of ${lines.length} lines timed`}
      </p>
      <div className="flex flex-wrap items-center gap-2">
        {preview ? (
          <Button variant="outline" size="sm" onClick={() => setPreview(false)}><Undo2 /> Keep editing</Button>
        ) : (
          <>
            <Button variant="outline" size="sm" disabled={!here || next === 0} onClick={back}><Undo2 /> Back a line</Button>
            <Button variant="ghost" size="sm" disabled={!here || next === 0} onClick={restart}><RotateCcw /> Start over</Button>
          </>
        )}
        <Button variant="ghost" size="sm" disabled={!here} onClick={() => void togglePlay()}>
          {isPlaying ? <><Pause className="fill-current" /> Pause</> : <><Play className="fill-current" /> Play</>}
        </Button>
        {!preview && <Button variant="ghost" size="sm" disabled={!here || next === 0} onClick={showPreview}><Eye /> Preview</Button>}
        <Button size="sm" className="ml-auto" disabled={!done} onClick={() => onSave(toSyncedLines(lines, times))}>Save</Button>
      </div>
    </div>
  );
}

/** The timed lines, following the song like the finished lyrics will. */
function Preview({ lines, times }: { lines: string[]; times: TapTimes }) {
  const [active, setActive] = useState(-1);
  const list = useRef<HTMLOListElement | null>(null);
  useEffect(() => {
    let frame = 0;
    const follow = () => {
      setActive(lineAt(times, positionNow()));
      frame = window.requestAnimationFrame(follow);
    };
    follow();
    return () => window.cancelAnimationFrame(frame);
  }, [times]);

  useEffect(() => {
    const line = list.current?.children[active] as HTMLElement | undefined;
    if (list.current && line) list.current.scrollTop = line.offsetTop - (list.current.clientHeight - line.offsetHeight) / 2;
  }, [active]);

  return (
    <ol ref={list} aria-label="Preview" className="relative h-52 space-y-1.5 overflow-y-auto rounded-xl border border-border/70 p-3 text-center text-sm">
      {times.map((time, i) => (
        <li key={i} aria-current={i === active || undefined} className={cn("break-words", i === active ? "text-base font-bold" : "text-muted-foreground")}>
          <button type="button" className="cursor-pointer" onClick={() => void usePlayerStore.getState().seek(Math.max(0, time - useAppStore.getState().lyricsOffsetMs))}>{lines[i]}</button>
        </li>
      ))}
    </ol>
  );
}
