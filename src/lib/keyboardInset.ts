import { isTyping } from "@/lib/playerKeys";

/** Android moves the page by itself at times, so this waits until that's done before it looks. */
const SETTLED_MS = 250;
/** Space between the text field and the keyboard. */
const GAP = 16;

interface Seen {
  offsetTop: number;
  height: number;
}

/** How far a text field has to move up to be over the keyboard. 0 when it can be seen already. */
export function coveredBy(field: { top: number; bottom: number }, { offsetTop, height }: Seen): number {
  const over = field.bottom + GAP - (offsetTop + height);
  if (field.bottom <= offsetTop + height || field.top < offsetTop) return 0;
  // The start of a large one stays in view
  return Math.min(over, Math.max(0, field.top - offsetTop - GAP));
}

function scrollerOf(el: Element): Element | null {
  for (let at = el.parentElement; at; at = at.parentElement) {
    if (at.scrollHeight > at.clientHeight && /auto|scroll/.test(getComputedStyle(at).overflowY)) return at;
  }
  return null;
}

/** Shows the text field someone types in, if the keyboard really covers it. */
function reveal(view: Seen) {
  const field = document.activeElement;
  if (!field || !isTyping(field)) return;
  const covered = () => coveredBy(field.getBoundingClientRect(), view);
  const far = covered();
  if (far === 0) return;
  scrollerOf(field)?.scrollBy({ top: far, behavior: "instant" });
  // At the end of a page there's nothing left to scroll, so this moves the visible part instead
  if (covered() > 0) field.scrollIntoView({ block: "nearest", behavior: "instant" });
}

/**
 * Keeps --keyboard-inset at the height of the on-screen keyboard, where it lies over the page instead of making it
 * smaller. Windows use that to stay above it. On pages, a text field under the keyboard is scrolled into view.
 */
export function followKeyboard() {
  const view = globalThis.window?.visualViewport;
  if (!view) return;
  let height = 0;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const look = () => {
    clearTimeout(timer);
    timer = setTimeout(() => height > 0 && reveal(view), SETTLED_MS);
  };
  const measure = () => {
    // Zooming in makes the visible part smaller too
    const zoomed = view.scale > 1.01;
    const covered = zoomed ? 0 : Math.max(0, Math.round(window.innerHeight - view.height - view.offsetTop));
    document.documentElement.style.setProperty("--keyboard-inset", `${covered}px`);
    const before = height;
    height = zoomed ? 0 : Math.max(0, window.innerHeight - view.height);
    // Not when someone scrolls, or they couldn't look at the rest of the page while the keyboard is open
    if (height > before + 1) look();
  };
  view.addEventListener("resize", measure);
  view.addEventListener("scroll", measure);
  // From one field to the next, while the keyboard stays open
  document.addEventListener("focusin", () => height > 0 && look());
}
