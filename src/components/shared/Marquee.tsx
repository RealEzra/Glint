import { type CSSProperties, type ReactNode, useLayoutEffect, useRef, useState } from "react";
import { cn } from "@/lib/utils";

/** One line of text that slides back and forth when it doesn't fit. */
export function Marquee({ children, className }: { children: ReactNode; className?: string }) {
  const outer = useRef<HTMLDivElement>(null);
  const inner = useRef<HTMLSpanElement>(null);
  const [shift, setShift] = useState(0);

  useLayoutEffect(() => {
    const measure = () => {
      if (outer.current && inner.current) setShift(Math.max(0, inner.current.offsetWidth - outer.current.clientWidth));
    };
    measure();
    const watcher = new ResizeObserver(measure);
    if (outer.current) watcher.observe(outer.current);
    if (inner.current) watcher.observe(inner.current);
    return () => watcher.disconnect();
  }, []);

  return (
    <div ref={outer} className={cn("marquee min-w-0 overflow-hidden whitespace-nowrap", className)}>
      <span
        ref={inner}
        data-moving={shift > 0}
        className="inline-block"
        style={{ "--shift": `${-shift}px`, animationDuration: `${8 + shift / 15}s` } as CSSProperties}
      >
        {children}
      </span>
    </div>
  );
}
