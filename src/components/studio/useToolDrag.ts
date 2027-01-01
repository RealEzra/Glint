import { type RefObject, useEffect, useLayoutEffect, useRef, useState } from "react";
import { edgeScrollSpeed, findScroller } from "@/lib/edgeScroll";
import type { ToolId } from "@/lib/studio/tools";

interface Drag {
  id: ToolId;
  /** Where it would land. */
  next: ToolId | null;
  after: boolean;
}

/** Moves tools with a mouse, finger or pen. Pointer events, because Tauri's file drops block the browser's own dragging on Windows. */
export function useToolDrag(onDrop: (id: ToolId, next: ToolId, after: boolean) => void) {
  const [drag, setDrag] = useState<Drag | null>(null);
  const drop = useRef(onDrop);
  useLayoutEffect(() => {
    drop.current = onDrop;
  });
  const stop = useRef<(() => void) | null>(null);
  useEffect(() => () => stop.current?.(), []);

  const start = (id: ToolId, e: React.PointerEvent<HTMLElement>) => {
    if (e.button !== 0) return;
    e.preventDefault();
    stop.current?.();
    const handle = e.currentTarget;
    const { pointerId } = e;
    const scroller = findScroller(handle);
    let [x, y] = [e.clientX, e.clientY];
    let now: Drag = { id, next: null, after: false };
    let frame = 0;
    let before = 0;

    const aim = () => {
      const over = document.elementFromPoint(x, y)?.closest<HTMLElement>("[data-tool]");
      const next = (over?.dataset.tool as ToolId | undefined) ?? null;
      let after = false;
      if (over) {
        const r = over.getBoundingClientRect();
        // Alone in its row, above and below matter instead of left and right
        const alone = r.width > over.parentElement!.clientWidth * 0.8;
        after = alone ? y > r.top + r.height / 2 : x > r.left + r.width / 2;
      }
      if (next === now.next && after === now.after) return;
      now = { id, next: next === id ? null : next, after };
      setDrag(now);
    };
    const scroll = (at: number) => {
      frame = 0;
      if (!scroller) return;
      const { top, bottom } = scroller.getBoundingClientRect();
      const speed = edgeScrollSpeed(y, Math.max(0, top), Math.min(window.innerHeight, bottom));
      if (before && speed) {
        scroller.scrollTop += speed * Math.min(50, at - before);
        aim();
      }
      before = speed ? at : 0;
      if (speed) frame = requestAnimationFrame(scroll);
    };
    const move = (e: PointerEvent) => {
      if (e.pointerId !== pointerId) return;
      [x, y] = [e.clientX, e.clientY];
      aim();
      frame ||= requestAnimationFrame(scroll);
    };
    const end = () => {
      cancelAnimationFrame(frame);
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
      window.removeEventListener("pointercancel", cancel);
      window.removeEventListener("keydown", key, true);
      if (handle.hasPointerCapture(pointerId)) handle.releasePointerCapture(pointerId);
      stop.current = null;
      setDrag(null);
    };
    const up = (e: PointerEvent) => {
      if (e.pointerId !== pointerId) return;
      end();
      if (now.next) drop.current(id, now.next, now.after);
    };
    const cancel = (e: PointerEvent) => e.pointerId === pointerId && end();
    const key = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      e.preventDefault();
      e.stopPropagation();
      end();
    };

    handle.setPointerCapture(pointerId);
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
    window.addEventListener("pointercancel", cancel);
    window.addEventListener("keydown", key, true);
    stop.current = end;
    setDrag(now);
  };
  return { drag, start };
}

/** Lets tools glide to their new places when the order changes. */
export function useGlide(rack: RefObject<HTMLElement | null>, order: string, calm: boolean) {
  const places = useRef(new Map<string, { x: number; y: number }>());
  useLayoutEffect(() => {
    const before = places.current;
    const now = new Map<string, { x: number; y: number }>();
    for (const el of rack.current?.querySelectorAll<HTMLElement>("[data-tool]") ?? []) {
      const id = el.dataset.tool!;
      const at = { x: el.offsetLeft, y: el.offsetTop };
      now.set(id, at);
      const from = before.get(id);
      if (calm || !from || (from.x === at.x && from.y === at.y)) continue;
      el.animate([{ transform: `translate(${from.x - at.x}px, ${from.y - at.y}px)` }, { transform: "none" }], { duration: 320, easing: "cubic-bezier(0.22, 1, 0.36, 1)" });
    }
    places.current = now;
  }, [rack, order, calm]);
}
