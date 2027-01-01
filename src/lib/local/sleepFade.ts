/** The music gets quieter for this long before the sleep timer stops it. */
export const SLEEP_FADE_MS = 10_000;
/** At the end of a song there's less to cover, and most songs already get quieter by themselves. */
export const SONG_END_FADE_MS = 3000;
/** Stops this long before the end, so the next song can't start. */
const SONG_END_MS = 1500;
const STEP_MS = 40;

interface SleepTimer {
  sleepEndsAt: number | null;
  sleepEndOfTrack: boolean;
}

/** How long until the sleep timer stops the music, and how much of that it fades. Null when it's off. */
export function sleepLeft(
  { sleepEndsAt, sleepEndOfTrack }: SleepTimer,
  song: { positionMs: number; durationMs: number; speed: number } | null,
  now: number
): { leftMs: number; fadeMs: number } | null {
  if (sleepEndsAt) return { leftMs: sleepEndsAt - now, fadeMs: SLEEP_FADE_MS };
  // Streams have no length, so they have no end to wait for
  if (!sleepEndOfTrack || !song || song.durationMs <= 0) return null;
  return { leftMs: (song.durationMs - song.positionMs) / song.speed - SONG_END_MS, fadeMs: SONG_END_FADE_MS };
}

/** Turns the volume down bit by bit. `level` is multiplied with the volume, which itself never changes. */
export class FadeOut {
  level = 1;
  private timer: ReturnType<typeof setInterval> | undefined;
  private onStop: (() => void) | null = null;
  private apply: () => void;

  constructor(apply: () => void) {
    this.apply = apply;
  }

  /** Reaches silence after `ms` and stays there until `end` or `stop`. Does nothing while already fading. */
  start(ms: number, onStop: () => void) {
    if (this.onStop) return;
    this.onStop = onStop;
    const startedAt = performance.now();
    this.timer = setInterval(() => {
      const left = Math.max(0, 1 - (performance.now() - startedAt) / ms);
      // Ears hear an even fade when it slows down toward the end
      this.level = left * left;
      this.apply();
      if (left === 0) clearInterval(this.timer);
    }, STEP_MS);
  }

  /** Brings the volume back. */
  end() {
    if (!this.onStop) return;
    this.onStop = null;
    clearInterval(this.timer);
    this.level = 1;
    this.apply();
  }

  /** Someone paused or played, so the volume comes back and the timer is told. */
  stop() {
    const told = this.onStop;
    this.end();
    told?.();
  }
}
