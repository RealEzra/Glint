/** How close to the edge a dragged row has to be before the list scrolls. */
const EDGE_PX = 56;
/** Pixels per millisecond at the very edge. */
const FASTEST = 1.1;

/** How fast a list from `top` to `bottom` scrolls while something is dragged at `y`. Below 0 is up. */
export function edgeScrollSpeed(y: number, top: number, bottom: number): number {
  // Short lists keep a calm part in the middle
  const edge = Math.min(EDGE_PX, (bottom - top) / 4);
  if (edge <= 0) return 0;
  const into = y < top + edge ? y - (top + edge) : y > bottom - edge ? y - (bottom - edge) : 0;
  const part = Math.max(-1, Math.min(1, into / edge));
  return FASTEST * part * Math.abs(part);
}

/** The closest box around an element that scrolls up and down. */
export function findScroller(el: HTMLElement): HTMLElement | null {
  for (let box = el.parentElement; box; box = box.parentElement) {
    if (box.scrollHeight > box.clientHeight + 1 && /auto|scroll/.test(getComputedStyle(box).overflowY)) return box;
  }
  return null;
}
