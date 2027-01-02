/** "Shave and a haircut": a knock that everyone knows, and can't leave without its "two bits". */

/** From tap to tap, in beats. */
const GAPS = [1, 0.5, 0.5, 1];
const BEATS = GAPS.reduce((sum, gap) => sum + gap, 0);
/** Each gap can be off by this much of a beat. Nobody knocks exactly. */
const MOST_OFF = 0.2;
/** Slower or faster than this, it's not that knock. In milliseconds. */
const LEAST_BEAT = 220;
const MOST_BEAT = 1100;
/** When the two bits come, in beats after the last tap. */
export const BITS = [2, 3] as const;

/** Listens to taps, one after another. Only the gaps between them count, so the tempo doesn't matter. */
export class KnockEar {
  private taps: number[] = [];

  /** How long one beat was, when this tap was the last one of the knock. */
  tap(at: number): number | null {
    this.taps = [...this.taps.slice(-GAPS.length), at];
    if (this.taps.length <= GAPS.length) return null;
    const beat = (at - this.taps[0]) / BEATS;
    if (beat < LEAST_BEAT || beat > MOST_BEAT) return null;
    if (GAPS.some((gap, i) => Math.abs((this.taps[i + 1] - this.taps[i]) / beat - gap) > MOST_OFF)) return null;
    this.taps = [];
    return beat;
  }
}

/** What can be knocked on. */
export type Door = "drums" | "pads";

const ear = new KnockEar();
const doors = new Map<Door, (beat: number | null) => void>();

/** Someone hit a drum or a pad. */
export const knocked = (door: Door, at = performance.now()) => doors.get(door)?.(ear.tap(at));

/** `heard` gets how long a beat was once the knock was there, or null for any other tap. */
export function atTheDoor(door: Door, heard: (beat: number | null) => void): () => void {
  doors.set(door, heard);
  return () => {
    if (doors.get(door) === heard) doors.delete(door);
  };
}
