import { useRef, useState } from "react";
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
  /** Size classes applied to the circular disc itself */
  discClassName?: string;
  /** Extra classes for the outer wrapper (when showNeedle is true, accommodates the tonearm) */
  className?: string;
  /** Compact variant for smaller slots (e.g. Pill Player) */
  compact?: boolean;
}

export function VinylRecord({
  coverUrl,
  isPlaying,
  progressRatio = 0,
  showNeedle = false,
  onScrubPreview,
  onScrubCommit,
  discClassName,
  className,
  compact = false,
}: VinylRecordProps) {
  const discRef = useRef<HTMLDivElement | null>(null);
  const dragStateRef = useRef<{
    pointerId: number;
    grabOffset: number;
    lastRatio: number;
    scrubbed: boolean;
  } | null>(null);
  const [dragAngle, setDragAngle] = useState<number | null>(null);
  const [dragRatio, setDragRatio] = useState<number | null>(null);

  const isDragging = dragAngle !== null;
  const clampedProgress = Math.max(0, Math.min(1, dragRatio ?? progressRatio));
  const scrubEnabled = Boolean(showNeedle && (onScrubPreview || onScrubCommit));

  const playAngle = MIN_PLAY_ANGLE + clampedProgress * (MAX_PLAY_ANGLE - MIN_PLAY_ANGLE);
  const armAngle = isDragging ? dragAngle : isPlaying ? playAngle : REST_ANGLE;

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
      state.lastRatio = ratio;
      state.scrubbed = true;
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
    const shouldCommit = state.scrubbed;
    const finalRatio = state.lastRatio;
    dragStateRef.current = null;
    setDragAngle(null);
    setDragRatio(null);
    if (shouldCommit) {
      onScrubCommit?.(finalRatio);
    }
  };

  return (
    <div className={cn("relative inline-flex items-center justify-center select-none", className)}>
      {/* Disc container (exact square reference frame for both disc and tonearm geometry) */}
      <div ref={discRef} className={cn("relative", discClassName)}>
        {/* Spinning vinyl disc */}
        <div className="relative h-full w-full overflow-hidden rounded-full bg-zinc-950 shadow-2xl ring-2 ring-white/15">
          {/* Rotating layer: outer vinyl grooves + center album label */}
          <div
            className="relative h-full w-full rounded-full animate-vinyl"
            style={{ animationPlayState: isPlaying && !isDragging ? "running" : "paused" }}
          >
            {showNeedle ? (
              /* Classic turntable record: dark grooved outer vinyl rim + circular center album label */
              <>
                <div
                  aria-hidden
                  className="absolute inset-0 rounded-full"
                  style={{
                    background:
                      "radial-gradient(circle at center, #18181c 0%, #0d0d10 56%, #141418 76%, #09090c 100%)",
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
                  {coverUrl ? (
                    <img src={coverUrl} alt="" className="h-full w-full object-cover" />
                  ) : (
                    <div className="flex h-full w-full items-center justify-center text-4xl text-muted-foreground">
                      ♪
                    </div>
                  )}
                </div>
              </>
            ) : (
              /* Full-art vinyl cover with etched concentric grooves */
              <>
                {coverUrl ? (
                  <img src={coverUrl} alt="" className="h-full w-full object-cover" />
                ) : (
                  <div className="flex h-full w-full items-center justify-center text-3xl text-muted-foreground">
                    ♪
                  </div>
                )}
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

        {/* Scale-invariant tonearm SVG mapped directly to the disc coordinate space (0..200) */}
        {showNeedle && (
          <svg
            viewBox="0 0 200 200"
            fill="none"
            className="pointer-events-none absolute inset-0 z-20 h-full w-full overflow-visible drop-shadow-[0_6px_10px_rgba(0,0,0,0.55)]"
          >
            <defs>
              <linearGradient id="glint-arm-metal" x1="0" y1="0" x2="1" y2="1">
                <stop offset="0%" stopColor="#f4f4f6" />
                <stop offset="50%" stopColor="#a1a1aa" />
                <stop offset="100%" stopColor="#52525b" />
              </linearGradient>
              <radialGradient id="glint-pivot-cap" cx="38%" cy="35%" r="65%">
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
            <circle cx="212" cy="28" r="9.5" fill="url(#glint-pivot-cap)" />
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
                !isDragging && "transition-transform duration-500 ease-[cubic-bezier(0.22,1,0.36,1)]",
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
                stroke="url(#glint-arm-metal)"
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
        )}
      </div>
    </div>
  );
}
