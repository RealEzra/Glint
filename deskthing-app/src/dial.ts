export type DialMove = "next" | "previous" | "press" | "back";

const KEYS: Record<string, DialMove> = { ArrowDown: "next", ArrowUp: "previous", Enter: "press", Escape: "back" };

/** The dial sends sideways scrolling, and a mouse wheel goes up and down. */
function moveOf(e: Event): DialMove | null {
  if (e.type === "wheel") {
    const { deltaX, deltaY } = e as WheelEvent;
    const delta = deltaY || deltaX;
    return delta > 0 ? "next" : delta < 0 ? "previous" : null;
  }
  return KEYS[(e as KeyboardEvent).key] ?? null;
}

/**
 * Takes the dial, its press and the Back button from DeskThing, which would change the volume, pause or leave.
 * DeskThing listens at the document, so this has to be further out. Call what it returns to give them back.
 * `onLetGo` is for what lasts as long as the dial is pressed.
 */
export function takeDial(onMove: (move: DialMove) => void, target: EventTarget = window, onLetGo?: () => void): () => void {
  let taken = true;
  const held = new Set<string>();
  const options = { capture: true, passive: false };
  const stop = (e: Event) => {
    e.preventDefault();
    e.stopImmediatePropagation();
  };
  const onDown = (e: Event) => {
    const { key, repeat } = e as KeyboardEvent;
    const move = moveOf(e);
    if (!move) return;
    // Still down from the press that gave the dial back
    if (!taken) return repeat && held.has(key) ? stop(e) : undefined;
    stop(e);
    if (e.type !== "wheel") held.add(key);
    if (!repeat || move === "next" || move === "previous") onMove(move);
  };
  const onUp = (e: Event) => {
    // DeskThing acts on letting go too, but only has to hear about presses that were its own
    const { key } = e as KeyboardEvent;
    if (held.delete(key)) {
      stop(e);
      if (taken && moveOf(e) === "press") onLetGo?.();
    }
    if (!taken && held.size === 0) leave();
  };
  const leave = () => {
    target.removeEventListener("wheel", onDown, options);
    target.removeEventListener("keydown", onDown, options);
    target.removeEventListener("keyup", onUp, options);
  };
  target.addEventListener("wheel", onDown, options);
  target.addEventListener("keydown", onDown, options);
  target.addEventListener("keyup", onUp, options);
  return () => {
    taken = false;
    if (held.size === 0) leave();
  };
}
