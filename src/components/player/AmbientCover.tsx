import { type ReactNode, useEffect, useRef, useState } from "react";
import { Candle } from "@/components/party/Candle";
import { CoverDust } from "@/components/party/CoverDust";
import { CoverSnow } from "@/components/party/CoverSnow";
import { useMet } from "@/components/party/Met";
import { RecordRider } from "@/components/party/RecordRider";
import { CrossfadeCover } from "@/components/shared/CrossfadeCover";
import { VinylRecord } from "@/components/shared/VinylRecord";
import { useEffectsWork } from "@/lib/effects/available";
import { AT_45, otherSpeed, spinsFast } from "@/lib/party/eggs";
import { usePartyStore } from "@/lib/party/partyStore";
import { useMusicPulse } from "@/hooks/useMusicPulse";
import { getCoverShapeClass } from "@/lib/coverShape";
import { scratch } from "@/lib/local/scratch";
import { useReducedMotion } from "@/lib/motion";
import { isDemoSilent } from "@/lib/demo/demoSound";
import { isAndroidRuntime, isDemoMode, isTauriRuntime } from "@/lib/runtime";
import { cn } from "@/lib/utils";
import { type CoverShape, useAppStore } from "@/store/appStore";
import { useEffectsStore } from "@/store/effectsStore";
import { useMessageStore } from "@/store/messageStore";
import { usePlayerStore } from "@/store/playerStore";

interface AmbientCoverProps {
  coverUrl?: string | null;
  shape: CoverShape;
  /** The size of the cover, or of the record's disc. */
  size: string;
  className?: string;
  frameClassName?: string;
  /** Instead of the usual corners of the "Rounded" shape. */
  roundedClassName?: string;
  /** Gets smaller and paler while paused. */
  shrinks?: boolean;
  /** Says "Paused" on the cover. */
  pausedLabel?: boolean;
  noteClassName?: string;
  /** The record of the Vinyl Card, with a needle to drag. */
  turntable?: boolean;
  compact?: boolean;
}

/** The cover in every Ambient layout. It swells on the beat, and the glow behind it follows how loud the music is. */
export function AmbientCover({
  coverUrl, shape, size, className, frameClassName, roundedClassName, shrinks, pausedLabel, noteClassName = "text-5xl", turntable, compact,
}: AmbientCoverProps) {
  const isPlaying = usePlayerStore((s) => s.isPlaying);
  const pulse = useRef<HTMLDivElement | null>(null);
  const hush = usePartyStore((s) => s.hush);
  useMusicPulse(pulse, isPlaying && !hush);
  const hasSong = usePlayerStore((s) => s.track !== null);
  const label = pausedLabel && hasSong && (
    <div
      aria-hidden={isPlaying}
      className={cn(
        "pointer-events-none absolute inset-x-0 bottom-3 z-10 flex justify-center transition-[opacity,transform] duration-300",
        isPlaying ? "translate-y-3 opacity-0" : "translate-y-0 opacity-100"
      )}
    >
      <span className="rounded-full bg-black/55 px-3 py-1 text-xs font-medium tracking-wide text-white/90 backdrop-blur-md">Paused</span>
    </div>
  );

  return (
    <div ref={pulse} className={cn("cover-pulse", className)}>
      <div aria-hidden className="cover-halo" data-round={shape === "vinyl" || shape === "circle"} />
      <div className="cover-swell">
        {shape === "vinyl" ? (
          <>
            <PlayingRecord coverUrl={coverUrl} isPlaying={isPlaying} turntable={turntable} compact={compact} size={size} />
            <Candle />
            {label}
          </>
        ) : (
          <CoverTilt
            className={size}
            around={(shape === "rounded" || shape === "square") && <CoverSnow shrunk={Boolean(shrinks && !isPlaying)} />}
            innerClassName={cn(
              "bg-muted ring-1 ring-border/70 transition-[border-radius,scale,box-shadow,filter] duration-300 ease-out",
              shape === "rounded" && roundedClassName ? roundedClassName : getCoverShapeClass(shape, isPlaying),
              frameClassName ?? (isPlaying ? "shadow-2xl" : "shadow-lg"),
              shrinks && !isPlaying && "scale-[0.94] saturate-75"
            )}
          >
            <CrossfadeCover
              src={coverUrl}
              fallback={<div className={cn("flex h-full w-full items-center justify-center text-muted-foreground", noteClassName)}>♪</div>}
            />
            <CoverDust />
            <Candle />
            {label}
          </CoverTilt>
        )}
      </div>
    </div>
  );
}

/** How far back Luna's paw sends the song. */
const BAT_MS = 2000;
/** Near the end, letting go of the record would start the next song by accident. */
const KEEP_FROM_END_MS = 500;

/** The song follows the hand on the record. Only songs that this window plays can. */
function scratchSong(speed: number | null) {
  const { localActive, isPlaying, volumePercent } = usePlayerStore.getState();
  // Letting go always counts, or the needle would go on after the song stopped
  if (speed === null) return scratch(null, 0);
  if (localActive && (isTauriRuntime() || isDemoMode()) && !isAndroidRuntime()) {
    // While it's paused, the needle isn't on the record
    scratch(speed, isDemoSilent() || !isPlaying ? 0 : volumePercent / 100);
  }
}

/** On its own, because the arm follows the song and the rest shouldn't render each second. */
function PlayingRecord({ coverUrl, isPlaying, turntable, compact, size }: { coverUrl?: string | null; isPlaying: boolean; turntable?: boolean; compact?: boolean; size: string }) {
  const durationMs = usePlayerStore((s) => s.track?.durationMs ?? 0);
  const progressRatio = usePlayerStore((s) => (durationMs > 0 ? Math.min(1, Math.max(0, s.progressMs / durationMs)) : 0));
  const { seek, setProgressPreview } = usePlayerStore.getState();
  const award = usePartyStore((s) => s.award);
  const song = usePlayerStore((s) => s.track?.id);
  const runsOut = useAppStore((s) => s.surprises);
  const canSeek = turntable && durationMs > 0;
  const surprises = runsOut;
  const fast = useEffectsStore((s) => spinsFast(s.effects));
  const canSpeed = useEffectsWork() && surprises;
  const [nudge, setNudge] = useState(0);
  useMet("speed", fast);
  const pushLabel = () => {
    const { effects, mood, setEffects } = useEffectsStore.getState();
    setEffects(otherSpeed(effects, mood));
    useMessageStore.getState().show(fast ? "Back to 33 RPM" : "Playing at 45 RPM. Push the label again for 33.");
  };
  /** Luna hits the arm, and a bit of the song comes again. */
  const batArm = () => {
    setNudge(4);
    window.setTimeout(() => setNudge(0), 260);
    void seek(Math.max(0, usePlayerStore.getState().progressMs - BAT_MS));
  };
  const heldSong = useRef<string | undefined>(undefined);
  const songId = () => usePlayerStore.getState().track?.id;
  return (
    <VinylRecord
      coverUrl={coverUrl}
      isPlaying={isPlaying}
      progressRatio={progressRatio}
      showNeedle={turntable}
      compact={compact}
      durationMs={canSeek ? durationMs : 0}
      onScratch={scratchSong}
      onScrubPreview={
        canSeek
          ? (r) => {
              heldSong.current ??= songId();
              if (heldSong.current === songId()) setProgressPreview(Math.round(r * durationMs));
            }
          : undefined
      }
      onScrubCommit={
        canSeek
          ? (r) => {
              // The song may have changed in the meantime
              const sameSong = heldSong.current === undefined || heldSong.current === songId();
              heldSong.current = undefined;
              if (sameSong) void seek(Math.round(Math.max(0, Math.min(r * durationMs, durationMs - KEEP_FROM_END_MS))));
            }
          : undefined
      }
      flight="ambient"
      onDisc={<><CoverDust />{canSeek && surprises && <RecordRider onBat={batArm} />}</>}
      spin={fast ? AT_45 : 1}
      onLabel={canSpeed ? pushLabel : undefined}
      nudge={nudge}
      award={award?.song === song ? award : null}
      runsOut={runsOut}
      className={cn("flex", turntable && "pr-4")}
      discClassName={size}
    />
  );
}

const isCoarsePointer = () => window.matchMedia("(pointer: coarse)").matches;

/** Leans towards the mouse and catches some light, without rendering. */
interface CoverTiltProps {
  className?: string;
  innerClassName?: string;
  /** Tilts with the cover, but isn't cut off at its edges. */
  around?: ReactNode;
  children: ReactNode;
}

function CoverTilt({ className, innerClassName, around, children }: CoverTiltProps) {
  const disabled = useReducedMotion();
  const tiltRef = useRef<HTMLDivElement | null>(null);
  const sheenRef = useRef<HTMLDivElement | null>(null);

  const resetTilt = () => {
    const tilt = tiltRef.current;
    if (tilt) {
      tilt.style.transition = "transform 420ms cubic-bezier(0.22, 1, 0.36, 1)";
      tilt.style.transform = "perspective(900px) rotateX(0deg) rotateY(0deg) scale3d(1, 1, 1)";
    }
    if (sheenRef.current) sheenRef.current.style.opacity = "0";
  };

  useEffect(() => {
    if (disabled) resetTilt();
  }, [disabled]);

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (disabled || e.pointerType !== "mouse" || isCoarsePointer() || useAppStore.getState().animationPreset === "minimal") return;
    const rect = e.currentTarget.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return;
    const nx = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
    const ny = Math.max(0, Math.min(1, (e.clientY - rect.top) / rect.height));
    const tilt = tiltRef.current;
    if (tilt) {
      tilt.style.transition = "transform 90ms ease-out";
      tilt.style.transform = `perspective(900px) rotateX(${((0.5 - ny) * 10).toFixed(2)}deg) rotateY(${((nx - 0.5) * 10).toFixed(2)}deg) scale3d(1.015, 1.015, 1.015)`;
    }
    const sheen = sheenRef.current;
    if (sheen) {
      sheen.style.background = `radial-gradient(circle at ${(nx * 100).toFixed(1)}% ${(ny * 100).toFixed(1)}%, rgba(255,255,255,0.22), transparent 60%)`;
      sheen.style.opacity = "1";
    }
  };

  return (
    <div className={cn("relative", className)} onPointerMove={handlePointerMove} onPointerLeave={resetTilt} onPointerCancel={resetTilt}>
      <div ref={tiltRef} className="relative h-full w-full will-change-transform">
        <div data-cover-flight="ambient" className={cn("relative h-full w-full overflow-hidden", innerClassName)}>
          {children}
          <div ref={sheenRef} aria-hidden className="pointer-events-none absolute inset-0 z-20 opacity-0 transition-opacity duration-300" />
        </div>
        {around}
      </div>
    </div>
  );
}
