import { type KeyboardEvent, type RefObject, useCallback, useEffect, useRef, useSyncExternalStore } from "react";
import { Flag, FlagOff, RotateCcw, ZoomIn, ZoomOut } from "lucide-react";
import { create } from "zustand";
import { useStripHand, type Window, zoomBy } from "@/components/effects/stripHand";
import { Segmented } from "@/components/settings/controls";
import { Button } from "@/components/ui/button";
import { USUAL_AHEAD, useEffectPrefs } from "@/lib/effects/prefs";
import type { BuildHand } from "@/lib/local/buildHand";
import { beatFrom, beginsBar, type Road, type Snap } from "@/lib/local/road";
import { formatDuration } from "@/lib/utils";
import { usePlayerStore } from "@/store/playerStore";

/** This much of what was is shown too, for as much of what comes. */
const BEHIND = 1 / 8;
/** Without a clear beat, as if there were two each second. */
const USUAL_BEAT = 0.5;
const COLUMN = 3;
/** Lines closer than this, in pixels, would only be a gray band. */
const TICKS_APART = 4;

const SNAPS = [{ id: "bar", label: "Bar" }, { id: "beat", label: "Beat" }] as const satisfies { id: Snap; label: string }[];

/** Strips on screen, so there aren't two of them at once. */
const useStrips = create<{ shown: number }>(() => ({ shown: 0 }));

const buildsNow = () => usePlayerStore.getState().builds();
/** Follows what the build-up is about to do, without a render for every beat. */
export function useBuilds<T extends string | number | boolean | null>(read: (builds: BuildHand | null) => T): T {
  const song = usePlayerStore((s) => (s.localActive ? s.track?.id : null));
  // Another song can come from another player
  const subscribe = useCallback((listener: () => void) => buildsNow()?.subscribe(listener) ?? (() => {}), [song]);
  return useSyncExternalStore(subscribe, () => read(buildsNow()));
}

const count = (beats: number) => `${beats} ${beats === 1 ? "beat" : "beats"}`;

/** What the strip says in words. */
function says(builds: BuildHand | null): string {
  if (!builds || builds.sight === "none") return "";
  if (builds.sight === "reading") return "Looking ahead…";
  if (builds.sight === "no-beat" && !builds.scrubbing) return "No clear beat in this song";
  if (builds.scrubbing) return formatDuration(builds.place * 1000);
  const road = builds.road!;
  const now = beatFrom(road, builds.place);
  const { landing } = builds;
  if (landing) return `${landing.sure ? "Lands" : "Let go to land"} in ${count(Math.max(0, beatFrom(road, landing.at - 0.01) - now))}`;
  const drop = road.drops.find((beat) => beat > now);
  return drop === undefined ? "" : drop - now > USUAL_AHEAD * 2 ? `Next drop at ${formatDuration(road.beats[drop] * 1000)}` : `Drop in ${count(drop - now)}`;
}

function paint(ctx: CanvasRenderingContext2D, width: number, height: number, builds: BuildHand, road: Road, grips: boolean, ahead: number) {
  ctx.clearRect(0, 0, width, height);
  const { place, landing } = builds;
  const { from, span } = windowOf(road, place, ahead);
  const x = (at: number) => ((at - from) / span) * width;
  const style = getComputedStyle(ctx.canvas);
  const [ink, accent] = [style.color, style.getPropertyValue("--primary")];
  const ground = height - 5;
  const draw = (color: string, alpha: number) => {
    ctx.fillStyle = color;
    ctx.globalAlpha = alpha;
  };

  if (landing) {
    // The tension that's about to rise
    const [a, b] = [x(Math.max(from, landing.from)), x(landing.at)];
    draw(accent, landing.sure ? 0.32 : 0.18);
    ctx.beginPath();
    ctx.moveTo(a, ground);
    ctx.lineTo(b, 0);
    ctx.lineTo(b, ground);
    ctx.fill();
  }

  // Columns keep their place in the song, or they'd flicker while it moves
  const each = (span * COLUMN) / width;
  for (let i = Math.floor(from / each); i * each < from + span; i++) {
    const [first, last] = [Math.max(0, Math.floor((i * each) / road.step)), Math.ceil(((i + 1) * each) / road.step)];
    let [tall, deep] = [0, 0];
    for (let h = first; h < last && h < road.shape.length; h++) {
      tall = Math.max(tall, road.shape[h]);
      deep = Math.max(deep, road.low[h]);
    }
    const over = (i + 0.5) * each < place;
    const left = x(i * each);
    draw(ink, over ? 0.16 : 0.34);
    ctx.fillRect(left, ground - tall * (ground - 9), COLUMN - 1, tall * (ground - 9));
    draw(ink, over ? 0.2 : 0.62);
    ctx.fillRect(left, ground - deep * (ground - 9) * 0.55, COLUMN - 1, deep * (ground - 9) * 0.55);
  }

  const beatWide = (width * beatOf(road)) / span;
  for (let beat = beatFrom(road, from); beat < road.beats.length && road.beats[beat] <= from + span; beat++) {
    const bar = beginsBar(road, beat);
    if (!bar && beatWide < TICKS_APART) continue;
    draw(ink, bar ? 0.7 : 0.3);
    ctx.fillRect(x(road.beats[beat]) - 0.5, height - (bar ? 5 : 3), 1, bar ? 5 : 3);
  }
  for (const beat of road.drops) {
    const at = x(road.beats[beat]);
    if (at < -8 || at > width + 8) continue;
    draw(accent, road.beats[beat] < place ? 0.35 : 1);
    ctx.fillRect(at - 1, 0, 2, ground);
    ctx.beginPath();
    ctx.moveTo(at - 6, 0);
    ctx.lineTo(at + 6, 0);
    ctx.lineTo(at, 8);
    ctx.fill();
  }
  if (landing) {
    draw(accent, 1);
    ctx.fillRect(x(landing.at) - 1.5, 0, 3, height);
    if (grips && builds.aimed) {
      const grip = (left: number, top: number, wide: number, tall: number) => {
        ctx.beginPath();
        ctx.roundRect(left - wide / 2, top - tall / 2, wide, tall, wide / 2);
        ctx.fill();
      };
      grip(x(landing.at), height / 2, 9, 22);
      if (landing.from > place) grip(x(landing.from), ground - 5, 10, 10);
    }
  }
  draw(ink, 1);
  ctx.fillRect(x(place) - 1, 0, 2, height);
  ctx.globalAlpha = 1;
}

/** Which part of the song is shown. */
function windowOf(road: Road, place: number, ahead: number): Window {
  const seconds = ahead * beatOf(road);
  return { from: place - BEHIND * seconds, span: (1 + BEHIND) * seconds };
}
const beatOf = ({ beats }: Road) => (beats.length < 2 ? USUAL_BEAT : (beats[beats.length - 1] - beats[0]) / (beats.length - 1));
/** As far as someone zoomed. */
const zoomedWindow = (road: Road, place: number) => windowOf(road, place, useEffectPrefs.getState().ahead);

function Strip({ moves, grips = false, words }: { moves: boolean; grips?: boolean; words: RefObject<HTMLOutputElement | null> }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    if (!moves) return;
    const el = canvas.current!;
    const look = () => {
      const ctx = el.getContext("2d");
      const builds = buildsNow();
      const text = says(builds);
      if (words.current && words.current.textContent !== text) words.current.textContent = text;
      if (!ctx || !el.clientWidth) return;
      ctx.setTransform(el.width / el.clientWidth, 0, 0, el.height / el.clientHeight, 0, 0);
      if (builds?.road) paint(ctx, el.clientWidth, el.clientHeight, builds, builds.road, grips, grips ? useEffectPrefs.getState().ahead : USUAL_AHEAD);
      else ctx.clearRect(0, 0, el.clientWidth, el.clientHeight);
    };
    const fit = () => {
      const sharp = Math.min(2, window.devicePixelRatio || 1);
      el.width = Math.max(1, Math.round(el.clientWidth * sharp));
      el.height = Math.max(1, Math.round(el.clientHeight * sharp));
      look();
    };
    fit();
    const observer = new ResizeObserver(fit);
    observer.observe(el);
    let request = 0;
    const tick = () => {
      look();
      request = requestAnimationFrame(tick);
    };
    tick();
    return () => {
      observer.disconnect();
      cancelAnimationFrame(request);
    };
  }, [moves, grips, words]);
  return (
    <span className="fx-ahead">
      <canvas ref={canvas} aria-hidden />
    </span>
  );
}

/** The song ahead, with its bars and drops. A click says where the build-up should land, and dragging moves the song or what's under the hand. */
export function LookAhead({ visible }: { visible: boolean }) {
  const words = useRef<HTMLOutputElement>(null);
  const sight = useBuilds((b) => b?.sight ?? "none");
  const aimedAt = useBuilds((b) => (b?.aimed ? b.landing?.at ?? null : null));
  useEffect(() => {
    if (!visible) return;
    useStrips.setState(({ shown }) => ({ shown: shown + 1 }));
    return () => useStrips.setState(({ shown }) => ({ shown: shown - 1 }));
  }, [visible]);
  const leadsTo = useBuilds((b) => b?.leadsTo ?? null);
  const ownsDrops = useBuilds((b) => b?.ownsDrops ?? false);
  const strip = useRef<HTMLDivElement>(null);
  const hand = useStripHand(strip, buildsNow, zoomedWindow);
  const onKey = (e: KeyboardEvent) => {
    const builds = buildsNow();
    const zoom = { "+": 0.5, "=": 0.5, "-": 2 }[e.key];
    if (zoom && !e.ctrlKey && !e.metaKey) {
      e.preventDefault();
      e.stopPropagation();
      return zoomBy(zoom);
    }
    const by = { ArrowRight: 1, ArrowUp: 1, ArrowLeft: -1, ArrowDown: -1 }[e.key];
    if (!builds || (!by && e.key !== "Delete" && e.key !== "Backspace")) return;
    e.preventDefault();
    e.stopPropagation();
    if (!by) return builds.cancel();
    if (e.shiftKey) builds.lengthen(-by as 1 | -1);
    else builds.aimFurther(by as 1 | -1);
  };
  return (
    <section aria-labelledby="fx-ahead-title">
      <div className="mb-2 flex items-center gap-1">
        <h3 id="fx-ahead-title" className="fx-heading mr-auto whitespace-nowrap">What's coming</h3>
        {/* In this line, so the buttons below stay where they are when one of these comes */}
        {ownsDrops && <Button variant="ghost" size="icon-sm" className="-my-2" aria-label="Put the drops back" title="Put the drops back" onClick={() => buildsNow()?.resetDrops()}><RotateCcw /></Button>}
        {leadsTo && (
          <Button variant="ghost" size="sm" className="-my-2 px-2 text-xs" title={leadsTo === "drop" ? "Not a drop" : "Mark as drop"} onClick={() => buildsNow()?.toggleDrop()}>
            {leadsTo === "drop" ? <><FlagOff /> <span className="max-sm:sr-only">Not a drop</span></> : <><Flag /> <span className="max-sm:sr-only">Mark as drop</span></>}
          </Button>
        )}
        <output ref={words} aria-live="off" className="fx-readout tabular-nums" />
      </div>
      <div
        ref={strip}
        role="slider"
        tabIndex={sight === "ready" ? 0 : -1}
        aria-label="Where the build-up lands. With Shift, the arrow keys change where it starts"
        aria-disabled={sight !== "ready"}
        aria-valuemin={0}
        aria-valuemax={Math.round(Math.max(1, aimedAt ?? 0))}
        aria-valuenow={Math.round(aimedAt ?? 0)}
        aria-valuetext={aimedAt === null ? "Nothing planned" : `At ${formatDuration(aimedAt * 1000)}`}
        className="fx-ahead-slider"
        {...hand}
        onKeyDown={onKey}
      >
        <Strip moves={visible} grips words={words} />
      </div>
      <StripOptions />
      <p className="mt-1.5 text-xs text-muted-foreground">
        {aimedAt !== null
          ? "Drag the line to land somewhere else, or the dot to start sooner or later. Tap Build-up again to call it off."
          : sight === "ready" ? "Tap Build-up to land on the next drop, or click where it should land. Drag to move through the song, or drag a flag to move a drop." : "Tap Build-up, and it lands by itself."}
      </p>
    </section>
  );
}

/** What dragging and clicking hold on to, and how much of the song is shown. */
function StripOptions() {
  const snap = useEffectPrefs((s) => s.snap);
  const ahead = useEffectPrefs((s) => s.ahead);
  const set = useEffectPrefs((s) => s.set);
  const bars = Math.round(ahead / 4);
  return (
    <div className="mt-2 flex items-center gap-2">
      <span aria-hidden className="text-xs text-muted-foreground">Snap to</span>
      <div title="Hold Alt while you drag to move by single beats"><Segmented label="Snap to" options={SNAPS} value={snap} onChange={(next) => set({ snap: next })} /></div>
      <div role="group" aria-label="Zoom" className="ml-auto flex items-center">
        <Button variant="ghost" size="icon-sm" aria-label="Show more of the song" title="Show more of the song (-)" disabled={ahead >= 128} onClick={() => zoomBy(2)}><ZoomOut /></Button>
        <button type="button" className="w-14 cursor-pointer rounded-md py-1 text-center text-xs tabular-nums text-muted-foreground hover:text-foreground" title="Back to 8 bars" aria-label={`${bars} bars shown. Back to 8`} onClick={() => set({ ahead: USUAL_AHEAD })}>{bars} bars</button>
        <Button variant="ghost" size="icon-sm" aria-label="Show less, but larger" title="Show less, but larger (+)" disabled={ahead <= 8} onClick={() => zoomBy(0.5)}><ZoomIn /></Button>
      </div>
    </div>
  );
}

/** While something builds up and the effects aren't open, the song ahead is shown above the player. */
export function LookAheadAnywhere() {
  const active = useBuilds((b) => Boolean(b?.landing));
  const shown = useStrips((s) => s.shown > 0);
  const words = useRef<HTMLOutputElement>(null);
  if (!active || shown) return null;
  return (
    <div aria-hidden className="fx-ahead-float">
      <p className="mb-1.5 flex justify-between gap-3 px-1 text-xs font-semibold">Build-up <output ref={words} aria-live="off" className="tabular-nums text-muted-foreground" /></p>
      <Strip moves words={words} />
    </div>
  );
}
