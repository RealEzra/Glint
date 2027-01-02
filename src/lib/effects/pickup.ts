/** Hardware knobs rarely stand where the one on the screen does. They take over once they've been turned to it, so nothing jumps. */

/** Closer than this counts as there. */
const NEAR = 0.025;

export class Pickup<Name extends string> {
  private knobs = new Map<Name, { at: number; /** Where it left the value, if it's the one that moves it. */ set: number | null }>();

  /** `part` is where the hardware is now, and `now` where the value is, both from 0 to 1. Returns whether the value follows. */
  turn(name: Name, part: number, now: number): boolean {
    const before = this.knobs.get(name);
    // Something else moved it since then, such as another sound
    const has = before !== undefined && before.set !== null && Math.abs(before.set - now) <= NEAR;
    const passed = before !== undefined && (before.at - now) * (part - now) <= 0;
    const follows = has || passed || Math.abs(part - now) <= NEAR;
    this.knobs.set(name, { at: part, set: follows ? part : null });
    return follows;
  }

  forget() {
    this.knobs.clear();
  }
}
