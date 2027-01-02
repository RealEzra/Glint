/** Long enough to hear no click, and too short to notice a wait. */
export const SOFT_MS = 80;
const STEP_MS = 10;

/** Takes the edge off pausing and playing. `level` is multiplied with the volume, which itself never changes. */
export class SoftSwitch {
  level = 1;
  private timer: ReturnType<typeof setInterval> | undefined;
  private apply: () => void;

  constructor(apply: () => void) {
    this.apply = apply;
  }

  /** Goes from one level to another, and then does what comes after. */
  go(from: number, to: number, then?: () => void) {
    clearInterval(this.timer);
    this.level = from;
    this.apply();
    const startedAt = performance.now();
    this.timer = setInterval(() => {
      const part = Math.min(1, (performance.now() - startedAt) / SOFT_MS);
      this.level = from + (to - from) * part;
      this.apply();
      if (part < 1) return;
      clearInterval(this.timer);
      then?.();
    }, STEP_MS);
  }

  /** Back to the full volume at once. What was to come after doesn't happen anymore. */
  stop() {
    clearInterval(this.timer);
    if (this.level === 1) return;
    this.level = 1;
    this.apply();
  }
}
