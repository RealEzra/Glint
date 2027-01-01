import { FrameLimiter } from "@/lib/audio/frameStats";
import { closeSound, pausedFor, pullSound } from "@/lib/studio/sound";

/** `seconds` is the time since this was drawn last. Returns true while it moves without any sound. */
export type Draw = (now: number, seconds: number) => boolean | void;

/** This long after a pause everything has come to a stop, and is only drawn now and then. */
const SETTLED_MS = 6000;
const RESTING_GAP_MS = 250;
/** How long it draws at full speed after something changed. */
const AWAKE_MS = 500;

interface Painter {
  draw: Draw;
  visible: boolean;
  last: number;
}

const painters = new Map<Element, Painter>();
const limiter = new FrameLimiter();
let wake = () => {};

/** Draws again right away, for changes that can't wait while the music is paused. */
export const wakeStudio = () => wake();

const watcher = typeof IntersectionObserver === "undefined" ? null : new IntersectionObserver((entries) => {
  for (const { target, isIntersecting } of entries) {
    const painter = painters.get(target);
    if (painter) painter.visible = isIntersecting;
  }
  wake();
}, { rootMargin: "40px" });

/** Draws while `el` is on screen. All tools share one loop, so none of them runs on its own. */
export function drawWhileVisible(el: Element, draw: Draw): () => void {
  painters.set(el, { draw, visible: !watcher, last: 0 });
  watcher?.observe(el);
  wake();
  return () => {
    watcher?.unobserve(el);
    painters.delete(el);
  };
}

/** Runs the Studio until the returned function is called. It rests while the window is hidden, and nearly does while the music is paused. */
export function runStudio(): () => void {
  let request = 0;
  let timer = 0;
  let awakeUntil = 0;
  const stop = () => {
    window.clearTimeout(timer);
    cancelAnimationFrame(request);
    timer = 0;
  };
  const tick = (now: number) => {
    const resting = now > awakeUntil && pausedFor() > SETTLED_MS;
    if (resting) timer = window.setTimeout(() => (request = requestAnimationFrame(tick)), RESTING_GAP_MS);
    else request = requestAnimationFrame(tick);
    if (!resting && !limiter.due(now, "60")) return;
    pullSound(now);
    for (const painter of painters.values()) {
      if (!painter.visible) continue;
      if (painter.draw(now, Math.min(0.1, (now - painter.last) / 1000))) wake();
      painter.last = now;
    }
  };
  wake = () => {
    awakeUntil = performance.now() + AWAKE_MS;
    if (!timer) return;
    stop();
    request = requestAnimationFrame(tick);
  };
  const update = () => {
    stop();
    if (document.hidden) closeSound();
    else request = requestAnimationFrame(tick);
  };
  update();
  document.addEventListener("visibilitychange", update);
  return () => {
    document.removeEventListener("visibilitychange", update);
    wake = () => {};
    stop();
    closeSound();
  };
}
