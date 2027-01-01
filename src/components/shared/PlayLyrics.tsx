import { type KeyboardEvent, type PointerEvent, useEffect, useMemo, useRef, useState } from "react";
import { Play, Repeat, Square, Timer, Trash2, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useLyrics } from "@/hooks/useLyrics";
import { useEffectsWork } from "@/lib/effects/available";
import { itemAt } from "@/lib/lyrics/timeline";
import { moveInRow, type SungPiece, sungLines } from "@/lib/lyrics/pieces";
import { useAppStore } from "@/store/appStore";
import { usePlayerStore } from "@/store/playerStore";

/** More doesn't fit, and nobody would remember the start. */
const MOST = 32;
const board = () => usePlayerStore.getState().words();

type Picked = SungPiece & { key: number };

/** Whether the lyrics of this song can be played, and whether they are. It ends with the song. */
export function usePlayLyrics() {
  const track = usePlayerStore((s) => s.track);
  const works = useEffectsWork();
  const { data } = useLyrics(track, Boolean(track));
  const [song, setSong] = useState<string | null>(null);
  const can = works && Boolean(data?.syncedLines.length);
  return { can, on: can && song !== null && song === track?.id, start: () => setSong(track?.id ?? null), stop: () => setSong(null) };
}

/** The lyrics as keys to play, and a row for a sentence of your own. */
export function PlayLyrics({ onEnd }: { onEnd: () => void }) {
  const track = usePlayerStore((s) => s.track);
  const offsetMs = useAppStore((s) => s.lyricsOffsetMs);
  const size = useAppStore((s) => s.lyricsSize);
  const { data } = useLyrics(track, Boolean(track));
  const lines = useMemo(() => sungLines(data?.syncedLines ?? [], track?.durationMs ?? 0, offsetMs), [data, track?.durationMs, offsetMs]);
  const exact = lines.some((l) => l.exact);

  const [row, setRow] = useState<Picked[]>([]);
  const [onBeat, setOnBeat] = useState(true);
  const [repeat, setRepeat] = useState(false);
  const [problem, setProblem] = useState("");
  /** What's heard: the row, or one piece of the lyrics or the row. */
  const [playing, setPlaying] = useState<{ what: "row" | string; piece: number | null } | null>(null);
  const nextKey = useRef(0);

  useEffect(() => {
    const words = board();
    if (!words) return;
    let here = true;
    void words.open().then((ready) => {
      if (here && ready !== "ready") setProblem(ready === "too-long" ? "This song is too long to play its lyrics." : "Glint can't read this song's file.");
    });
    words.onChange = (piece) => setPlaying((now) => (piece === null ? null : now && { ...now, piece }));
    return () => {
      here = false;
      words.onChange = () => {};
      words.forget();
    };
  }, []);

  const play = async (pieces: SungPiece[], what: string, options?: { onBeat: boolean; repeat: boolean }) => {
    if (pieces.length === 0) return;
    // The one before it ends first, and would take the light with it
    board()?.stop();
    setPlaying({ what, piece: null });
    if (!(await board()?.play(pieces, options))) setPlaying(null);
  };
  const add = (piece: SungPiece) => {
    void play([piece], piece.id);
    setRow((all) => (all.length < MOST ? [...all, { ...piece, key: nextKey.current++ }] : all));
  };
  const change = (next: Picked[]) => {
    if (playing?.what === "row") board()?.stop();
    setRow(next);
  };
  const playRow = (options = { onBeat, repeat }) => void play(row, "row", options);
  const rowPlays = playing?.what === "row";

  useEffect(() => {
    const onKey = (e: globalThis.KeyboardEvent) => {
      if (e.key !== "Escape" || e.defaultPrevented || document.querySelector("[role=dialog][data-state=open]")) return;
      e.preventDefault();
      onEnd();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onEnd]);

  // Starts at the line that's sung
  const list = useRef<HTMLDivElement | null>(null);
  useEffect(() => {
    const { progressMs } = usePlayerStore.getState();
    list.current?.children[Math.max(0, itemAt(lines, progressMs + offsetMs))]?.scrollIntoView({ block: "center" });
    // Only once, or it would move away under someone's mouse
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return (
    <div className="relative z-10 flex min-h-0 flex-1 flex-col">
      <div className="lyrics-fade min-h-0 flex-1 overflow-y-auto">
        <div ref={list} role="group" aria-label="Lyrics to play" className="play-lyrics mx-auto max-w-5xl px-5 sm:px-10" style={{ fontSize: `${size === "sm" ? 0.8 : size === "lg" ? 1.25 : 1}em` }}>
          {lines.map((line) => (
            <p key={line.timeMs}>
              {line.pieces.map((piece) => (
                <span key={piece.id}>
                  <button type="button" data-heard={playing?.what === piece.id || undefined} onClick={() => add(piece)}>{piece.text}</button>
                  {piece.space && " "}
                </span>
              ))}
            </p>
          ))}
        </div>
      </div>

      <section aria-label="Your sentence" className="play-tray mx-auto mb-4 w-[calc(100%-2.5rem)] max-w-[59rem]">
        {row.length > 0 ? (
          <Row row={row} lit={rowPlays ? playing.piece : null} onChange={change} onPlay={(piece) => void play([piece], `row-${piece.key}`)} />
        ) : (
          <p role="status" className="px-1 py-2 text-sm text-foreground/80">
            {problem || (exact ? "Click words to hear them. They line up here, so you can make the singer say something new." : "Click lines to hear them. They line up here, so you can put the song in a new order.")}
          </p>
        )}
        <div className="flex flex-wrap items-center gap-1.5">
          <Button size="sm" className="rounded-full" disabled={row.length === 0} onClick={() => (rowPlays ? board()?.stop() : playRow())}>
            {rowPlays ? <><Square /> Stop</> : <><Play /> Play</>}
          </Button>
          <Button size="sm" variant={onBeat ? "secondary" : "ghost"} aria-pressed={onBeat} className="rounded-full" title="Each word starts on the song's beat" onClick={() => {
            setOnBeat(!onBeat);
            if (rowPlays) playRow({ onBeat: !onBeat, repeat });
          }}><Timer /> On the beat</Button>
          <Button size="sm" variant={repeat ? "secondary" : "ghost"} aria-pressed={repeat} className="rounded-full" onClick={() => {
            setRepeat(!repeat);
            if (rowPlays) playRow({ onBeat, repeat: !repeat });
          }}><Repeat /> Repeat</Button>
          <Button size="sm" variant="ghost" className="ml-auto rounded-full" disabled={row.length === 0} onClick={() => change([])}><Trash2 /> Clear</Button>
          <Button size="sm" variant="ghost" className="rounded-full" onClick={onEnd}><X /> Done</Button>
        </div>
      </section>
    </div>
  );
}

interface RowProps {
  row: Picked[];
  lit: number | null;
  onChange: (row: Picked[]) => void;
  onPlay: (piece: Picked) => void;
}

/** What was picked. Drag to change the order, or use the arrow keys. */
function Row({ row, lit, onChange, onPlay }: RowProps) {
  const box = useRef<HTMLUListElement | null>(null);
  const drag = useRef<{ moved: boolean } | null>(null);
  const [dragged, setDragged] = useState<number | null>(null);

  // The newest one is always in view
  useEffect(() => {
    box.current?.scrollTo({ top: box.current.scrollHeight });
  }, [row.length]);

  const latest = useRef({ row, onChange });
  latest.current = { row, onChange };
  const letGo = useRef<(() => void) | null>(null);
  useEffect(() => () => letGo.current?.(), []);

  // On the window, because the browser lets go of something that changes its place on the page
  const hold = (key: number, { clientX: x, clientY: y, pointerId }: PointerEvent) => {
    letGo.current?.();
    const mine = { moved: false };
    drag.current = mine;
    const move = (e: globalThis.PointerEvent) => {
      if (e.pointerId !== pointerId || (!mine.moved && Math.hypot(e.clientX - x, e.clientY - y) < 6)) return;
      mine.moved = true;
      setDragged(key);
      const over = document.elementFromPoint(e.clientX, e.clientY)?.closest<HTMLElement>("[data-key]");
      if (!over || !box.current?.contains(over)) return;
      const { row, onChange } = latest.current;
      const from = row.findIndex((p) => p.key === key);
      const to = row.findIndex((p) => p.key === Number(over.dataset.key));
      if (from < 0 || from === to) return;
      // Past the middle, or two of different widths would keep changing places
      const { left, width, top } = over.getBoundingClientRect();
      const mineTop = box.current.children[from].getBoundingClientRect().top;
      const past = e.clientX > left + width / 2;
      if (Math.abs(top - mineTop) > 4 || (to > from ? past : !past)) onChange(moveInRow(row, from, to));
    };
    const end = (e?: globalThis.PointerEvent) => {
      if (e && e.pointerId !== pointerId) return;
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", end);
      window.removeEventListener("pointercancel", end);
      letGo.current = null;
      setDragged(null);
    };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", end);
    window.addEventListener("pointercancel", end);
    letGo.current = end;
  };
  const onKeyDown = (e: KeyboardEvent, i: number) => {
    const step = { ArrowLeft: -1, ArrowRight: 1 }[e.key];
    if (step) onChange(moveInRow(row, i, i + step));
    else if (e.key === "Delete" || e.key === "Backspace") {
      onChange(row.filter((_, k) => k !== i));
      (box.current?.children[i + 1] ?? box.current?.children[i - 1])?.querySelector("button")?.focus();
    } else return;
    e.preventDefault();
    e.stopPropagation();
  };
  return (
    <ul ref={box} aria-label="Picked words. Move one with the arrow keys, or take it out with Delete" className="play-row">
      {row.map((piece, i) => (
        <li key={piece.key} data-key={piece.key} data-heard={lit === i || undefined} data-dragged={dragged === piece.key || undefined}>
          <button
            type="button"
            title="Drag to move it"
            onPointerDown={(e) => e.button === 0 && hold(piece.key, e)}
            onClick={(e) => {
              // A drag ends with a click too. Keys have no pointer
              if (e.detail === 0 || !drag.current?.moved) onPlay(piece);
            }}
            onKeyDown={(e) => onKeyDown(e, i)}
          >
            {piece.text}
          </button>
          <button type="button" tabIndex={-1} aria-label={`Take out ${piece.text}`} onClick={() => onChange(row.filter((p) => p.key !== piece.key))}><X aria-hidden /></button>
        </li>
      ))}
    </ul>
  );
}
