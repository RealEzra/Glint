import { type ReactNode, useLayoutEffect, useRef, useState } from "react";

/** Shows an overlay smaller when its box is narrower than the overlay needs, instead of cutting it off. */
export function FitPreview({ width, children }: { width: number; children: ReactNode }) {
  const box = useRef<HTMLDivElement>(null);
  const [fit, setFit] = useState(1);
  useLayoutEffect(() => {
    const el = box.current!;
    const measure = () => setFit(Math.min(1, el.clientWidth / width) || 1);
    measure();
    const watcher = new ResizeObserver(measure);
    watcher.observe(el);
    return () => watcher.disconnect();
  }, [width]);
  return (
    <div ref={box} className="my-auto w-full min-w-0">
      <div style={fit < 1 ? { zoom: fit, width } : undefined}>{children}</div>
    </div>
  );
}
