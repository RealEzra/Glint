import { type PointerEvent, type RefObject, useEffect, useRef } from "react";

/** Draws over steps with a mouse or finger: each one that it crosses becomes what the first one became. */
export function useDrawing<T>(root: RefObject<HTMLElement | null>, draw: (step: HTMLElement, as: T) => void) {
  const drawing = useRef<{ as: T } | null>(null);
  useEffect(() => {
    const stop = () => void (drawing.current = null);
    window.addEventListener("pointerup", stop);
    window.addEventListener("pointercancel", stop);
    return () => {
      window.removeEventListener("pointerup", stop);
      window.removeEventListener("pointercancel", stop);
    };
  }, []);
  return {
    begin: (e: PointerEvent<HTMLElement>, as: T) => {
      if (e.button !== 0) return;
      // So a finger can go on to the next ones
      e.currentTarget.releasePointerCapture(e.pointerId);
      drawing.current = { as };
      draw(e.currentTarget, as);
    },
    follow: (e: PointerEvent) => {
      if (!drawing.current) return;
      const step = document.elementFromPoint(e.clientX, e.clientY)?.closest<HTMLElement>("[data-step]");
      if (step && root.current?.contains(step)) draw(step, drawing.current.as);
    },
  };
}
