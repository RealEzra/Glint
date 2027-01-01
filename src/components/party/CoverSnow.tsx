import { type CSSProperties, useEffect, useMemo, useRef, useState } from "react";
import { useToday } from "@/hooks/useToday";
import { useReducedMotion } from "@/lib/motion";
import { calendarNow } from "@/lib/clock";
import { type SnowShape, snowDepth, snowGrown, snowShape } from "@/lib/party/coverSnow";
import { weatherFor } from "@/lib/party/surprises";
import { cn } from "@/lib/utils";
import { useAppStore } from "@/store/appStore";
import { usePlayerStore } from "@/store/playerStore";

/** So slow that nobody sees the steps. An animation would keep the screen busy for the whole song. */
const STEP_MS = 4000;
/** Less than this wouldn't be seen sliding. */
const WORTH_SLIDING = 0.12;
const SLIDE_MS = 1500;
const PIECES = 4;

/** While it snows in the Ambient player, snow settles on top of the cover, and slides off when the next song starts. */
export function CoverSnow({ shrunk }: { shrunk: boolean }) {
  const on = useAppStore((s) => s.surprises && s.animationPreset !== "minimal");
  const reduced = useReducedMotion();
  return on && !reduced ? <Snow shrunk={shrunk} /> : null;
}

function Snow({ shrunk }: { shrunk: boolean }) {
  useToday();
  const song = usePlayerStore((s) => s.track?.id);
  const title = usePlayerStore((s) => s.track?.title);
  const snows = Boolean(song) && weatherFor(calendarNow(), title) === "snow";
  const box = useRef<HTMLDivElement | null>(null);
  const [cover, setCover] = useState<{ width: number; radius: number } | null>(null);
  useEffect(() => {
    const el = box.current;
    const picture = el?.parentElement?.querySelector("[data-cover-flight]");
    if (!el || !picture) return;
    const measure = () => setCover({ width: el.offsetWidth, radius: parseFloat(getComputedStyle(picture).borderTopLeftRadius) || 0 });
    const size = new ResizeObserver(measure);
    size.observe(el);
    return () => size.disconnect();
  }, []);

  const [sliding, setSliding] = useState<{ song: string; shape: SnowShape; grown: number } | null>(null);
  useEffect(() => {
    if (!sliding) return;
    const timer = window.setTimeout(() => setSliding(null), SLIDE_MS);
    return () => window.clearTimeout(timer);
  }, [sliding]);

  const place = cn("party-cover-snow", shrunk && "scale-[0.94]");
  return (
    <>
      <div ref={box} aria-hidden className={place} />
      {snows && cover && cover.width > 0 && (
        <Settling key={`${song} ${cover.width}`} {...cover} className={place} onEnd={(shape, grown) => {
          // Not when only the window changed its size
          if (usePlayerStore.getState().track?.id !== song && grown > WORTH_SLIDING) setSliding({ song: song!, shape, grown });
        }} />
      )}
      {cover && sliding && <div aria-hidden className={place}><Sliding key={sliding.song} width={cover.width} {...sliding} /></div>}
    </>
  );
}

function Settling({ width, radius, className, onEnd }: { width: number; radius: number; className: string; onEnd: (shape: SnowShape, grown: number) => void }) {
  const shape = useMemo(() => snowShape(width, radius, Math.random), [width, radius]);
  const [since] = useState(() => performance.now());
  const [grown, setGrown] = useState(0);
  useEffect(() => {
    const timer = window.setInterval(() => !document.hidden && setGrown(snowGrown(performance.now() - since)), STEP_MS);
    return () => window.clearInterval(timer);
  }, [since]);
  const end = useRef(() => {});
  end.current = () => onEnd(shape, grown);
  useEffect(() => () => end.current(), []);

  return (
    <>
      <div aria-hidden className={cn(className, "snow-behind")}>
        <svg width={width} height="1"><path d={shape.behind} transform={`translate(0 ${(snowDepth(width) * (1 - grown)).toFixed(2)})`} /></svg>
      </div>
      <div aria-hidden className={className}>
        <svg width={width} height="1" className="snow-lip" style={{ opacity: Math.min(1, grown * 2.5) }}><path d={shape.lip} /></svg>
      </div>
    </>
  );
}

/** It breaks into a few pieces that let go one after another. */
function Sliding({ width, shape, grown }: { width: number; shape: SnowShape; grown: number }) {
  const [cuts] = useState(() => Array.from({ length: PIECES + 1 }, (_, i) => (i === 0 || i === PIECES ? i / PIECES : (i + (Math.random() - 0.5) * 0.5) / PIECES)));
  const [order] = useState(() => cuts.map(() => Math.random()));
  const low = snowDepth(width) * (1 - grown);
  return (
    <>
      {cuts.slice(1).map((to, i) => (
        <svg
          key={i}
          width={width}
          height="1"
          className="snow-slides"
          style={{ clipPath: `inset(-60px ${((1 - to) * 100).toFixed(1)}% -60px ${(cuts[i] * 100).toFixed(1)}%)`, animationDelay: `${Math.round(order[i] * 260)}ms`, "--fall": `${Math.round(width * (0.22 + order[i] * 0.16))}px` } as CSSProperties}
        >
          <path d={shape.whole} transform={`translate(0 ${(low * 0.5).toFixed(2)})`} />
        </svg>
      ))}
    </>
  );
}
