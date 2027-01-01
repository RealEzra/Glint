/** Opens any collapsed section around a setting, scrolls to it and points it out. */
export function revealSetting(id: string, block: ScrollLogicalPosition = "center"): boolean {
  const label = document.getElementById(id);
  if (!label) return false;
  for (let el = label.closest("details"); el; el = el.parentElement?.closest("details") ?? null) el.open = true;
  const still = document.documentElement.dataset.reduceMotion === "true";
  label.scrollIntoView({ block, behavior: still ? "auto" : "smooth" });
  label.classList.add("setting-found");
  window.setTimeout(() => label.classList.remove("setting-found"), 2500);
  label.tabIndex = -1;
  label.focus({ preventScroll: true });
  return true;
}

const TRY_EVERY_MS = 60;
const TRIES = 20;

/** For a page that was only just opened. Some rows wait for the native app, and others are hidden, so then `near` is used. */
export function revealSoon(id: string, { near, block }: { near?: string; block?: ScrollLogicalPosition } = {}, tries = TRIES) {
  window.setTimeout(() => {
    if (revealSetting(id, block)) return;
    // With the row near it there, the page is ready and this one is hidden
    if (near && tries <= TRIES - 4 && revealSetting(near, block)) return;
    if (tries > 0) revealSoon(id, { near, block }, tries - 1);
  }, TRY_EVERY_MS);
}
