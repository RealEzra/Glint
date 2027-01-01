import { type RefObject, useEffect, useLayoutEffect, useRef } from "react";
import { type Draw, drawWhileVisible, wakeStudio } from "@/lib/studio/frames";
import { cn } from "@/lib/utils";

/** Calls `draw` for each frame while the element is on screen, without rendering anything in React. */
export function useFrames(ref: RefObject<Element | null>, draw: Draw) {
  const latest = useRef(draw);
  useLayoutEffect(() => {
    latest.current = draw;
  });
  useEffect(() => (ref.current ? drawWhileVisible(ref.current, (now, seconds) => latest.current(now, seconds)) : undefined), [ref]);
}

export type Paint = (ctx: CanvasRenderingContext2D, width: number, height: number, seconds: number, now: number) => void;

/** A glass screen that's drawn on every frame. Sizes are in CSS pixels, however sharp the display is. */
export function Screen({ label, paint, className, children }: { label: string; paint: Paint; className?: string; children?: React.ReactNode }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const size = useRef({ width: 0, height: 0 });

  useLayoutEffect(() => {
    const el = canvas.current!;
    const fit = () => {
      const { clientWidth: width, clientHeight: height } = el;
      const sharp = Math.min(2, window.devicePixelRatio || 1);
      size.current = { width, height };
      el.width = Math.max(1, Math.round(width * sharp));
      el.height = Math.max(1, Math.round(height * sharp));
      // A new size clears it
      wakeStudio();
    };
    fit();
    const observer = new ResizeObserver(fit);
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  useFrames(canvas, (now, seconds) => {
    const ctx = canvas.current?.getContext("2d");
    const { width, height } = size.current;
    if (!ctx || !width || !height) return;
    ctx.setTransform(canvas.current!.width / width, 0, 0, canvas.current!.height / height, 0, 0);
    paint(ctx, width, height, seconds, now);
  });

  return (
    <div className={cn("studio-screen", className)}>
      <canvas ref={canvas} role="img" aria-label={label} />
      {children}
    </div>
  );
}
