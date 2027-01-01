import { useEffect, useState } from "react";
import { coverReady } from "@/lib/coverReady";
import { type CompanionTrack, usePlayerStore } from "@/store/playerStore";

/** How long the last song stays up while the new cover loads. */
const MAX_WAIT_MS = 350;

/**
 * The song to show in big players. It changes once its cover can be drawn, so the cover, title and background
 * change together. Skipping quickly goes straight to the last song.
 */
export function useShownTrack(): CompanionTrack | null {
  const track = usePlayerStore((s) => s.track);
  const [shown, setShown] = useState(track);
  const id = track?.id;
  const coverUrl = track?.coverUrl;

  useEffect(() => {
    const show = () => setShown(usePlayerStore.getState().track);
    if (!coverUrl) return show();
    let current = true;
    const showIfCurrent = () => current && show();
    const timer = window.setTimeout(showIfCurrent, MAX_WAIT_MS);
    void coverReady(coverUrl).then(showIfCurrent);
    return () => {
      current = false;
      window.clearTimeout(timer);
    };
  }, [id, coverUrl]);

  return shown?.id === id ? track : shown;
}
