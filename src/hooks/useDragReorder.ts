import { useEffect, useRef, useState } from "react";
import { edgeScrollSpeed, findScroller } from "@/lib/edgeScroll";

/**
 * Drag handles for lists. Uses pointer events rather than HTML5 drag and drop,
 * which Tauri's file-drop handling blocks on Windows. Near the top or bottom edge the list scrolls along.
 */
export function useDragReorder(indexAt: (clientY: number) => number, onMove: (from: number, to: number) => void) {
  const [drag, setDrag] = useState<{ from: number; to: number } | null>(null);
  const latest = useRef({ indexAt, onMove });
  useEffect(() => {
    latest.current = { indexAt, onMove };
  });
  const cancel = useRef<(() => void) | null>(null);
  useEffect(() => () => cancel.current?.(), []);

  const start = (from: number, pointerId: number, startY: number, handle: HTMLElement) => {
    cancel.current?.();
    const scroller = findScroller(handle);
    let y = startY;
    let to = from;
    let frame = 0;
    let before = 0;

    const aim = () => {
      const next = latest.current.indexAt(y);
      if (next === to) return;
      to = next;
      setDrag({ from, to });
    };
    const scroll = (now: number) => {
      frame = 0;
      if (!scroller) return;
      const { top, bottom } = scroller.getBoundingClientRect();
      const speed = edgeScrollSpeed(y, Math.max(0, top), Math.min(window.innerHeight, bottom));
      // The first frame has no time to measure yet
      if (before && speed) scroller.scrollTop += speed * Math.min(50, now - before);
      before = speed ? now : 0;
      if (speed) frame = requestAnimationFrame(scroll);
    };
    const move = (e: PointerEvent) => {
      if (e.pointerId !== pointerId) return;
      y = e.clientY;
      aim();
      frame ||= requestAnimationFrame(scroll);
    };
    const end = (e?: PointerEvent) => {
      if (e && e.pointerId !== pointerId) return;
      cancelAnimationFrame(frame);
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", drop);
      window.removeEventListener("pointercancel", end);
      scroller?.removeEventListener("scroll", aim);
      if (scroller?.hasPointerCapture(pointerId)) scroller.releasePointerCapture(pointerId);
      cancel.current = null;
      setDrag(null);
    };
    const drop = (e: PointerEvent) => {
      if (e.pointerId !== pointerId) return;
      end();
      if (from !== to) latest.current.onMove(from, to);
    };

    // Long lists take rows away once they're off screen, and the handle with them, so the list holds the pointer
    (scroller ?? handle).setPointerCapture(pointerId);
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", drop);
    window.addEventListener("pointercancel", end);
    scroller?.addEventListener("scroll", aim, { passive: true });
    cancel.current = end;
    setDrag({ from, to: from });
  };

  const handleProps = (index: number) => ({
    onPointerDown: (e: React.PointerEvent<HTMLElement>) => {
      if (e.button !== 0) return;
      e.preventDefault();
      start(index, e.pointerId, e.clientY, e.currentTarget);
    },
  });

  return {
    handleProps,
    isDragged: (index: number) => drag?.from === index,
    isTarget: (index: number) => drag !== null && drag.to === index && drag.from !== index,
  };
}
