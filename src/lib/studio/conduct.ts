/** Conducting: waving or tapping sets how fast and how loud the song goes. Times are passed in, so all of this can be tested. */

/** Slower or faster than this, songs fall apart. */
export const SLOWEST = 0.7;
export const FASTEST = 1.4;
/** A beat is where the hand turns from down to up. Smaller moves are only a shaky hand. */
const LEAST_DOWN = 18;
const LEAST_UP = 5;
/** Longer ago than this, someone stopped. */
const PAUSE_MS = 2200;
/** As fast as a hand can go. */
const LEAST_GAP_MS = 180;
const GAPS = 4;
/** Seconds until most of a change is there. */
const FOLLOWS = 0.3;
const LETS_GO = 0.9;
/** How much of being early or late is caught up with in one beat, and the most of it. */
const CATCH_UP = 0.25;
const MOST_CATCH_UP = 0.08;
/** Small moves are quiet, but never silent. */
const SOFTEST = 0.35;
const SMALL = 30;
const LARGE = 170;

const clamp = (v: number, min: number, max: number) => Math.min(max, Math.max(min, v));

/** Finds the beats in how a hand moves up and down. */
export class Hand {
  private top: number | null = null;
  private bottom = 0;
  private bottomAt = 0;

  /** `y` grows downwards, in pixels. Returns the beat it just made, and how large it was. */
  move(y: number, at: number): { at: number; size: number } | null {
    if (this.top === null) {
      this.top = this.bottom = y;
      this.bottomAt = at;
      return null;
    }
    if (y > this.bottom) {
      this.bottom = y;
      this.bottomAt = at;
      return null;
    }
    const size = this.bottom - this.top;
    if (size >= LEAST_DOWN && this.bottom - y >= LEAST_UP) {
      const beat = { at: this.bottomAt, size };
      this.top = this.bottom = y;
      return beat;
    }
    if (y < this.top) this.top = this.bottom = y;
    return null;
  }

  lift() {
    this.top = null;
  }
}

/** The song's speed for a tempo that someone beats. Every second beat, or two in one, is the same tempo. */
export function speedFor(wanted: number, songBpm: number): number {
  let speed = wanted / songBpm;
  while (speed > Math.SQRT2) speed /= 2;
  while (speed < Math.SQRT1_2) speed *= 2;
  return clamp(speed, SLOWEST, FASTEST);
}

export class Conductor {
  /** What the song does now. */
  speed = 1;
  level = 1;
  /** What was beaten, or null before there are enough beats. */
  bpm: number | null = null;
  private target = 1;
  private loud = 1;
  private nudge = 0;
  private beats: number[] = [];
  /** For songs whose tempo nobody knows: the first one that was beaten is the normal one. */
  private usual: number | null = null;

  /** `off` is how far the song was past its own beat then, from -0.5 to 0.5, or null when that isn't known. */
  beat(at: number, size: number | null, songBpm: number | null, off: number | null) {
    const last = this.beats[this.beats.length - 1];
    if (last !== undefined && at - last < LEAST_GAP_MS) return;
    if (last !== undefined && at - last > PAUSE_MS) this.beats = [];
    this.beats = [...this.beats.slice(-GAPS), at];
    if (size !== null) this.loud = clamp(SOFTEST + ((size - SMALL) / (LARGE - SMALL)) * (1 - SOFTEST), SOFTEST, 1);
    const count = this.beats.length - 1;
    // One gap alone could be anything
    if (count < 2) return;
    this.bpm = 60_000 / ((this.beats[count] - this.beats[0]) / count);
    if (!songBpm) this.usual ??= this.bpm;
    this.target = speedFor(this.bpm, songBpm ?? this.usual!);
    this.nudge = off === null ? 0 : clamp(-off * CATCH_UP, -MOST_CATCH_UP, MOST_CATCH_UP);
  }

  /** Whether someone conducts at this moment. */
  isActive(now: number): boolean {
    const last = this.beats[this.beats.length - 1];
    return last !== undefined && now - last <= PAUSE_MS;
  }

  /** Moves the song towards what was beaten, or back to normal when nobody does anymore. */
  tick(now: number, seconds: number) {
    const active = this.isActive(now);
    if (!active) {
      this.bpm = null;
      this.target = this.loud = 1;
      this.nudge = 0;
    }
    const part = 1 - Math.exp(-seconds / (active ? FOLLOWS : LETS_GO));
    this.speed += (clamp(this.target + this.nudge, SLOWEST, FASTEST) - this.speed) * part;
    this.level += (this.loud - this.level) * part;
    if (!active && Math.abs(this.speed - 1) < 0.004 && Math.abs(this.level - 1) < 0.01) this.speed = this.level = 1;
  }

  /** Another song has another tempo. */
  forget() {
    this.beats = [];
    this.usual = null;
  }
}

const MARKS = ["pp", "p", "mp", "mf", "f", "ff"] as const;
/** How loud that is in sheet music. */
export const markFor = (level: number): string => MARKS[clamp(Math.floor(((level - SOFTEST) / (1 - SOFTEST)) * MARKS.length), 0, MARKS.length - 1)];
