interface VolumeHoldDeps {
  /** Returns false when Soloist is not connected. */
  send: (command: string, extra?: Record<string, unknown>) => boolean;
  /** Persists the volume to restore, so a crash or lost connection cannot leave Spotify silent. */
  save: (volume: number | null) => void;
  load: () => number | null;
  retryMs?: number;
}

const MAX_TRIES = 8;
/** Spotify can round the volume slightly. */
const TOLERANCE = 2;

/** Silences Spotify for a moment, then restores the volume and checks that it really came back. */
export class VolumeHold {
  private state: "idle" | "held" | "restoring" = "idle";
  private target = 0;
  private reported: number | null = null;
  private tries = 0;
  private timer: ReturnType<typeof setTimeout> | null = null;
  private deps: VolumeHoldDeps;

  constructor(deps: VolumeHoldDeps) {
    this.deps = deps;
  }

  hold(currentVolume: number) {
    // While restoring, the reported volume may still be 0, so keep the earlier target
    if (this.state === "idle") this.target = currentVolume;
    this.stopTimer();
    this.state = "held";
    this.deps.save(this.target);
    this.deps.send("set_volume", { volume: 0 });
  }

  release() {
    if (this.state === "held") this.startRestoring();
  }

  /** Call after connecting, to finish a restore that was interrupted. */
  resume() {
    const saved = this.deps.load();
    if (saved === null || this.state === "held") return;
    this.target = saved;
    this.startRestoring();
  }

  /** The user picked a new volume. Returns true if it will be applied when sound returns. */
  setVolume(volume: number): boolean {
    if (this.state === "idle") return false;
    this.target = volume;
    this.deps.save(volume);
    return this.state === "held";
  }

  /** Soloist reported a volume. Returns true if it is a side effect of muting and should be ignored. */
  handleReport(volume: number): boolean {
    if (this.state === "idle") return false;
    this.reported = volume;
    return this.state === "held" || !this.isRestored();
  }

  private isRestored() {
    return this.reported !== null && Math.abs(this.reported - this.target) <= TOLERANCE;
  }

  private startRestoring() {
    this.stopTimer();
    this.state = "restoring";
    this.reported = null;
    this.tries = 0;
    this.attempt();
  }

  private attempt() {
    // Not connected: stay idle with the volume saved, and resume() finishes the job
    if (!this.deps.send("set_volume", { volume: this.target })) {
      this.state = "idle";
      return;
    }
    this.tries++;
    this.deps.send("get_state");
    this.timer = setTimeout(() => {
      // Check at least twice, because a late report of the muted volume can follow a good one
      if (this.isRestored() && this.tries >= 2) this.finish(true);
      else if (this.tries >= MAX_TRIES) this.finish(this.reported !== 0);
      else this.attempt();
    }, this.deps.retryMs ?? 600);
  }

  private finish(forget: boolean) {
    this.stopTimer();
    this.state = "idle";
    if (forget) this.deps.save(null);
  }

  private stopTimer() {
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
  }
}
