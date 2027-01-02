import { useEffect, useState } from "react";
import { usePlayerStore } from "@/store/playerStore";

/** Between two songs there's a moment without one, and nothing should jump then. */
const WAIT_MS = 1500;

/** Whether Glint itself plays a song right now, to hide what's only useful with one. */
export function useSongPlays(): boolean {
  const plays = usePlayerStore((s) => s.localActive && s.isPlaying);
  const [shown, setShown] = useState(plays);
  useEffect(() => {
    if (plays) return setShown(true);
    const timer = window.setTimeout(() => setShown(false), WAIT_MS);
    return () => window.clearTimeout(timer);
  }, [plays]);
  return plays || shown;
}
