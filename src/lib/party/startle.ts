/** When somebody makes the pets jump: from quiet to very loud in one move. */

const QUIET = 30;
const LOUD = 80;
/** A hand on the volume takes no longer for one move. */
const MOVE_MS = 900;
/** Rabbits that are startled all the time are only unhappy. */
const REST_MS = 10 * 60_000;

/** Frozen ones listen at least this long, and wait no longer than this for a beat. */
export const FREEZE_MS = 1100;
export const NO_BEAT_MS = 2600;
export const THUMP_MS = 1300;

/** Hears each new volume, from 0 to 100, and says when it was too much. */
export class LoudWatch {
  private quietAt = -Infinity;
  private startledAt = -Infinity;
  private last = 100;

  add(volume: number, at: number): boolean {
    // It was quiet until this move began, however long that was
    if (this.last <= QUIET) this.quietAt = at;
    this.last = volume;
    if (volume < LOUD || at - this.quietAt > MOVE_MS || at - this.startledAt < REST_MS) return false;
    this.startledAt = at;
    this.quietAt = -Infinity;
    return true;
  }
}
