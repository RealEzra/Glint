import { type ReactNode, useEffect, useLayoutEffect, useRef, useState } from "react";
import { useReducedMotion } from "@/lib/motion";
import { cn } from "@/lib/utils";

interface FadeSwapProps {
  /** Fades to the new contents whenever this changes. */
  id: string;
  ms?: number;
  className?: string;
  layerClassName?: string;
  children: ReactNode;
}

interface Leaving {
  id: string;
  children: ReactNode;
}

/** Fades the old contents out while the new ones fade in. A change halfway goes on from how visible each one is. */
export function FadeSwap({ id, ms = 650, className, layerClassName, children }: FadeSwapProps) {
  const reducedMotion = useReducedMotion();
  const last = useRef<Leaving>({ id, children });
  const [shown, setShown] = useState<{ id: string; swapped: boolean; leaving: Leaving[] }>({ id, swapped: false, leaving: [] });
  if (shown.id !== id) {
    setShown({ id, swapped: true, leaving: (reducedMotion ? [] : [...shown.leaving, last.current]).filter((l, i, all) => l.id !== id && all.findIndex((o) => o.id === l.id) === i) });
  }
  useEffect(() => {
    last.current = { id, children };
  });

  const drop = (gone: string) => setShown((s) => ({ ...s, leaving: s.leaving.filter((l) => l.id !== gone) }));
  return (
    <div className={cn("grid", className)}>
      {[...shown.leaving, { id, children }].map((layer) => {
        const leaving = layer.id !== id;
        return (
          <FadeLayer key={layer.id} leaving={leaving} still={!shown.swapped} ms={ms} onGone={() => drop(layer.id)} className={layerClassName}>
            {layer.children}
          </FadeLayer>
        );
      })}
    </div>
  );
}

interface FadeLayerProps {
  leaving: boolean;
  /** Shows up without fading in. */
  still: boolean;
  ms: number;
  onGone: () => void;
  className?: string;
  children: ReactNode;
}

function FadeLayer({ leaving, still, ms, onGone, className, children }: FadeLayerProps) {
  const ref = useRef<HTMLDivElement>(null);
  const running = useRef<Animation | null>(null);
  const started = useRef(false);
  const reducedMotion = useReducedMotion();
  const gone = useRef(onGone);
  gone.current = onGone;

  useLayoutEffect(() => {
    const el = ref.current!;
    const from = started.current ? getComputedStyle(el).opacity : "0";
    const skip = !started.current && still && !leaving;
    started.current = true;
    if (skip || reducedMotion || !el.animate) return;
    running.current?.cancel();
    running.current = el.animate({ opacity: [from, leaving ? "0" : "1"] }, { duration: ms, easing: "ease-in-out", fill: leaving ? "forwards" : "none" });
  }, [leaving, still, ms, reducedMotion]);

  useEffect(() => {
    if (!leaving) return;
    const timer = window.setTimeout(() => gone.current(), reducedMotion ? 0 : ms);
    return () => window.clearTimeout(timer);
  }, [leaving, ms, reducedMotion]);

  return (
    <div ref={ref} aria-hidden={leaving || undefined} className={cn("min-w-0 [grid-area:1/1]", leaving && "pointer-events-none", className)}>
      {children}
    </div>
  );
}
