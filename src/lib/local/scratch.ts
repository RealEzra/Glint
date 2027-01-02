import { playThrough } from "@/lib/local/outlets";

/** Sent on the window while someone moves the record by hand. Songs that Glint plays follow it. */
export const SCRATCH_EVENT = "glint:scratch";

export interface ScratchDetail {
  /** 1 is how fast the record turns by itself, less than 0 is backwards. Null when it's let go. */
  speed: number | null;
}

/** How far a record at 33⅓ turns in a second, in degrees. */
export const DEGREES_PER_SECOND = 200;

/** The shortest way from one angle to another, in degrees from -180 to 180. */
export const turned = (from: number, to: number) => ((((to - from + 180) % 360) + 360) % 360) - 180;

/** The song's position after the record was turned by hand, in milliseconds. */
export const scratchedTo = (fromMs: number, degrees: number, durationMs: number) =>
  Math.max(0, Math.min(durationMs, fromMs + (degrees / DEGREES_PER_SECOND) * 1000));

const REST_MS = 600;
/** For `setNeedle`, while the song itself is heard under the hand. */
export const QUIET_NEEDLE = 0.12;

/** The needle rubbing in the groove: noise that gets higher and louder the faster the record moves. */
class ScratchSound {
  private context = new AudioContext({ latencyHint: "interactive" });
  private tone = new BiquadFilterNode(this.context, { type: "bandpass", frequency: 400, Q: 1.4 });
  private volume = new GainNode(this.context, { gain: 0 });
  private timer = 0;

  constructor() {
    const { context } = this;
    playThrough(context);
    const buffer = context.createBuffer(1, context.sampleRate * 2, context.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;
    const noise = new AudioBufferSourceNode(context, { buffer, loop: true });
    noise.connect(this.tone).connect(this.volume).connect(context.destination);
    noise.start();
  }

  move(speed: number, loudness: number) {
    window.clearTimeout(this.timer);
    void this.context.resume().catch(() => {});
    const fast = Math.min(1, Math.abs(speed) / 5);
    const now = this.context.currentTime;
    // Backwards sounds a little higher
    this.tone.frequency.setTargetAtTime(350 + fast ** 0.7 * (speed < 0 ? 3000 : 2400), now, 0.015);
    this.volume.gain.setTargetAtTime(fast ** 0.8 * 0.35 * loudness, now, 0.015);
  }

  end() {
    window.clearTimeout(this.timer);
    this.volume.gain.setTargetAtTime(0, this.context.currentTime, 0.03);
    // Lets go of the speakers
    this.timer = window.setTimeout(() => void this.context.suspend().catch(() => {}), REST_MS);
  }
}

let sound: ScratchSound | null = null;

/** Tells the player how fast the record moves, and makes the sound of it. `loudness` is from 0 to 1. */
export function scratch(speed: number | null, loudness: number) {
  window.dispatchEvent(new CustomEvent<ScratchDetail>(SCRATCH_EVENT, { detail: { speed } }));
  scratchSound(speed, loudness);
}

let needle = 1;
/** How loud the needle itself is, from 0 to 1. Less when the song can be heard under the hand. */
export const setNeedle = (level: number) => void (needle = level);

/** Only the sound of the needle. */
export function scratchSound(speed: number | null, loudness: number) {
  try {
    // It can also be paused with a hand on the record
    if (speed === null || loudness <= 0) return sound?.end();
    (sound ??= new ScratchSound()).move(speed, loudness * needle);
  } catch {
    // Without Web Audio it's silent
  }
}
