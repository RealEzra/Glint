import { useEffect, useRef, useState, type ReactNode } from "react";
import { coverReady } from "@/lib/coverReady";
import { useReducedMotion } from "@/lib/motion";
import { cn } from "@/lib/utils";

export interface CrossfadeCoverProps {
  src?: string | null;
  alt?: string;
  className?: string;
  imgClassName?: string;
  fallback?: ReactNode;
}

interface Layer {
  id: number;
  src: string | null;
}

const CROSSFADE_MS = 650;
/** A cover that takes longer than this makes way for the fallback, so the last song's cover doesn't linger. */
const MAX_WAIT_MS = 900;

/** Fades each new cover in over the last one, once it's loaded. The old ones stay below until it's fully there. */
export function CrossfadeCover({ src, alt = "", className, imgClassName, fallback }: CrossfadeCoverProps) {
  const reducedMotion = useReducedMotion();
  const wanted = src || null;
  const [layers, setLayers] = useState<Layer[]>([{ id: 0, src: wanted }]);
  const nextId = useRef(1);

  useEffect(() => {
    let current = true;
    const show = (next: string | null) => {
      if (!current) return;
      const id = nextId.current++;
      setLayers((shown) => (shown[shown.length - 1].src === next ? shown : [...shown, { id, src: next }]));
    };
    if (!wanted) {
      show(null);
      return;
    }
    const timer = window.setTimeout(() => show(null), MAX_WAIT_MS);
    void coverReady(wanted).then((ok) => {
      window.clearTimeout(timer);
      show(ok ? wanted : null);
    });
    return () => {
      current = false;
      window.clearTimeout(timer);
    };
  }, [wanted]);

  const top = layers[layers.length - 1];
  useEffect(() => {
    if (layers.length < 2) return;
    // Not on animationend, because that never comes while the cover is hidden
    const timer = window.setTimeout(() => setLayers((shown) => shown.slice(-1)), reducedMotion ? 0 : CROSSFADE_MS + 50);
    return () => window.clearTimeout(timer);
  }, [layers.length, top.id, reducedMotion]);

  return (
    <div className={cn("relative h-full w-full overflow-hidden", className)}>
      {layers.map((layer) => (
        <div
          key={layer.id}
          aria-hidden={layer !== top || undefined}
          className={cn("absolute inset-0", layer.id > 0 && !reducedMotion && "cover-fade-in")}
          style={{ animationDuration: `${CROSSFADE_MS}ms` }}
        >
          {layer.src ? (
            <img
              src={layer.src}
              alt={layer === top ? alt : ""}
              className={cn("h-full w-full object-cover", imgClassName)}
              onError={() => setLayers((shown) => shown.map((l) => (l.id === layer.id ? { ...l, src: null } : l)))}
            />
          ) : (
            <div className="h-full w-full bg-muted">{fallback}</div>
          )}
        </div>
      ))}
    </div>
  );
}
