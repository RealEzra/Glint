import { usePlayerStore } from "@/store/playerStore";

export const SEEK_STEP_MS = 5000;
/** Holding the key moves the bar right away, and the player follows once it's let go. */
const HELD_MS = 200;
let timer = 0;

export function seekBy(ms: number, held = false) {
  const { track, progressMs, setProgressPreview, seek } = usePlayerStore.getState();
  if (!track?.durationMs) return;
  const to = Math.min(track.durationMs, Math.max(0, progressMs + ms));
  window.clearTimeout(timer);
  if (!held) {
    void seek(to);
    return;
  }
  setProgressPreview(to);
  timer = window.setTimeout(() => {
    // The next song may have started meanwhile
    if (usePlayerStore.getState().track?.id === track.id) void seek(to);
  }, HELD_MS);
}
