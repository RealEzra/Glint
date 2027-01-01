/** What the music is doing right now. Everything goes from 0 to 1. */
export interface Pulse {
  /** Jumps to 1 on a beat and falls until the next. */
  beat: number;
  /** How loud it is, without flicker. */
  energy: number;
  /** Near 0 in the quiet parts of a song and near 1 in its big ones. Changes over seconds. */
  mood: number;
}

export const STILL: Pulse = { beat: 0, energy: 0, mood: 0 };

/** How far a value moves towards another in `dt` when it takes about `over` ms. */
const part = (dt: number, over: number) => 1 - Math.exp(-dt / over);

export class PulseTracker {
  private at = 0;
  private floor = 0;
  private hit = 0;
  private energy = 0;
  private slow = 0;
  private usual = 0;
  private spread = 0;
  private heardMs = 0;

  /** `phase` is how far it is to the next beat, or null without a steady one. */
  add({ bass, energy }: { bass: number; energy: number }, at: number, phase: number | null): Pulse {
    const dt = this.at ? Math.min(200, Math.max(1, at - this.at)) : 33;
    this.at = at;

    // Without a steady beat, sudden bass counts as one
    const rise = Math.max(0, bass - this.floor);
    this.floor += (bass - this.floor) * part(dt, bass > this.floor ? 180 : 320);
    this.hit = Math.max(this.hit * Math.exp(-dt / 170), Math.min(1, rise * 2.4));
    const beat = phase === null ? this.hit : (1 - phase) ** 3 * Math.min(1, bass * 1.8);

    this.energy += (energy - this.energy) * part(dt, energy > this.energy ? 70 : 260);
    // Compared with the rest of the song, so the volume and how loud a song is mastered don't matter
    if (energy > 0.01) {
      this.heardMs += dt;
      this.slow += (energy - this.slow) * part(dt, 1400);
      const learn = part(dt, Math.min(25_000, 2000 + this.heardMs));
      this.usual += (energy - this.usual) * learn;
      this.spread += (Math.abs(this.slow - this.usual) - this.spread) * learn;
    } else {
      this.slow *= Math.exp(-dt / 900);
    }
    const settled = Math.min(1, this.heardMs / 6000);
    const above = (this.slow - this.usual) / Math.max(0.04, this.spread * 2.5);
    const mood = energy > 0.01 || this.slow > 0.02 ? 0.5 + 0.5 * Math.tanh(above) * settled : 0;
    return { beat, energy: this.energy, mood };
  }

  reset() {
    Object.assign(this, new PulseTracker());
  }
}
