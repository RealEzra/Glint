import { type PointerEvent, useEffect, useRef, useState } from "react";
import { Screen } from "@/components/studio/Screen";
import { Conductor, Hand, markFor } from "@/lib/studio/conduct";
import { wakeStudio } from "@/lib/studio/frames";
import { usePlayerStore } from "@/store/playerStore";

const LOOK_MS = 40;
/** How long the line behind the baton can be seen. */
const TRAIL_MS = 420;
const FLASH_MS = 320;

interface Spot {
  x: number;
  y: number;
  at: number;
}

/** Wave or tap at your own pace, and the song comes along. */
export function ConductTool() {
  const isPlaying = usePlayerStore((s) => s.isPlaying);
  const song = usePlayerStore((s) => s.track?.id);
  const conductor = useRef<Conductor>(null!);
  conductor.current ??= new Conductor();
  const hand = useRef(new Hand());
  const trail = useRef<Spot[]>([]);
  const flash = useRef<(Spot & { size: number }) | null>(null);
  const [shown, setShown] = useState({ bpm: null as number | null, percent: 100, mark: "" });

  useEffect(() => conductor.current.forget(), [song]);
  useEffect(() => {
    const unhear = usePlayerStore.getState().along()?.hear();
    let before = performance.now();
    const timer = window.setInterval(() => {
      const now = performance.now();
      const c = conductor.current;
      c.tick(now, (now - before) / 1000);
      before = now;
      usePlayerStore.getState().conduct(c.speed, c.level);
      const next = { bpm: c.bpm && Math.round(c.bpm), percent: Math.round(c.speed * 100), mark: c.isActive(now) && c.level < 0.99 ? markFor(c.level) : "" };
      setShown((old) => (old.bpm === next.bpm && old.percent === next.percent && old.mark === next.mark ? old : next));
    }, LOOK_MS);
    return () => {
      window.clearInterval(timer);
      unhear?.();
      usePlayerStore.getState().conduct(1, 1);
    };
  }, []);

  const beat = (at: number, size: number | null, spot: Omit<Spot, "at">) => {
    const along = usePlayerStore.getState().along();
    // What's heard now, as it was when the hand turned
    const now = performance.now();
    conductor.current.beat(at, size, along?.bpm ?? null, along?.beatOff((at - now) / 1000) ?? null);
    flash.current = { ...spot, at: now, size: size ?? 60 };
    wakeStudio();
  };
  const spotOf = (e: PointerEvent, clientX = e.clientX, clientY = e.clientY) => {
    const box = e.currentTarget.getBoundingClientRect();
    return { x: clientX - box.left, y: clientY - box.top };
  };
  const onMove = (e: PointerEvent) => {
    if (!(e.buttons & 1) || !e.currentTarget.hasPointerCapture(e.pointerId)) return;
    // The browser puts several moves into one, and sometimes says nothing about them
    const moves = e.nativeEvent.getCoalescedEvents?.() ?? [];
    for (const one of moves.length ? moves : [e.nativeEvent]) {
      const spot = spotOf(e, one.clientX, one.clientY);
      const at = one.timeStamp || performance.now();
      trail.current.push({ ...spot, at });
      const made = hand.current.move(spot.y, at);
      if (made) beat(made.at, made.size, spot);
    }
    wakeStudio();
  };

  return (
    <div
      role="button"
      tabIndex={0}
      aria-label="Conduct. Press Space at your own pace, and the song follows."
      className="studio-conduct relative flex h-full min-h-44 cursor-grab flex-col"
      onPointerDown={(e) => {
        if (e.button !== 0) return;
        e.currentTarget.setPointerCapture(e.pointerId);
        hand.current.lift();
        beat(performance.now(), null, spotOf(e));
      }}
      onPointerMove={onMove}
      onPointerUp={() => hand.current.lift()}
      onPointerCancel={() => hand.current.lift()}
      onKeyDown={(e) => {
        if (e.key !== " " && e.key !== "Enter") return;
        // Space would pause the song
        e.preventDefault();
        e.stopPropagation();
        const { clientWidth, clientHeight } = e.currentTarget;
        if (!e.repeat) beat(performance.now(), null, { x: clientWidth / 2, y: clientHeight * 0.7 });
      }}
    >
      <Screen
        label=""
        className="flex-1"
        paint={(ctx, width, height, _seconds, now) => {
          ctx.clearRect(0, 0, width, height);
          const color = getComputedStyle(ctx.canvas).getPropertyValue("--studio-glow") || "#99eecc";
          ctx.strokeStyle = ctx.fillStyle = color;
          const spots = (trail.current = trail.current.filter((s) => now - s.at < TRAIL_MS));
          ctx.lineCap = "round";
          for (let i = 1; i < spots.length; i++) {
            const fresh = 1 - (now - spots[i].at) / TRAIL_MS;
            ctx.globalAlpha = fresh;
            ctx.lineWidth = 1 + fresh * 5;
            ctx.beginPath();
            ctx.moveTo(spots[i - 1].x, spots[i - 1].y);
            ctx.lineTo(spots[i].x, spots[i].y);
            ctx.stroke();
          }
          const lit = flash.current && 1 - (now - flash.current.at) / FLASH_MS;
          if (flash.current && lit && lit > 0) {
            ctx.globalAlpha = lit * 0.8;
            ctx.lineWidth = 2;
            ctx.beginPath();
            ctx.arc(flash.current.x, flash.current.y, 8 + (1 - lit) * (18 + flash.current.size * 0.3), 0, Math.PI * 2);
            ctx.stroke();
          }
          ctx.globalAlpha = 1;
        }}
      >
        <div className="pointer-events-none absolute inset-0 flex flex-col justify-between p-3">
          <div className="flex items-baseline justify-between gap-3">
            <p className="studio-readout"><b>{shown.bpm ?? "–"}</b> BPM</p>
            <p className="studio-conduct-mark" aria-hidden>{shown.mark}</p>
          </div>
          <p className="studio-screen-note">{!isPlaying ? "Play a song to conduct it." : shown.percent !== 100 ? `The song plays at ${shown.percent}%` : "Hold and wave up and down, or tap. Small moves are quiet, large ones loud."}</p>
        </div>
      </Screen>
    </div>
  );
}
