/** The hall in which 4′33″ is played. Whoever moves is heard by everybody. */

export type Stir = "throat" | "program" | "chair";
const STIRS: readonly Stir[] = ["throat", "program", "chair"];

/** Everybody is still finding their seat, and whoever pressed play has a hand on the mouse. */
export const SEATED_MS = 6000;
/** One person at a time. */
const APART_MS = 5000;
/** Later than this, somebody came in during the piece. */
const LATE_MS = 5000;
/** One movement alone is shorter, and nobody claps between movements. */
const WHOLE_MS = 200_000;
/** A nudged desk moves the mouse a little too. */
const NUDGE = 14;

export class Hall {
  private heard = 0;
  private last = -Infinity;
  private moved = 0;
  private movedAt = -Infinity;
  private still = true;

  /** `at` is when it began, or went on, and `positionMs` where in the piece that was. */
  constructor(private readonly at: number, private readonly positionMs: number) {}

  /** What is heard when somebody stirs now. Each of them only once. */
  stir(now: number): Stir | null {
    if (now - this.at < SEATED_MS) return null;
    this.still = false;
    if (now - this.last < APART_MS || this.heard === STIRS.length) return null;
    this.last = now;
    return STIRS[this.heard++];
  }

  /** The mouse moved by so many pixels. */
  move(pixels: number, now: number): Stir | null {
    this.moved = now - this.movedAt > 1000 ? pixels : this.moved + pixels;
    this.movedAt = now;
    return this.moved < NUDGE ? null : this.stir(now);
  }

  /** Whether somebody sat through all of it without moving. Skipping ahead isn't sitting through it. */
  applauds(now: number, durationMs: number, speed = 1): boolean {
    return this.still && durationMs >= WHOLE_MS && this.positionMs < LATE_MS && (now - this.at) * speed >= (durationMs - this.positionMs) * 0.95;
  }
}
