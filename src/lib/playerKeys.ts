const CONTROLS = "button, summary, [role='button']";

/**
 * Whether a single-key player shortcut should leave this key alone, because someone is typing,
 * a menu or dialog is open, or the key presses the focused control.
 */
export function isKeyTaken(e: KeyboardEvent): boolean {
  if (e.defaultPrevented || e.ctrlKey || e.metaKey || e.altKey) return true;
  const target = e.target as HTMLElement | null;
  // Not an element when nothing has focus
  if (!target?.closest) return false;
  if (target.isContentEditable || target.closest("input, textarea, select")) return true;
  // Focus stays inside these while they're open. The player's own panels have no data-state.
  if (target.closest("[role='menu'], [role='dialog'][data-state]")) return true;
  if (e.key !== " " && e.key !== "Enter") return false;
  // A clicked button keeps focus, but Space should still play or pause after that
  const control = target.closest(e.key === "Enter" ? `${CONTROLS}, a[href]` : CONTROLS);
  return Boolean(control?.matches(":focus-visible"));
}
