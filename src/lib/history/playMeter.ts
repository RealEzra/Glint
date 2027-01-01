/** Listening for this long counts as a play. */
export const COUNTS_AFTER_MS = 20_000;
/** Longer gaps between looks mean the computer slept. Hidden windows are still looked at once a minute. */
const MAX_STEP_MS = 90_000;
/** Coming back to a paused song after this long is a new play. */
const NEW_PLAY_AFTER_MS = 30 * 60_000;
/** Saves the time of a running play this often. */
const SAVE_EVERY_MS = 15_000;
const END_SLACK_MS = 2_000;

export interface PlayState {
  /** Null while nothing is loaded. */
  trackId: string | null;
  isPlaying: boolean;
  positionMs: number;
  durationMs: number;
}

export interface MeteredPlay {
  trackId: string;
  startedAt: number;
  listenedMs: number;
}

/** Works out from the player's state what was played, and for how long. */
export class PlayMeter {
  private play: MeteredPlay | null = null;
  private savedMs = 0;
  private last: (PlayState & { at: number }) | null = null;
  private lastPlayingAt = 0;

  constructor(private save: (play: MeteredPlay) => void) {}

  look(state: PlayState, now: number) {
    const last = this.last;
    this.last = { ...state, at: now };

    const elapsed = last?.isPlaying ? Math.max(0, now - last.at) : 0;
    if (this.play && elapsed > 0 && elapsed <= MAX_STEP_MS) {
      this.play.listenedMs += elapsed;
      this.lastPlayingAt = now;
    }

    // Players often report nothing for a moment between songs, or while reconnecting
    if (state.trackId) {
      const sameTrack = this.play?.trackId === state.trackId;
      const restarted =
        sameTrack && last?.trackId === state.trackId && last.isPlaying && last.durationMs > 0 &&
        state.positionMs < last.positionMs &&
        last.positionMs + elapsed >= last.durationMs - END_SLACK_MS;
      const returned = sameTrack && state.isPlaying && !last?.isPlaying && now - this.lastPlayingAt > NEW_PLAY_AFTER_MS;
      if (!sameTrack || restarted || returned) {
        this.flush();
        this.play = null;
        // Songs that were only loaded, not played, don't start a play
        if (state.isPlaying) {
          this.play = { trackId: state.trackId, startedAt: now, listenedMs: 0 };
          this.savedMs = 0;
          this.lastPlayingAt = now;
        }
      }
    }

    if (!this.play) return;
    const due = this.savedMs === 0 ? this.play.listenedMs >= COUNTS_AFTER_MS : this.play.listenedMs - this.savedMs >= SAVE_EVERY_MS;
    if (due || !state.isPlaying) this.flush();
  }

  /** Forgets what was heard until now. A song that goes on is a new play from here. */
  restart() {
    this.play = null;
    this.savedMs = 0;
    // So the next look sees the song as one that just began
    if (this.last) this.last = { ...this.last, isPlaying: false };
  }

  /** Saves the running play if it counts and has grown since the last save. */
  flush() {
    if (!this.play || this.play.listenedMs < COUNTS_AFTER_MS || this.play.listenedMs === this.savedMs) return;
    this.savedMs = this.play.listenedMs;
    this.save({ ...this.play, listenedMs: Math.round(this.play.listenedMs) });
  }
}
