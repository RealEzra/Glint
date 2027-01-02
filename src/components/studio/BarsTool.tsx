import { type KeyboardEvent, type PointerEvent, useEffect, useRef, useState } from "react";
import { ArrowRight, LoaderCircle, Lock, LockOpen, Play, Repeat, Rewind, RotateCcw, Scissors, Shuffle } from "lucide-react";
import { useFrames } from "@/components/studio/Screen";
import type { BarTable } from "@/lib/local/barDealer";
import { again, asItWas, BEATS_PER_BAR, deal, type Deal, isAsItWas, swap } from "@/lib/local/bars";
import { usePlayerStore } from "@/store/playerStore";

const PROBLEMS = {
  "too-long": "This song is too long to shuffle. Songs of up to 12 minutes work.",
  "no-beat": "This song keeps its bars to itself: Glint can't hear a clear beat in it. Try one with drums.",
  broken: "Glint couldn't cut this song. Try another one.",
};
/** Less than this is a click and not a drag, in pixels. */
const DRAG_PX = 6;

const bars = () => usePlayerStore.getState().bars();

/** Cuts the song into bars and deals them anew, like cards. */
export function BarsTool() {
  const song = usePlayerStore((s) => s.track?.id);
  const [table, setTable] = useState<BarTable | null>(null);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<keyof typeof PROBLEMS | null>(null);
  const [picked, setPicked] = useState<number | null>(null);
  const [says, setSays] = useState("");
  const grid = useRef<HTMLDivElement>(null);

  useEffect(() => () => {
    bars()?.forget();
    setTable(null);
    setPicked(null);
    setProblem(null);
    setBusy(false);
  }, [song]);

  const open = async (from?: number): Promise<BarTable | null> => {
    setBusy(true);
    setProblem(null);
    const made = await bars()?.open(from);
    if (song !== usePlayerStore.getState().track?.id) return null;
    setBusy(false);
    if (!made || typeof made === "string") {
      setProblem(made || "broken");
      return null;
    }
    setTable(made);
    return made;
  };
  const lay = (from: BarTable, order: number[], locked = from.locked) => {
    setTable({ ...from, order, locked });
    bars()?.lay({ order, locked });
  };
  const dealOut = async (how: Deal) => {
    const now = table ?? (await open());
    if (!now) return;
    lay(now, deal(how, now));
    setSays(how === "backwards" ? "The last bar comes first" : "The bars are dealt anew");
  };
  const swapTwo = (a: number, b: number) => {
    if (!table || a === b || b < 0 || b >= table.order.length) return;
    // A lock holds a place, and someone who moves a bar by hand means the bar
    const locked = table.locked.map((place) => (place === a ? b : place === b ? a : place));
    lay(table, swap(table.order, a, b), locked);
    setPicked(b);
  };

  const dealt = table !== null && !isAsItWas(table.order);
  const isLocked = picked !== null && Boolean(table?.locked.includes(picked));
  return (
    <div className="flex h-full flex-col gap-3">
      <div className="studio-screen grid flex-1 p-1.5">
        {table ? (
          <Tiles ref={grid} table={table} idle={!dealt} picked={picked} onPick={setPicked} onSwap={swapTwo} />
        ) : (
          <div className="grid min-h-28 place-items-center">
            <button type="button" className="studio-key" disabled={busy} onClick={() => void open()}>
              {busy ? <LoaderCircle aria-hidden className="animate-spin" /> : <Scissors aria-hidden />} {busy ? "Cutting…" : "Cut the song into bars"}
            </button>
          </div>
        )}
      </div>
      <p role="status" className="sr-only">{busy ? "Cutting the song" : says}</p>
      {problem && <p role="alert" className="text-xs text-destructive">{PROBLEMS[problem]}</p>}
      <div className="flex flex-wrap gap-2">
        <button type="button" className="studio-key" disabled={busy} title="Shuffles inside each group of four bars" onClick={() => void dealOut("little")}><Shuffle aria-hidden /> A little</button>
        <button type="button" className="studio-key" disabled={busy} title="Shuffles the whole song" onClick={() => void dealOut("lot")}><Shuffle aria-hidden /> A lot</button>
        <button type="button" className="studio-key" disabled={busy} title="The last bar comes first. Each one still plays forwards." onClick={() => void dealOut("backwards")}><Rewind aria-hidden /> Last bar first</button>
        {table && (
          <>
            <button type="button" className="studio-key" disabled={busy} title="Glint can't hear where a bar begins. Press until it fits." onClick={() => void open((table.from + 1) % BEATS_PER_BAR)}><ArrowRight aria-hidden /> Move a beat</button>
            <button
              type="button"
              className="studio-key"
              disabled={busy || (!dealt && table.locked.length === 0)}
              onClick={() => {
                lay(table, asItWas(table.order.length), []);
                setPicked(null);
                setSays("The song is as it was");
              }}
            >
              <RotateCcw aria-hidden /> As it was
            </button>
          </>
        )}
      </div>
      {table && (
        <div className="flex min-h-8 flex-wrap items-center gap-2">
          {picked === null ? (
            <p className="text-xs text-muted-foreground">Pick a bar to lock or repeat it, or drag it onto another one to swap them.</p>
          ) : (
            <>
              <span className="studio-engraved">Bar {table.order[picked] + 1}</span>
              <button type="button" className="studio-key" title="Goes to this place in the song" onClick={() => usePlayerStore.getState().seek(bars()?.startMs(picked) ?? 0)}><Play aria-hidden /> From here</button>
              <button type="button" className="studio-key" aria-pressed={isLocked} title="Stays where it is when you deal" onClick={() => lay(table, table.order, isLocked ? table.locked.filter((p) => p !== picked) : [...table.locked, picked])}>
                {isLocked ? <Lock aria-hidden /> : <LockOpen aria-hidden />} {isLocked ? "Locked" : "Lock"}
              </button>
              <button
                type="button"
                className="studio-key"
                title="Plays it again in place of the next bar"
                disabled={picked >= table.order.length - 1}
                onClick={() => {
                  lay(table, again(table.order, picked));
                  setPicked(picked + 1);
                }}
              >
                <Repeat aria-hidden /> Once more
              </button>
            </>
          )}
        </div>
      )}
    </div>
  );
}

interface TilesProps {
  ref: React.RefObject<HTMLDivElement | null>;
  table: BarTable;
  /** The song plays as it is. */
  idle: boolean;
  picked: number | null;
  onPick: (place: number | null) => void;
  onSwap: (a: number, b: number) => void;
}

function Tiles({ ref, table: { order, locked, loud }, idle, picked, onPick, onSwap }: TilesProps) {
  const drag = useRef<{ place: number; x: number; y: number; moved: boolean; over: HTMLElement | null } | null>(null);
  /** A drag ends in a click, which shouldn't pick anything. */
  const dragged = useRef(false);

  // The light runs along without drawing everything again
  const shown = useRef<Element | null>(null);
  useFrames(ref, () => {
    const now = ref.current!.children[bars()?.place ?? -1] ?? null;
    if (now === shown.current) return;
    shown.current?.removeAttribute("data-now");
    now?.setAttribute("data-now", "");
    shown.current = now;
  });

  const onPointerMove = (e: PointerEvent) => {
    const { current: d } = drag;
    if (!d || (!d.moved && Math.hypot(e.clientX - d.x, e.clientY - d.y) < DRAG_PX)) return;
    if (!d.moved) (e.target as HTMLElement).setAttribute("data-held", "");
    d.moved = true;
    const over = document.elementFromPoint(e.clientX, e.clientY)?.closest<HTMLElement>("[data-place]") ?? null;
    if (over === d.over) return;
    d.over?.removeAttribute("data-over");
    d.over = over && ref.current?.contains(over) ? over : null;
    d.over?.setAttribute("data-over", "");
  };
  const letGo = (e: PointerEvent, swaps: boolean) => {
    const { current: d } = drag;
    drag.current = null;
    if (!d?.moved) return;
    (e.target as HTMLElement).removeAttribute("data-held");
    d.over?.removeAttribute("data-over");
    dragged.current = true;
    window.setTimeout(() => (dragged.current = false));
    if (swaps && d.over) onSwap(d.place, Number(d.over.dataset.place));
  };
  const onKeyDown = (e: KeyboardEvent<HTMLButtonElement>, place: number) => {
    const columns = getComputedStyle(ref.current!).gridTemplateColumns.split(" ").length;
    const by = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -columns, ArrowDown: columns }[e.key];
    const to = place + (by ?? 0);
    if (!by) return;
    e.preventDefault();
    e.stopPropagation();
    if (to < 0 || to >= order.length) return;
    if (e.shiftKey) onSwap(place, to);
    ref.current?.querySelector<HTMLElement>(`[data-place="${to}"]`)?.focus();
  };

  return (
    <div ref={ref} role="group" aria-label="The song's bars. Arrow keys go through them, and with Shift they swap." className="studio-bars" data-idle={idle || undefined} onPointerMove={onPointerMove}>
      {order.map((bar, place) => (
        <button
          key={place}
          type="button"
          data-place={place}
          aria-pressed={picked === place}
          aria-label={`Place ${place + 1}: bar ${bar + 1}${locked.includes(place) ? ", locked" : ""}`}
          tabIndex={place === (picked ?? 0) ? 0 : -1}
          style={{ "--part": bar / Math.max(1, order.length - 1), "--loud": `${Math.round(15 + loud[bar] * 85)}%` } as React.CSSProperties}
          onPointerDown={(e) => {
            // On the others, a finger scrolls
            if (e.button !== 0 || (e.pointerType !== "mouse" && picked !== place)) return;
            e.currentTarget.setPointerCapture(e.pointerId);
            drag.current = { place, x: e.clientX, y: e.clientY, moved: false, over: null };
          }}
          onPointerUp={(e) => letGo(e, true)}
          onPointerCancel={(e) => letGo(e, false)}
          onClick={() => !dragged.current && onPick(picked === place ? null : place)}
          onKeyDown={(e) => onKeyDown(e, place)}
        >
          {locked.includes(place) && <Lock aria-hidden />}
        </button>
      ))}
    </div>
  );
}
