import { useEffect, useState } from "react";
import { Play, RefreshCw, Square, X } from "lucide-react";
import { Cassette } from "@/components/tape/Cassette";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { toRef } from "@/lib/local/playlists";
import type { LocalTrack } from "@/lib/local/types";
import { type Mixtape, type Side, SIDE_NAMES, sideMs, type TapeSong } from "@/lib/tape/mixtape";
import { cn, formatDuration } from "@/lib/utils";
import { usePlayerStore } from "@/store/playerStore";
import { useTapeStore } from "@/store/tapeStore";

/** The reels spin for this long before the tape gets to another song. */
const WIND_MS = 700;

/** Which song of the side plays, and how much of the side comes after this place. */
function placeOn(side: readonly TapeSong[], path: string | undefined, progressMs: number, upNext: number): { at: number; leftMs: number } {
  // The last ones are still in the queue. Songs that aren't in the library never got there.
  let at = Math.max(0, side.length - 1 - upNext);
  if (side[at]?.path !== path) at = Math.max(0, side.findIndex((s) => s.path === path));
  const song = side[at];
  const gone = Math.max(0, progressMs - (song?.fromMs ?? 0));
  return { at, leftMs: Math.max(0, sideMs(side.slice(at)) - gone) };
}

const minutes = (ms: number) => (ms < 60_000 ? "less than a minute" : `${Math.round(ms / 60_000)} min`);

/** The tape that plays or is being recorded, in the player. It can be turned over, taken out and wound to a song. */
export function TapeChip({ className }: { className?: string }) {
  const deck = useTapeStore((s) => s.deck);
  const recording = useTapeStore((s) => s.recording);
  const tape = useTapeStore((s) => (s.recording ? s.drafts.find((t) => t.id === s.recording?.id) : s.tapes.find((t) => t.id === s.deck?.id)));
  if (!tape) return null;
  if (recording) return <Recording tape={tape} side={recording.side} leftMs={recording.leftMs} className={className} />;
  // While it waits, `TapeTurn` has the floor
  return deck && !deck.waiting ? <Playing key={`${deck.id} ${deck.side} ${deck.extra?.path}`} tape={tape} side={deck.side} extra={deck.extra} className={className} /> : null;
}

function Playing({ tape, side, extra, className }: { tape: Mixtape; side: Side; extra?: LocalTrack; className?: string }) {
  const path = usePlayerStore((s) => s.localPlaying()?.path);
  const isPlaying = usePlayerStore((s) => s.isPlaying);
  const progressMs = usePlayerStore((s) => s.progressMs);
  const upNext = usePlayerStore((s) => s.queue.length);
  const { play, turnOver, eject } = useTapeStore.getState();
  const [winding, setWinding] = useState<number | null>(null);
  const songs = extra ? [toRef(extra)] : tape.sides[side];
  const name = extra ? "C" : SIDE_NAMES[side];
  const other = SIDE_NAMES[side === 0 ? 1 : 0];
  const { at, leftMs } = placeOn(songs, path, progressMs, upNext);
  const part = 1 - leftMs / Math.max(1, sideMs(songs));
  const label = `${tape.label || "Untitled"}, side ${name}, ${minutes(leftMs)} left`;

  useEffect(() => {
    if (winding === null) return;
    const timer = window.setTimeout(() => {
      setWinding(null);
      void play(tape.id, side, winding);
    }, WIND_MS);
    return () => window.clearTimeout(timer);
  }, [winding, play, tape.id, side]);

  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <button type="button" title={label} aria-label={label} className={cn("tape-chip", className)}>
          <Cassette tape={tape} side={side} isSideC={Boolean(extra)} part={part} moves={winding !== null ? (winding < at ? "back" : "on") : isPlaying ? "play" : undefined} className="w-11 shrink-0" />
        </button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="max-h-[min(28rem,70vh)] w-72 max-w-[calc(100vw-2rem)] overflow-y-auto">
        <DropdownMenuLabel>
          <span className="block truncate">{tape.label || "Untitled"}</span>
          <span className="block text-xs font-normal text-muted-foreground">Side {name}, {minutes(leftMs)} left</span>
        </DropdownMenuLabel>
        {tape.sides[side === 0 ? 1 : 0].length > 0 && <DropdownMenuItem onSelect={turnOver}><RefreshCw /> Turn to side {other}</DropdownMenuItem>}
        <DropdownMenuItem onSelect={eject}><X /> Take it out</DropdownMenuItem>
        <DropdownMenuSeparator />
        {songs.map((song, i) => (
          <DropdownMenuItem key={`${song.path} ${i}`} title={`Wind to ${song.title}`} onSelect={() => (extra ? void usePlayerStore.getState().seek(0) : setWinding(i))}>
            {i === at ? <Play className="fill-current text-primary" /> : <span aria-hidden className="w-4 shrink-0 text-center text-xs tabular-nums text-muted-foreground">{i + 1}</span>}
            <span className={cn("min-w-0 flex-1 truncate", i === at && "text-primary")}>{song.title}</span>
            <span className="text-xs tabular-nums text-muted-foreground">{formatDuration(sideMs([song]))}</span>
          </DropdownMenuItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

function Recording({ tape, side, leftMs, className }: { tape: Mixtape; side: Side; leftMs: number; className?: string }) {
  const isPlaying = usePlayerStore((s) => s.isPlaying && s.localActive);
  const { stopRecording, record } = useTapeStore.getState();
  const label = `Recording side ${SIDE_NAMES[side]}, ${formatDuration(leftMs)} left`;
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <button type="button" title={label} aria-label={label} className={cn("tape-chip", className)}>
          <Cassette tape={tape} side={side} moves={isPlaying ? "play" : undefined} className="w-11 shrink-0" />
          <span className="tape-rec tabular-nums"><i data-on={isPlaying || undefined} /> {formatDuration(leftMs)}</span>
        </button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-64">
        <DropdownMenuLabel>
          <span className="block">Recording side {SIDE_NAMES[side]}</span>
          <span className="block text-xs font-normal text-muted-foreground">{isPlaying ? `${formatDuration(leftMs)} left. Everything you play goes on it.` : "Waits for you to play a song from your library."}</span>
        </DropdownMenuLabel>
        {side === 0 && <DropdownMenuItem onSelect={() => {
          stopRecording();
          record(useTapeStore.getState().drafts.find((t) => t.id === tape.id) ?? tape, 1);
        }}><RefreshCw /> Go on with side B</DropdownMenuItem>}
        <DropdownMenuItem onSelect={stopRecording}><Square className="fill-current" /> Stop recording</DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
