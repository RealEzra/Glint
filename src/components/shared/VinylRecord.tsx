import { type ReactNode, useEffect, useId, useRef, useState } from "react";
import { useMet } from "@/components/party/Met";
import { sinkLights } from "@/lib/lights/bow";
import { CrossfadeCover } from "@/components/shared/CrossfadeCover";
import type { Award } from "@/lib/party/surprises";
import { DEGREES_PER_SECOND, scratchedTo, turned } from "@/lib/local/scratch";
import { TRANSITION_EVENT, type TransitionDetail } from "@/lib/local/transitions";
import { useReducedMotion } from "@/lib/motion";
import { cn } from "@/lib/utils";

// Exact turntable geometry in normalized disc units (disc center = (0.5, 0.5), radius = 0.5):
// Pivot P = (1.06, 0.14), effective arm length L = 0.58 -> stylus at 0deg = (1.06, 0.72)
//   0.0deg (rest):        r = 0.602 (cleanly off the 0.50 disc rim, seated on rest clip)
//  14.5deg (0% start):    r = 0.461 (outer lead-in groove)
//  30.5deg (100% end):    r = 0.301 (inner run-out groove, just outside the 0.29 center label)
const PIVOT_X_NORM = 1.06;
const PIVOT_Y_NORM = 0.14;
const REST_ANGLE = 0;
const MIN_PLAY_ANGLE = 14.5;
const MAX_PLAY_ANGLE = 30.5;

/** As far in as the needle gets, right at the label. */
const RUN_OUT_ANGLE = 31.3;
/** A few turns, then the arm goes home. */
const RUN_OUT_MS = 5400;
/** A song that stopped this soon after its last seconds came to its end. */
const JUST_ENDED_MS = 3000;

// Minimal decorative tonearm angles (pivot at (192, 20) in 0..200 disc space)
const MINI_REST_ANGLE = -8;
const MINI_MIN_PLAY_ANGLE = 16;
const MINI_MAX_PLAY_ANGLE = 26;

// Platter angular-velocity physics (33.33 RPM = 200 deg/sec)
const TARGET_VELOCITY = DEGREES_PER_SECOND;
const SPIN_UP_TAU = 0.28;
const COAST_DOWN_TAU = 0.36;
const SCRUB_BRAKE_TAU = 0.08;
const MIN_VELOCITY = 0.35;
/** How fast the disc slips back when a hand stops it. */
const BACKSPIN_VELOCITY = -320;
/** Smaller turns are clicks, which don't move the song. */
const MIN_TURN = 2;

/** The disc's speed while a tape or record stops between two songs, and how quickly it gets there. */
function stoppingSpeed({ style, startsAt }: TransitionDetail, ms: number): { target: number; tau: number } {
  if (style === "tape") return { target: 0, tau: startsAt / 3000 };
  const slips = ms > startsAt * 0.3 && ms < startsAt * 0.65;
  return { target: slips ? BACKSPIN_VELOCITY : 0, tau: 0.07 };
}

/** Light and dark all around, like metal that catches the light from two sides. */
export const METALS: Record<Award["metal"], string> = {
  gold: "conic-gradient(from 20deg, #7d5a1c, #d8b45f 9%, #f3dd9a 13%, #b58a35 21%, #8a6521 30%, #c9a24b 41%, #7d5a1c 50%, #d8b45f 59%, #f3dd9a 63%, #b58a35 71%, #8a6521 80%, #c9a24b 91%, #7d5a1c)",
  platinum: "conic-gradient(from 20deg, #6c7179, #c3c8cf 9%, #f1f3f6 13%, #a0a5ad 21%, #777c85 30%, #b9bec6 41%, #6c7179 50%, #c3c8cf 59%, #f1f3f6 63%, #a0a5ad 71%, #777c85 80%, #b9bec6 91%, #6c7179)",
};

/** Says how often the song was played, in tiny letters around the label. A record that's all cover gets a rim for it. */
function Engraving({ award: { metal, plays }, onRim }: { award: Award; onRim: boolean }) {
  useMet("award");
  const id = useId().replace(/:/g, "");
  const radius = onRim ? 93.4 : 60.7;
  const words = `${metal === "gold" ? "Gold" : "Platinum"} · ${plays.toLocaleString()} plays`.toUpperCase();
  return (
    <>
      {onRim && (
        <div
          aria-hidden
          className="pointer-events-none absolute inset-0 rounded-full"
          style={{ background: METALS[metal], maskImage: "radial-gradient(circle closest-side, transparent 90.6%, #000 91.2%)", WebkitMaskImage: "radial-gradient(circle closest-side, transparent 90.6%, #000 91.2%)" }}
        />
      )}
      <svg aria-hidden viewBox="0 0 200 200" className="pointer-events-none absolute inset-0 h-full w-full">
        {/* Without grooves, so the letters can be read */}
        {!onRim && <circle cx={100} cy={100} r={61.8} fill="none" strokeWidth={5.6} stroke={metal === "gold" ? "#d3ae5a" : "#c6cad1"} />}
        <path id={id} fill="none" d={`M100 ${100 + radius}A${radius} ${radius} 0 1 1 100.01 ${100 + radius}`} />
        <text fill="rgb(20 14 4 / 0.78)" fontSize={onRim ? 4.4 : 3.3} fontWeight={650} letterSpacing={0.7} textAnchor="middle">
          <textPath href={`#${id}`} startOffset="25%">{words}</textPath>
          <textPath href={`#${id}`} startOffset="75%">{words}</textPath>
        </text>
      </svg>
    </>
  );
}

/** Whether the last song just ended, and the needle still rides the last groove. */
function useRunOut(isPlaying: boolean, ratio: number, on: boolean): boolean {
  const [running, setRunning] = useState(false);
  const nearEndAt = useRef(-Infinity);
  const last = useRef(ratio);
  last.current = ratio;
  useEffect(() => {
    if (isPlaying && ratio > 0.98) nearEndAt.current = performance.now();
  }, [isPlaying, ratio]);
  useEffect(() => {
    if (isPlaying || !on) return;
    // Pausing leaves the needle where it is, and only the end is at the end or back at the start
    const ended = performance.now() - nearEndAt.current < JUST_ENDED_MS && (last.current > 0.997 || last.current < 0.01);
    nearEndAt.current = -Infinity;
    if (!ended) return;
    setRunning(true);
    const timer = window.setTimeout(() => setRunning(false), RUN_OUT_MS);
    return () => {
      window.clearTimeout(timer);
      setRunning(false);
    };
  }, [isPlaying, on]);
  return running;
}

interface VinylRecordProps {
  coverUrl?: string | null;
  isPlaying: boolean;
  /** 0..1 track progress; gently tracks the tonearm inward across the grooves while playing */
  progressRatio?: number;
  /** Render the turntable tonearm & needle (used in Vinyl Card layout) */
  showNeedle?: boolean;
  /** Called continuously while dragging the tonearm needle (0..1) */
  onScrubPreview?: (ratio: number) => void;
  /** Called when releasing the dragged tonearm needle (0..1) */
  onScrubCommit?: (ratio: number) => void;
  /** The song's length. With it, the disc itself can be turned by hand too. */
  durationMs?: number;
  /** How fast a hand moves the disc: 1 is how fast it plays, less than 0 is backwards. Null once it's let go. */
  onScratch?: (speed: number | null) => void;
  /** Size classes applied to the circular disc itself */
  discClassName?: string;
  /** Extra classes for the outer wrapper (when showNeedle is true, accommodates the tonearm) */
  className?: string;
  /** Compact variant for smaller slots (e.g. Pill Player) */
  compact?: boolean;
  /** Which end of the flight between the player bar and Ambient the disc is. */
  flight?: "bar" | "ambient";
  /** Lies on the disc and turns with it. */
  onDisc?: ReactNode;
  /** A record of gold or platinum, for songs that were played so often. */
  award?: Award | null;
  /** After the last song, the needle rides the last groove for a moment. */
  runsOut?: boolean;
  /** How fast it turns. 1 is 33⅓ times a minute. */
  spin?: number;
  /** Somebody pushed the label in the middle, without turning the record. */
  onLabel?: () => void;
  /** Moves the arm a little to the outside, in degrees, as if a paw had hit it. */
  nudge?: number;
}

export function VinylRecord({
  coverUrl,
  isPlaying,
  progressRatio = 0,
  showNeedle = false,
  onScrubPreview,
  onScrubCommit,
  durationMs = 0,
  onScratch,
  discClassName,
  className,
  compact = false,
  flight,
  onDisc,
  award,
  runsOut = false,
  spin = 1,
  onLabel,
  nudge = 0,
}: VinylRecordProps) {
  const uid = useId().replace(/:/g, "");
  const reducedMotion = useReducedMotion();
  const discRef = useRef<HTMLDivElement | null>(null);
  const rotorRef = useRef<HTMLDivElement | null>(null);
  const dragStateRef = useRef<{
    pointerId: number;
    grabOffset: number;
    lastRatio: number;
    scrubbed: boolean;
  } | null>(null);
  const [dragAngle, setDragAngle] = useState<number | null>(null);
  const [dragRatio, setDragRatio] = useState<number | null>(null);

  const [held, setHeld] = useState(false);
  const handRef = useRef<{ pointerId: number; angle: number; fromMs: number; degrees: number; seen: number; speed: number; moved: boolean } | null>(null);
  const [stopping, setStopping] = useState<(TransitionDetail & { at: number }) | null>(null);

  const isDragging = dragAngle !== null;
  const clampedProgress = Math.max(0, Math.min(1, dragRatio ?? progressRatio));
  const scrubEnabled = Boolean(showNeedle && (onScrubPreview || onScrubCommit));

  const canScratch = scrubEnabled && durationMs > 0;

  const playAngle = MIN_PLAY_ANGLE + clampedProgress * (MAX_PLAY_ANGLE - MIN_PLAY_ANGLE);
  const runningOut = useRunOut(isPlaying, progressRatio, runsOut && showNeedle && !reducedMotion);
  useMet("groove", runningOut);
  useEffect(() => {
    if (runningOut) sinkLights();
  }, [runningOut]);
  const turns = isPlaying || runningOut;
  const armAngle = isDragging ? dragAngle : isPlaying ? playAngle - nudge : runningOut ? RUN_OUT_ANGLE : REST_ANGLE;
  const miniArmAngle = isPlaying
    ? MINI_MIN_PLAY_ANGLE + clampedProgress * (MINI_MAX_PLAY_ANGLE - MINI_MIN_PLAY_ANGLE)
    : MINI_REST_ANGLE;

  // Angular-velocity platter physics refs (zero React re-renders per frame)
  const angleRef = useRef(0);
  const velocityRef = useRef(0);
  const scrubAngleRef = useRef(0);
  const rafRef = useRef(0);
  const lastFrameRef = useRef(0);
  const physicsStateRef = useRef({ isPlaying: turns, isDragging, reducedMotion, held, stopping, onScratch, spin });
  physicsStateRef.current = { isPlaying: turns, isDragging, reducedMotion, held, stopping, onScratch, spin };

  // A tape or record stops between two songs, so this one does too
  useEffect(() => {
    let timer = 0;
    const onTransition = (e: Event) => {
      const { detail } = e as CustomEvent<TransitionDetail>;
      window.clearTimeout(timer);
      if (detail.phase === "end" || (detail.style !== "tape" && detail.style !== "vinyl")) return setStopping(null);
      setStopping({ ...detail, at: performance.now() });
      timer = window.setTimeout(() => setStopping(null), detail.startsAt);
    };
    window.addEventListener(TRANSITION_EVENT, onTransition);
    return () => {
      window.removeEventListener(TRANSITION_EVENT, onTransition);
      window.clearTimeout(timer);
    };
  }, []);

  const applyRotorTransform = () => {
    const el = rotorRef.current;
    if (!el) return;
    const total = angleRef.current + scrubAngleRef.current;
    el.style.transform = `rotate(${total.toFixed(3)}deg)`;
  };

  useEffect(() => {
    // Following a hand isn't motion by itself
    if (reducedMotion && !held) {
      if (rafRef.current) {
        window.cancelAnimationFrame(rafRef.current);
        rafRef.current = 0;
      }
      velocityRef.current = 0;
      angleRef.current = 0;
      scrubAngleRef.current = 0;
      applyRotorTransform();
      return;
    }

    const shouldTick = held || stopping || (turns && !isDragging) || Math.abs(velocityRef.current) > MIN_VELOCITY;
    if (!shouldTick || rafRef.current) return;

    lastFrameRef.current = performance.now();
    const tick = (now: number) => {
      const s = physicsStateRef.current;
      if (s.reducedMotion && !s.held) {
        rafRef.current = 0;
        return;
      }

      const dt = Math.min(0.05, Math.max(0, (now - lastFrameRef.current) / 1000));
      lastFrameRef.current = now;

      const hand = handRef.current;
      if (hand) {
        const turn = hand.degrees - hand.seen;
        hand.seen = hand.degrees;
        if (dt > 0) hand.speed += (turn / dt / TARGET_VELOCITY - hand.speed) * (1 - Math.exp(-dt / 0.03));
        // Let go of, it keeps the speed of the hand for a moment
        velocityRef.current = Math.max(-900, Math.min(900, hand.speed * TARGET_VELOCITY));
        angleRef.current = (angleRef.current + turn) % 360;
        applyRotorTransform();
        s.onScratch?.(hand.speed);
        rafRef.current = window.requestAnimationFrame(tick);
        return;
      }

      const stop = s.stopping && s.isPlaying && !s.isDragging ? stoppingSpeed(s.stopping, now - s.stopping.at) : null;
      const targetVel = stop ? stop.target : s.isPlaying && !s.isDragging ? TARGET_VELOCITY * s.spin : 0;
      const tau = stop
        ? stop.tau
        : s.isDragging
        ? SCRUB_BRAKE_TAU
        : targetVel > velocityRef.current
        ? SPIN_UP_TAU
        : COAST_DOWN_TAU;

      const alpha = 1 - Math.exp(-dt / tau);
      velocityRef.current += (targetVel - velocityRef.current) * alpha;

      if (targetVel === 0 && !stop && Math.abs(velocityRef.current) < MIN_VELOCITY) {
        velocityRef.current = 0;
        applyRotorTransform();
        rafRef.current = 0;
        return;
      }

      angleRef.current = (angleRef.current + velocityRef.current * dt) % 360;
      applyRotorTransform();
      rafRef.current = window.requestAnimationFrame(tick);
    };

    rafRef.current = window.requestAnimationFrame(tick);
  }, [turns, isDragging, reducedMotion, held, stopping]);

  useEffect(() => {
    return () => {
      if (handRef.current) physicsStateRef.current.onScratch?.(null);
      if (rafRef.current) {
        window.cancelAnimationFrame(rafRef.current);
        rafRef.current = 0;
      }
    };
  }, []);

  const getPointerAngle = (clientX: number, clientY: number): number | null => {
    const disc = discRef.current;
    if (!disc) return null;
    const rect = disc.getBoundingClientRect();
    const pivotX = rect.left + rect.width * PIVOT_X_NORM;
    const pivotY = rect.top + rect.height * PIVOT_Y_NORM;
    // Clockwise degrees from straight down: 0deg = straight down, positive = inward across the grooves
    return Math.atan2(pivotX - clientX, clientY - pivotY) * (180 / Math.PI);
  };

  const angleToRatio = (angle: number): number =>
    Math.max(0, Math.min(1, (angle - MIN_PLAY_ANGLE) / (MAX_PLAY_ANGLE - MIN_PLAY_ANGLE)));

  const handlePointerDown = (e: React.PointerEvent<SVGGElement>) => {
    if (!scrubEnabled) return;
    e.preventDefault();
    e.stopPropagation();

    const pointerAngle = getPointerAngle(e.clientX, e.clientY);
    if (pointerAngle === null) return;

    const currentAngle = isPlaying ? playAngle : REST_ANGLE;
    e.currentTarget.setPointerCapture(e.pointerId);
    dragStateRef.current = {
      pointerId: e.pointerId,
      grabOffset: pointerAngle - currentAngle,
      lastRatio: clampedProgress,
      scrubbed: isPlaying,
    };
    setDragAngle(currentAngle);
    if (isPlaying) {
      setDragRatio(clampedProgress);
    }
  };

  const handlePointerMove = (e: React.PointerEvent<SVGGElement>) => {
    const state = dragStateRef.current;
    if (!state || state.pointerId !== e.pointerId) return;

    const pointerAngle = getPointerAngle(e.clientX, e.clientY);
    if (pointerAngle === null) return;

    const minAllowed = isPlaying ? MIN_PLAY_ANGLE : REST_ANGLE;
    const nextAngle = Math.max(minAllowed, Math.min(MAX_PLAY_ANGLE, pointerAngle - state.grabOffset));
    setDragAngle(nextAngle);

    if (nextAngle >= MIN_PLAY_ANGLE - 1) {
      const ratio = angleToRatio(nextAngle);
      const deltaRatio = ratio - state.lastRatio;
      state.lastRatio = ratio;
      state.scrubbed = true;
      if (!reducedMotion && deltaRatio !== 0) {
        scrubAngleRef.current += deltaRatio * 180;
        applyRotorTransform();
      }
      setDragRatio(ratio);
      onScrubPreview?.(ratio);
    }
  };

  const finishDrag = (e: React.PointerEvent<SVGGElement>) => {
    const state = dragStateRef.current;
    if (!state || state.pointerId !== e.pointerId) return;

    if (e.currentTarget.hasPointerCapture(e.pointerId)) {
      e.currentTarget.releasePointerCapture(e.pointerId);
    }
    if (scrubAngleRef.current !== 0) {
      angleRef.current = (((angleRef.current + scrubAngleRef.current) % 360) + 360) % 360;
      scrubAngleRef.current = 0;
      applyRotorTransform();
    }
    const shouldCommit = state.scrubbed;
    const finalRatio = state.lastRatio;
    dragStateRef.current = null;
    setDragAngle(null);
    setDragRatio(null);
    if (shouldCommit) {
      onScrubCommit?.(finalRatio);
    }
  };

  /** Where the pointer is around the middle of the disc, in degrees. */
  const getDiscAngle = (e: React.PointerEvent): number => {
    const rect = discRef.current!.getBoundingClientRect();
    return Math.atan2(e.clientY - rect.top - rect.height / 2, e.clientX - rect.left - rect.width / 2) * (180 / Math.PI);
  };

  const isOnLabel = (e: React.PointerEvent): boolean => {
    const rect = discRef.current!.getBoundingClientRect();
    return Math.hypot(e.clientX - rect.left - rect.width / 2, e.clientY - rect.top - rect.height / 2) < rect.width * 0.29;
  };

  const grabDisc = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!canScratch || e.button !== 0 || handRef.current) return;
    e.preventDefault();
    e.stopPropagation();
    e.currentTarget.setPointerCapture(e.pointerId);
    handRef.current = { pointerId: e.pointerId, angle: getDiscAngle(e), fromMs: progressRatio * durationMs, degrees: 0, seen: 0, speed: 0, moved: false };
    setHeld(true);
  };

  const turnDisc = (e: React.PointerEvent<HTMLDivElement>) => {
    const hand = handRef.current;
    if (hand?.pointerId !== e.pointerId) return;
    const angle = getDiscAngle(e);
    hand.degrees += turned(hand.angle, angle);
    hand.angle = angle;
    hand.moved ||= Math.abs(hand.degrees) > MIN_TURN;
    if (hand.moved) onScrubPreview?.(scratchedTo(hand.fromMs, hand.degrees, durationMs) / durationMs);
  };

  const letGoOfDisc = (e: React.PointerEvent<HTMLDivElement>) => {
    const hand = handRef.current;
    if (hand?.pointerId !== e.pointerId) return;
    handRef.current = null;
    setHeld(false);
    if (hand.moved) onScrubCommit?.(scratchedTo(hand.fromMs, hand.degrees, durationMs) / durationMs);
    onScratch?.(null);
    if (!hand.moved && e.type === "pointerup" && isOnLabel(e)) onLabel?.();
  };

  return (
    <div className={cn("relative inline-flex items-center justify-center select-none", className)}>
      {/* Disc container (exact square reference frame for both disc and tonearm geometry) */}
      <div ref={discRef} className={cn("relative", discClassName)}>
        {/* Spinning vinyl disc */}
        <div
          data-cover-flight={flight}
          title={canScratch ? "Drag to scratch" : undefined}
          className={cn(
            "relative h-full w-full overflow-hidden rounded-full bg-zinc-950 shadow-2xl ring-2 ring-white/15",
            canScratch && "cursor-grab touch-none active:cursor-grabbing"
          )}
          onPointerDown={grabDisc}
          onPointerMove={turnDisc}
          onPointerUp={letGoOfDisc}
          onPointerCancel={letGoOfDisc}
          onLostPointerCapture={letGoOfDisc}
        >
          {/* Rotating layer: outer vinyl grooves + center album label */}
          <div
            ref={rotorRef}
            className="relative h-full w-full rounded-full will-change-transform"
          >
            {showNeedle ? (
              /* Classic turntable record: dark grooved outer vinyl rim + circular center album label */
              <>
                <div
                  aria-hidden
                  className="absolute inset-0 rounded-full"
                  style={{
                    background: award
                      ? METALS[award.metal]
                      : "radial-gradient(circle at center, #18181c 0%, #0d0d10 56%, #141418 76%, #09090c 100%)",
                  }}
                />
                {/* Concentric vinyl grooves */}
                <div
                  aria-hidden
                  className="pointer-events-none absolute inset-0 rounded-full"
                  style={{
                    backgroundImage:
                      "repeating-radial-gradient(circle at center, rgba(255,255,255,0.09) 0px, rgba(255,255,255,0.09) 1px, rgba(0,0,0,0.28) 1px, rgba(0,0,0,0.28) 3.5px)",
                  }}
                />
                {/* Outer lead-in & inner run-out groove rings */}
                <div
                  aria-hidden
                  className="pointer-events-none absolute inset-[3.5%] rounded-full border border-white/10"
                />
                <div
                  aria-hidden
                  className="pointer-events-none absolute inset-[18.5%] rounded-full border border-white/10"
                />
                {/* Center album art label (r = 0.29 -> inset 21%) */}
                <div className="absolute inset-[21%] overflow-hidden rounded-full bg-muted/40 ring-2 ring-black/80 shadow-inner">
                  <CrossfadeCover
                    src={coverUrl}
                    fallback={<div className="flex h-full w-full items-center justify-center text-4xl text-muted-foreground">♪</div>}
                  />
                </div>
              </>
            ) : (
              /* Full-art vinyl cover with etched concentric grooves */
              <>
                <CrossfadeCover
                  src={coverUrl}
                  fallback={<div className="flex h-full w-full items-center justify-center text-3xl text-muted-foreground">♪</div>}
                />
                {/* Etched vinyl groove rings over the outer portion of the disc */}
                <div
                  aria-hidden
                  className="pointer-events-none absolute inset-0 rounded-full"
                  style={{
                    backgroundImage:
                      "repeating-radial-gradient(circle at center, transparent 0px, transparent 2.5px, rgba(0,0,0,0.22) 2.5px, rgba(255,255,255,0.07) 3.5px)",
                    WebkitMaskImage:
                      "radial-gradient(circle at center, transparent 34%, rgba(0,0,0,0.75) 62%, black 100%)",
                    maskImage:
                      "radial-gradient(circle at center, transparent 34%, rgba(0,0,0,0.75) 62%, black 100%)",
                  }}
                />
              </>
            )}

            {award && !compact && <Engraving award={award} onRim={!showNeedle} />}

            {onDisc}

            {/* Center spindle hole */}
            <span
              aria-hidden
              className={cn(
                "pointer-events-none absolute inset-0 m-auto rounded-full border-2 border-white/30 bg-background/95 shadow-inner",
                compact ? "h-5 w-5" : "h-8 w-8"
              )}
            />
            <span
              aria-hidden
              className={cn(
                "pointer-events-none absolute inset-0 m-auto rounded-full bg-zinc-400/70",
                compact ? "h-1.5 w-1.5" : "h-2.5 w-2.5"
              )}
            />
          </div>

          {/* Stationary specular light sheen across the spinning grooves */}
          <div
            aria-hidden
            className="pointer-events-none absolute inset-0 rounded-full"
            style={{
              background:
                "conic-gradient(from 35deg, transparent 0deg, rgba(255,255,255,0.13) 26deg, transparent 58deg, transparent 180deg, rgba(255,255,255,0.1) 208deg, transparent 240deg)",
            }}
          />
        </div>

        {/* Scale-invariant interactive tonearm SVG (Vinyl Card layout) */}
        {showNeedle ? (
          <svg
            viewBox="0 0 200 200"
            fill="none"
            className="pointer-events-none absolute inset-0 z-20 h-full w-full overflow-visible drop-shadow-[0_6px_10px_rgba(0,0,0,0.55)]"
          >
            <defs>
              <linearGradient id={`glint-arm-metal-${uid}`} x1="0" y1="0" x2="1" y2="1">
                <stop offset="0%" stopColor="#f4f4f6" />
                <stop offset="50%" stopColor="#a1a1aa" />
                <stop offset="100%" stopColor="#52525b" />
              </linearGradient>
              <radialGradient id={`glint-pivot-cap-${uid}`} cx="38%" cy="35%" r="65%">
                <stop offset="0%" stopColor="#f4f4f6" />
                <stop offset="55%" stopColor="#71717a" />
                <stop offset="100%" stopColor="#27272a" />
              </radialGradient>
            </defs>

            {/* Stationary tonearm rest post (cradles arm at 0deg when paused) */}
            <g aria-hidden>
              <circle cx="217" cy="100" r="5" fill="#18181b" stroke="rgba(255,255,255,0.2)" strokeWidth="1.2" />
              <path d="M214 100 L220 100" stroke="#71717a" strokeWidth="1.6" strokeLinecap="round" />
            </g>

            {/* Stationary tonearm gimbal housing */}
            <circle cx="212" cy="28" r="15" fill="#18181b" stroke="rgba(255,255,255,0.2)" strokeWidth="1.4" />
            <circle cx="212" cy="28" r="9.5" fill={`url(#glint-pivot-cap-${uid})`} />
            <circle cx="212" cy="28" r="3" fill="#18181b" />

            {/* Rotating tonearm + headshell pivoting around exact (212, 28) */}
            <g
              role={scrubEnabled ? "slider" : undefined}
              aria-label={scrubEnabled ? "Drag needle to scrub track" : undefined}
              aria-valuemin={scrubEnabled ? 0 : undefined}
              aria-valuemax={scrubEnabled ? 100 : undefined}
              aria-valuenow={scrubEnabled ? Math.round(clampedProgress * 100) : undefined}
              className={cn(
                "will-change-transform",
                !isDragging && !reducedMotion && "transition-transform duration-[650ms] ease-[cubic-bezier(0.34,1.25,0.64,1)]",
                scrubEnabled && "pointer-events-auto cursor-grab touch-none active:cursor-grabbing"
              )}
              style={{
                transformOrigin: "212px 28px",
                transform: `rotate(${armAngle.toFixed(2)}deg)`,
              }}
              onPointerDown={handlePointerDown}
              onPointerMove={handlePointerMove}
              onPointerUp={finishDrag}
              onPointerCancel={finishDrag}
            >
              {/* Generous invisible hit area along the arm and headshell */}
              {scrubEnabled && (
                <>
                  <path
                    d="M212 36 L217 98 C217 112, 215 122, 212 138"
                    stroke="transparent"
                    strokeWidth="24"
                    strokeLinecap="round"
                  />
                  <circle cx="212" cy="136" r="18" fill="transparent" />
                </>
              )}

              {/* Counterweight behind pivot */}
              <rect
                x="207.5"
                y="7"
                width="9"
                height="11"
                rx="2.5"
                fill="#3f3f46"
                stroke="rgba(255,255,255,0.2)"
                strokeWidth="1"
              />

              {/* Classic subtly S-curved metallic tonearm tube ending cleanly at stylus (212, 144) */}
              <path
                d="M212 35 L217 98 C217.5 110, 216 118, 212.5 127"
                stroke={`url(#glint-arm-metal-${uid})`}
                strokeWidth="3.8"
                strokeLinecap="round"
              />
              <path
                d="M211.2 35 L216.2 98 C216.7 110, 215.2 118, 211.7 127"
                stroke="rgba(255,255,255,0.48)"
                strokeWidth="1"
                strokeLinecap="round"
              />

              {/* Headshell & cartridge angled tangent to the groove; stylus tip at exact (212, 144) */}
              <g transform="translate(212, 134) rotate(12)">
                <rect
                  x="-5"
                  y="-9"
                  width="10"
                  height="18"
                  rx="2.4"
                  fill="#1f1f24"
                  stroke={isDragging ? "var(--primary, #1db954)" : "rgba(255,255,255,0.28)"}
                  strokeWidth={isDragging ? "1.5" : "1.1"}
                />
                {/* Finger lift */}
                <path d="M5 -2 L10.5 -4.5" stroke="#d4d4d8" strokeWidth="1.5" strokeLinecap="round" />
                {/* Cartridge tip / stylus */}
                <rect x="-2.8" y="6" width="5.6" height="4.5" rx="1" fill="var(--primary, #1db954)" />
                <line x1="0" y1="10.5" x2="0" y2="12.5" stroke="#f4f4f6" strokeWidth="1.2" strokeLinecap="round" />
              </g>
            </g>
          </svg>
        ) : !compact ? (
          /* Minimal high-craft decorative tonearm for non-compact vinyl cover shapes */
          <svg
            aria-hidden
            viewBox="0 0 200 200"
            fill="none"
            className="pointer-events-none absolute inset-0 z-20 h-full w-full overflow-visible drop-shadow-[0_5px_8px_rgba(0,0,0,0.5)]"
          >
            <defs>
              <linearGradient id={`glint-mini-arm-${uid}`} x1="0" y1="0" x2="1" y2="1">
                <stop offset="0%" stopColor="#f4f4f6" />
                <stop offset="55%" stopColor="#a1a1aa" />
                <stop offset="100%" stopColor="#52525b" />
              </linearGradient>
              <radialGradient id={`glint-mini-pivot-${uid}`} cx="36%" cy="34%" r="66%">
                <stop offset="0%" stopColor="#f4f4f6" />
                <stop offset="55%" stopColor="#71717a" />
                <stop offset="100%" stopColor="#27272a" />
              </radialGradient>
            </defs>

            {/* Minimal gimbal pivot tucked into the top-right corner */}
            <circle cx="192" cy="20" r="11" fill="#18181b" stroke="rgba(255,255,255,0.22)" strokeWidth="1.2" />
            <circle cx="192" cy="20" r="6.8" fill={`url(#glint-mini-pivot-${uid})`} />
            <circle cx="192" cy="20" r="2.2" fill="#18181b" />

            {/* Swinging tonearm & cartridge */}
            <g
              className={cn(
                "will-change-transform",
                !reducedMotion && "transition-transform duration-[650ms] ease-[cubic-bezier(0.34,1.25,0.64,1)]"
              )}
              style={{
                transformOrigin: "192px 20px",
                transform: `rotate(${miniArmAngle.toFixed(2)}deg)`,
              }}
            >
              <rect
                x="188.5"
                y="4.5"
                width="7"
                height="8.5"
                rx="2"
                fill="#3f3f46"
                stroke="rgba(255,255,255,0.2)"
                strokeWidth="0.9"
              />
              <path
                d="M192 26 L195 76 C195.2 86, 194 93, 192 102"
                stroke={`url(#glint-mini-arm-${uid})`}
                strokeWidth="3"
                strokeLinecap="round"
              />
              <path
                d="M191.3 26 L194.3 76 C194.5 86, 193.3 93, 191.3 102"
                stroke="rgba(255,255,255,0.45)"
                strokeWidth="0.9"
                strokeLinecap="round"
              />
              <g transform="translate(192, 108) rotate(12)">
                <rect
                  x="-4.2"
                  y="-7.5"
                  width="8.4"
                  height="15"
                  rx="2"
                  fill="#1f1f24"
                  stroke="rgba(255,255,255,0.28)"
                  strokeWidth="1"
                />
                <rect x="-2.2" y="4.8" width="4.4" height="3.6" rx="0.9" fill="var(--primary, #1db954)" />
                <line x1="0" y1="8.4" x2="0" y2="10.2" stroke="#f4f4f6" strokeWidth="1.1" strokeLinecap="round" />
              </g>
            </g>
          </svg>
        ) : null}
      </div>
    </div>
  );
}
