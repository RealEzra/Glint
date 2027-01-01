const GRAIN_SECONDS = 0.1;
const FADE_SECONDS = 0.05;
/** How long each delay is heard for. After that it's silent for as long as a fade, and then starts over. */
const HEARD_SECONDS = GRAIN_SECONDS + FADE_SECONDS;
/** The delays have to fill up before they're heard. An octave up needs the most. */
const LEAD_SECONDS = HEARD_SECONDS + 0.05;
/** Sound is made some time ahead, so what should happen at an exact moment has to be planned this early. */
const PLAN_SECONDS = 0.06;
const EASE_SECONDS = 0.02;

/**
 * Changes the pitch without changing the speed. Two delays keep getting shorter or longer, which raises or lowers
 * the pitch, and take turns so their jumps back can't be heard. It works all the time, so it's only made while it's
 * needed, and `stop` ends it for good.
 */
export class PitchShifter {
  readonly input: GainNode;
  /** Fades in by itself from `startsAt` on. */
  readonly output: GainNode;
  readonly startsAt: number;
  /** How much later the sound comes out, in seconds. It keeps changing, so this is the average. */
  delay = 0;
  private context: BaseAudioContext;
  private period: number;
  private halfSteps = 0;
  private loops: AudioBufferSourceNode[] = [];
  private depths: { up: AudioParam; down: AudioParam; offset: number }[] = [];

  constructor(context: BaseAudioContext, halfSteps: number) {
    this.context = context;
    this.input = context.createGain();
    this.output = context.createGain();
    this.output.gain.value = 0;
    this.startsAt = context.currentTime + LEAD_SECONDS;
    this.output.gain.setTargetAtTime(1, this.startsAt, EASE_SECONDS);
    const length = Math.round(context.sampleRate * GRAIN_SECONDS * 2);
    this.period = length / context.sampleRate;
    const loop = (value: (part: number) => number, offset: number) => {
      const buffer = context.createBuffer(1, length, context.sampleRate);
      const data = buffer.getChannelData(0);
      for (let i = 0; i < length; i++) data[i] = value((i / length + offset) % 1);
      const source = context.createBufferSource();
      source.buffer = buffer;
      source.loop = true;
      source.start(this.startsAt);
      this.loops.push(source);
      return source;
    };
    const fade = FADE_SECONDS / (GRAIN_SECONDS * 2);
    for (const offset of [0, 0.5]) {
      const delay = context.createDelay(1);
      delay.delayTime.value = 0;
      const window = context.createGain();
      window.gain.value = 0;
      // Each delay is heard for half of the time, plus the fades
      loop((part) => {
        const edge = Math.min(part, 0.5 + fade - part) / fade;
        return edge <= 0 ? 0 : edge >= 1 ? 1 : Math.sin((edge * Math.PI) / 2);
      }, offset).connect(window.gain);
      const up = context.createGain();
      const down = context.createGain();
      up.gain.value = down.gain.value = 0;
      loop((part) => 1 - Math.min(1, part / (0.5 + fade)), offset).connect(up).connect(delay.delayTime);
      loop((part) => Math.min(1, part / (0.5 + fade)), offset).connect(down).connect(delay.delayTime);
      this.input.connect(delay).connect(window).connect(this.output);
      this.depths.push({ up: up.gain, down: down.gain, offset });
    }
    this.set(halfSteps);
  }

  set(halfSteps: number) {
    if (halfSteps === this.halfSteps) return;
    const isFirst = this.halfSteps === 0;
    this.halfSteps = halfSteps;
    // The delay has to change this many seconds in each second
    const rate = 2 ** (halfSteps / 12) - 1;
    const depth = Math.abs(rate) * HEARD_SECONDS;
    this.delay = depth / 2;
    for (const { up, down, offset } of this.depths) {
      for (const [param, value] of [[up, rate > 0 ? depth : 0], [down, rate < 0 ? depth : 0]] as const) {
        if (isFirst) param.value = value;
        else {
          // A delay that jumps while it's heard would click
          const at = this.silentAt(offset);
          param.cancelScheduledValues(at);
          param.setValueAtTime(value, at);
        }
      }
    }
  }

  /** The next time that a delay is in the middle of its silence. */
  private silentAt(offset: number): number {
    const first = this.startsAt + (1 - FADE_SECONDS / 2 / (GRAIN_SECONDS * 2) - offset) * this.period;
    const soon = this.context.currentTime + PLAN_SECONDS;
    return first + Math.max(0, Math.ceil((soon - first) / this.period)) * this.period;
  }

  /** Fades out, then lets go of everything. After `onStopped`, whatever goes into it can be disconnected. */
  stop(onStopped: () => void) {
    const { currentTime } = this.context;
    this.output.gain.cancelScheduledValues(currentTime);
    this.output.gain.setTargetAtTime(0, currentTime, EASE_SECONDS);
    for (const loop of this.loops) loop.stop(Math.max(currentTime, this.startsAt) + EASE_SECONDS * 12);
    this.loops[0].onended = () => {
      this.input.disconnect();
      this.output.disconnect();
      onStopped();
    };
  }
}
