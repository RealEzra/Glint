import { useEffect, useState } from "react";
import { usePlayerStore } from "@/store/playerStore";

/** Pauses the music for a game or a listen, and lets it go on afterwards, unless someone played or changed something meanwhile. */
export class QuietMusic {
  private watching: (() => void) | null = null;

  pause() {
    const { isPlaying, track, togglePlay } = usePlayerStore.getState();
    if (!isPlaying) return;
    this.forget();
    void togglePlay();
    const song = track?.id;
    this.watching = usePlayerStore.subscribe((s) => (s.isPlaying || s.track?.id !== song) && this.forget());
  }

  goOn() {
    if (!this.watching) return;
    this.forget();
    void usePlayerStore.getState().togglePlay();
  }

  /** What was paused stays paused, for example because something else starts now. */
  forget() {
    this.watching?.();
    this.watching = null;
  }
}

/** One for a dialog. The music goes on when the dialog closes. */
export function useQuietMusic(): QuietMusic {
  const [quiet] = useState(() => new QuietMusic());
  useEffect(() => () => quiet.goOn(), [quiet]);
  return quiet;
}
