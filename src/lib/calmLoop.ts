/**
 * Calls back about every `gapMs`, right before the screen draws. In between, the browser can rest, which a loop that
 * asks for every refresh doesn't allow. `gap` is read again each time. Nothing happens while the page is hidden.
 */
export function startCalmLoop(gap: () => number, step: (now: number) => void): () => void {
  let timer = 0;
  let frame = 0;
  const wait = () => {
    // The next refresh comes a bit after the timer, so it ends early
    timer = window.setTimeout(() => {
      frame = window.requestAnimationFrame((now) => {
        wait();
        step(now);
      });
    }, Math.max(0, gap() - 5));
  };
  wait();
  return () => {
    window.clearTimeout(timer);
    window.cancelAnimationFrame(frame);
  };
}
