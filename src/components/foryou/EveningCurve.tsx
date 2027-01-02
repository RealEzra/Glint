import { type KeyboardEvent, type PointerEvent, useEffect, useMemo, useRef, useState } from "react";
import { Loader2, Moon } from "lucide-react";
import { type Curve, curveAt, drawOver, hoursOf, type Touch } from "@/lib/foryou/evening";
import { cn } from "@/lib/utils";
import { type EveningRun, useDjStore } from "@/store/djStore";

const STEPS = 72;
const KEY_STEP = 0.08;
const LOOK_MS = 5000;

const clock = (ms: number) => new Date(ms).toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" });
const hour = (ms: number) => new Date(ms).toLocaleTimeString(undefined, { hour: "numeric" });
const words = (height: number) => (height < 0.2 ? "very calm" : height < 0.4 ? "calm" : height < 0.6 ? "in the middle" : height < 0.8 ? "lively" : "very lively");

/** The line as a path, from a part of the evening to another. The box is 100 by 100. */
function pathOf(curve: Curve, from = 0, to = 1): string {
  const count = Math.max(2, Math.ceil(STEPS * (to - from)));
  return Array.from({ length: count + 1 }, (_, i) => {
    const part = from + ((to - from) * i) / count;
    return `${i === 0 ? "M" : "L"}${(part * 100).toFixed(2)} ${((1 - curveAt(curve, part)) * 100).toFixed(2)}`;
  }).join("");
}

interface EveningCurveProps {
  curve: Curve;
  from: number;
  minutes: number;
  dots: EveningRun["dots"];
  /** How much of it is over, while it plays. That part can't be drawn anymore. */
  now?: number;
  /** While drawing, and once more with `done` when the pointer lets go. */
  onDraw: (curve: Curve, done: boolean) => void;
  small?: boolean;
}

/** An evening as a line from calm to lively. Moving over it with the button down, or a finger, draws it anew. */
export function EveningCurve({ curve, from, minutes, dots, now, onDraw, small = false }: EveningCurveProps) {
  const last = useRef<Touch | null>(null);
  const latest = useRef(curve);
  latest.current = curve;
  const locked = now ?? 0;
  const line = useMemo(() => pathOf(curve), [curve]);

  const pointOf = (e: PointerEvent<HTMLElement>): Touch => {
    const box = e.currentTarget.getBoundingClientRect();
    return { x: Math.min(1, Math.max(0, (e.clientX - box.left) / box.width)), y: Math.min(1, Math.max(0, 1 - (e.clientY - box.top) / box.height)) };
  };
  const draw = (to: Touch) => {
    latest.current = drawOver(latest.current, last.current ?? to, to, locked);
    last.current = to;
    onDraw(latest.current, false);
  };
  const end = () => {
    if (!last.current) return;
    last.current = null;
    onDraw(latest.current, true);
  };
  const onKey = (e: KeyboardEvent, i: number) => {
    const by = e.key === "ArrowUp" ? KEY_STEP : e.key === "ArrowDown" ? -KEY_STEP : 0;
    if (!by) return;
    e.preventDefault();
    e.stopPropagation();
    onDraw(curve.map((h, at) => (at === i ? Math.min(1, Math.max(0, h + by)) : h)), true);
  };
  const shownDots = now === undefined ? dots : dots.filter((d) => d.part > now);
  return (
    <div className={cn("evening", small && "evening-small")}>
      <div
        className="evening-field"
        onPointerDown={(e) => {
          if (e.button !== 0) return;
          e.currentTarget.setPointerCapture(e.pointerId);
          draw(pointOf(e));
        }}
        onPointerMove={(e) => last.current && draw(pointOf(e))}
        onPointerUp={end}
        onPointerCancel={end}
      >
        <svg aria-hidden viewBox="0 0 100 100" preserveAspectRatio="none">
          <path className="evening-fill" d={`${line}L100 100L0 100Z`} />
          <path className="evening-line" data-over={now !== undefined || undefined} d={line} />
          {now !== undefined && now < 1 && <path className="evening-line" d={pathOf(curve, now, 1)} />}
        </svg>
        {hoursOf(from, minutes).map(({ at, part }) => <span key={at} aria-hidden className="evening-hour" style={{ left: `${part * 100}%` }} />)}
        {shownDots.map((d, i) => <span key={i} aria-hidden title={d.title} className="evening-song" style={{ left: `${d.part * 100}%`, top: `${(1 - d.energy) * 100}%` }} />)}
        {curve.map((height, i) => {
          const part = i / (curve.length - 1);
          if (part < locked) return null;
          return (
            <span
              key={i} role="slider" tabIndex={0} aria-orientation="vertical" aria-label={`Mood at ${clock(from + part * minutes * 60_000)}`}
              aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(height * 100)} aria-valuetext={words(height)}
              className="evening-point" style={{ left: `${part * 100}%`, top: `${(1 - height) * 100}%` }} onKeyDown={(e) => onKey(e, i)}
            />
          );
        })}
        {now !== undefined && now <= 1 && <span aria-hidden className="evening-now" style={{ left: `${now * 100}%`, top: `${(1 - curveAt(curve, now)) * 100}%` }} />}
        <span aria-hidden className="evening-name top-1.5">Lively</span>
        <span aria-hidden className="evening-name bottom-1.5">Calm</span>
      </div>
      <div aria-hidden className="evening-times">
        <span>{clock(from)}</span>
        {hoursOf(from, minutes).filter(({ part }) => part > (small ? 0.24 : 0.14) && part < (small ? 0.7 : 0.84)).map(({ at, part }) => <span key={at} className="evening-tick" style={{ left: `${part * 100}%` }}>{hour(at)}</span>)}
        <span className="flex items-center gap-1"><Moon className="h-3 w-3" /> {clock(from + minutes * 60_000)}</span>
      </div>
    </div>
  );
}

/** The evening that's playing, in Up next: where it is now, and a line that can be drawn on. */
export function EveningNow({ className }: { className?: string }) {
  const evening = useDjStore((s) => s.evening);
  const { steering, steered, redraw } = useDjStore();
  const [drawn, setDrawn] = useState<Curve | null>(null);
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), LOOK_MS);
    return () => window.clearInterval(timer);
  }, []);
  if (!evening) return null;
  const { from, minutes, dots } = evening;
  const part = Math.max(0, (now - from) / 60_000 / minutes);
  return (
    <div className={cn("space-y-1", className)}>
      <EveningCurve
        small curve={drawn ?? evening.curve} from={from} minutes={minutes} dots={dots} now={part}
        onDraw={(curve, done) => {
          setDrawn(done ? null : curve);
          if (done) void redraw(curve);
        }}
      />
      <p role="status" className="flex min-h-4 items-center gap-1.5 truncate text-xs text-muted-foreground">
        {steering ? <><Loader2 aria-hidden className="h-3 w-3 animate-spin" /> Looking for songs</> : steered ? `Changed, from “${steered.next}” on` : "Your evening. Draw on it to change what comes."}
      </p>
    </div>
  );
}
