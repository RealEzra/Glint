/** Keeps --keyboard-inset at the height of the on-screen keyboard, where it lies over the page instead of making it smaller. */
export function followKeyboard() {
  const view = globalThis.window?.visualViewport;
  if (!view) return;
  const measure = () => {
    // Zooming in makes the visible part smaller too
    const covered = view.scale > 1.01 ? 0 : Math.max(0, Math.round(window.innerHeight - view.height - view.offsetTop));
    document.documentElement.style.setProperty("--keyboard-inset", `${covered}px`);
  };
  view.addEventListener("resize", measure);
  view.addEventListener("scroll", measure);
}
