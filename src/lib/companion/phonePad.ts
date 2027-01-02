import type { Hands, PadAnswer } from "@/lib/companion/protocol";

/** At most this often, which is about as fine as anyone can hear. */
export const SEND_MS = 50;
/** While something is held, the computer hears it this often. It lets go by itself after a second without news. */
export const HOLD_MS = 300;
/** How often an untouched page looks at what it can play with. */
export const LOOK_MS = 2000;
const CUTTING_MS = 400;
const AGAIN_MS = 250;
/** One missed answer is common on Wi-Fi. */
const MISSES_UNTIL_LOST = 3;

const EMPTY: Hands = { touch: null, build: false, pad: null };

/** The computer took the permission back, or doesn't know this phone anymore. */
export class NotAllowed extends Error {}

interface Ends {
  send: (hands: Hands) => Promise<PadAnswer>;
  onAnswer: (answer: PadAnswer) => void;
  onLost: (lost: boolean) => void;
  onNotAllowed: () => void;
}

/**
 * Tells the computer what the fingers hold. Only one message is on its way at a time, so none can overtake another, and
 * the next one always has the newest state instead of everything in between.
 */
export class HandsSender {
  private hands = EMPTY;
  /** Something changed that wasn't sent yet. */
  private fresh = true;
  private sending = false;
  private stopped = false;
  private sentAt = -Infinity;
  private misses = 0;
  private cutting = false;
  private timer: ReturnType<typeof setTimeout> | undefined;
  /** Later than every tap of this phone before, also after the page was opened again. */
  private taps = Math.floor((Date.now() - 1_700_000_000_000) / 100);
  private readonly ends: Ends;

  constructor(ends: Ends) {
    this.ends = ends;
    this.plan();
  }

  touch(touch: Hands["touch"]) {
    const { touch: old } = this.hands;
    if (touch?.x === old?.x && touch?.y === old?.y) return;
    this.change({ touch });
  }

  build(build: boolean) {
    if (build !== this.hands.build) this.change({ build });
  }

  loop(loop: boolean) {
    if (loop !== this.hands.loop) this.change({ loop });
  }

  press(pad: number) {
    this.change({ pad: { pad, tap: ++this.taps, down: true } });
  }

  lift(pad: number) {
    // Another pad was pressed since
    if (this.hands.pad?.pad === pad && this.hands.pad.down) this.change({ pad: { ...this.hands.pad, down: false } });
  }

  letGo() {
    const { touch, build, loop, pad } = this.hands;
    if (touch || build || loop || pad?.down) this.change({ touch: null, build: false, ...(loop && { loop: false }), pad: pad && { ...pad, down: false } });
  }

  /** The computer said something outside of this, like after cutting the pads. */
  heard(answer: PadAnswer) {
    this.cutting = answer.cutting;
    this.ends.onAnswer(answer);
    this.plan();
  }

  /** The page closes. What's held is let go right away, without waiting for what's still on its way. */
  stop() {
    if (this.stopped) return;
    this.stopped = true;
    clearTimeout(this.timer);
    const { touch, build, loop, pad } = this.hands;
    if (touch || build || loop || pad || this.sending) void this.ends.send(EMPTY).catch(() => {});
  }

  private change(patch: Partial<Hands>) {
    this.hands = { ...this.hands, ...patch };
    this.fresh = true;
    this.plan();
  }

  private plan() {
    if (this.sending || this.stopped) return;
    clearTimeout(this.timer);
    const { touch, build, loop, pad } = this.hands;
    const gap = this.misses > 0 ? AGAIN_MS : this.fresh ? SEND_MS : touch || build || loop || pad ? HOLD_MS : this.cutting ? CUTTING_MS : LOOK_MS;
    this.timer = setTimeout(() => void this.send(), Math.max(0, this.sentAt + gap - performance.now()));
  }

  private async send() {
    const { hands } = this;
    this.sending = true;
    this.fresh = false;
    this.sentAt = performance.now();
    try {
      const answer = await this.ends.send(hands);
      this.misses = 0;
      if (this.stopped) return;
      // The computer knows that this tap is over, so it isn't told again
      if (hands.pad && !hands.pad.down && this.hands.pad === hands.pad) this.hands = { ...this.hands, pad: null };
      this.cutting = answer.cutting;
      this.ends.onLost(false);
      this.ends.onAnswer(answer);
    } catch (e) {
      if (this.stopped) return;
      if (e instanceof NotAllowed) {
        this.stopped = true;
        return this.ends.onNotAllowed();
      }
      this.fresh = true;
      if (++this.misses >= MISSES_UNTIL_LOST) this.ends.onLost(true);
    } finally {
      this.sending = false;
      this.plan();
    }
  }
}
