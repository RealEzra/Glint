/** The tension is highest after this many beats, and stays there until someone lets go. */
export const BUILD_BEATS = 8;
/** Letting go before that only takes everything back. */
export const SHORTEST_BEATS = 1;

/** From then on, the last beat repeats, in shorter and shorter pieces. A shorter build-up has the same end and begins later. */
const REPEATS = [
  { from: 2, beats: 1 },
  { from: 4, beats: 1 / 2 },
  { from: 6, beats: 1 / 4 },
  { from: 7, beats: 1 / 8 },
] as const;

const TOP_HIGH_PASS = 1400;
const LOWEST_HIGH_PASS = 20;
const FAINTEST = 0.001;
const HISS = 0.07;
const MAX_LOOP_SECONDS = 2;
/** Too short to hear, but long enough not to click. */
const EDGE = 0.004;
/** A drop closer than this waits for the beat after it. */
const SOONEST_DROP = 0.12;

export const BUILD_EVENT = "glint-build";

/** For everything that shows a build-up. `ms` is how long it takes to the top, or how long a beat is for the drop. */
export interface BuildDetail {
  phase: "up" | "drop" | "off";
  ms: number;
}

const repeatsFor = (length: number) => REPEATS.map(({ from, beats }) => ({ from: from - BUILD_BEATS + length, beats })).filter(({ from }) => from >= 1);

/** The controls after this many beats, when it takes `length` of them to the top. They get there in ramps of the same shape. */
export function tensionAt(beats: number, length = BUILD_BEATS): { highPass: number; level: number; hiss: number; repeat: number } {
  const up = Math.max(0, Math.min(1, beats / length));
  return {
    highPass: LOWEST_HIGH_PASS * (TOP_HIGH_PASS / LOWEST_HIGH_PASS) ** up,
    level: 1 - 0.2 * up,
    hiss: FAINTEST * (HISS / FAINTEST) ** up,
    // How much of a beat repeats, 0 for nothing
    repeat: repeatsFor(length).filter(({ from }) => beats >= from).pop()?.beats ?? 0,
  };
}

/** How many seconds after letting go the drop comes, with the next beat in `nextBeat` seconds. */
export const dropWait = (nextBeat: number, beat: number) => (nextBeat < SOONEST_DROP ? nextBeat + beat : nextBeat);

/** Takes away the bass, repeats shorter and shorter pieces and hisses, then lets everything back in at once. */
export class BuildUp {
  private context: BaseAudioContext;
  private dry: GainNode;
  private loopIn: GainNode;
  private delay: DelayNode;
  private feedback: GainNode;
  private loopOut: GainNode;
  /** The song goes either past the filters or through them. A filter that opens suddenly gets very loud. */
  private plain: GainNode;
  private filtered: GainNode;
  private filters: [BiquadFilterNode, BiquadFilterNode];
  private hiss: GainNode;
  private hissTone: BiquadFilterNode;
  private level: GainNode;
  private output: AudioNode;
  private noise: AudioBuffer;
  private playing: AudioScheduledSourceNode[] = [];
  private startedAt = 0;
  private beat = 0.5;
  private length = BUILD_BEATS;
  private loudness = 1;

  /** Goes between two connected nodes and stays there. Until it starts, the sound goes through unchanged. */
  constructor(context: BaseAudioContext, input: AudioNode, output: AudioNode) {
    this.context = context;
    this.output = output;
    const gain = (value = 1) => new GainNode(context, { gain: value });
    this.dry = gain();
    this.loopIn = gain();
    this.delay = new DelayNode(context, { maxDelayTime: MAX_LOOP_SECONDS });
    this.feedback = gain(0);
    this.loopOut = gain(0);
    const filter = (Q: number) => new BiquadFilterNode(context, { type: "highpass", frequency: LOWEST_HIGH_PASS, Q });
    this.filters = [filter(-3), filter(-3)];
    this.hiss = gain(0);
    this.hissTone = new BiquadFilterNode(context, { type: "bandpass", frequency: 900, Q: 0.8 });
    this.level = gain();
    this.plain = gain();
    this.filtered = gain(0);
    this.noise = whiteNoise(context);

    input.disconnect(output);
    const mixed = gain();
    input.connect(this.dry).connect(mixed);
    mixed.connect(this.plain).connect(this.level).connect(output);
    mixed.connect(this.filters[0]).connect(this.filters[1]).connect(this.filtered).connect(this.level);
    input.connect(this.loopIn).connect(this.delay);
    this.delay.connect(this.feedback).connect(this.delay);
    this.delay.connect(this.loopOut).connect(mixed);
    this.hissTone.connect(this.hiss).connect(this.level);
  }

  /** `beat` is in seconds, and `loudness` is how loud the song is, from 0 to 1. It starts in `wait` seconds, and takes `length` beats to the top. */
  start(beat: number, loudness: number, { wait = 0, length = BUILD_BEATS } = {}) {
    this.silence();
    const at = this.context.currentTime + Math.max(0.01, wait);
    this.length = length;
    this.startedAt = at;
    this.beat = beat;
    this.loudness = loudness;
    const from = tensionAt(0, length);
    const top = tensionAt(length, length);
    const topAt = at + length * beat;
    const repeats = repeatsFor(length);
    this.begin(at);
    fade(this.plain.gain, 1, 0, at);
    fade(this.filtered.gain, 0, 1, at);
    for (const { frequency } of this.filters) {
      frequency.setValueAtTime(from.highPass, at);
      frequency.exponentialRampToValueAtTime(top.highPass, topAt);
    }
    this.level.gain.setValueAtTime(from.level, at);
    this.level.gain.linearRampToValueAtTime(top.level, topAt);
    this.hiss.gain.setValueAtTime(from.hiss * loudness || 1e-5, at);
    this.hiss.gain.exponentialRampToValueAtTime(top.hiss * loudness || 1e-5, topAt);
    this.hissTone.frequency.setValueAtTime(900, at);
    this.hissTone.frequency.exponentialRampToValueAtTime(6500, topAt);
    this.play(new AudioBufferSourceNode(this.context, { buffer: this.noise, loop: true }), this.hissTone, at);

    this.delay.delayTime.setValueAtTime(this.loopSeconds(repeats[0].beats), at);
    repeats.forEach(({ from: after, beats }, i) => {
      const then = at + after * beat;
      const { gain } = this.loopOut;
      if (i === 0) {
        fade(this.dry.gain, 1, 0, then);
        fade(this.loopIn.gain, 1, 0, then);
        fade(this.feedback.gain, 0, 1, then);
        fade(gain, 0, 1, then);
        return;
      }
      // It jumps to another place in the sound, which would click. What goes around has the same short dip.
      fade(gain, 1, 0, then - EDGE);
      fade(gain, 0, 1, then);
      fade(this.feedback.gain, 1, 0, then - EDGE);
      fade(this.feedback.gain, 0, 1, then + this.lag);
      this.delay.delayTime.setValueAtTime(this.loopSeconds(beats), then);
    });
  }

  /** What goes around comes back this much later than the delay says, because browsers make sound in blocks. */
  private get lag(): number {
    return 128 / this.context.sampleRate;
  }

  private loopSeconds(beats: number): number {
    return Math.min(MAX_LOOP_SECONDS, beats * this.beat) - this.lag;
  }

  /** How many beats it has been going up. */
  get beats(): number {
    return Math.max(0, (this.context.currentTime - this.startedAt) / this.beat);
  }

  /** Everything comes back in `wait` seconds, after a very short silence. */
  drop(wait: number) {
    const { beat, loudness, context } = this;
    const at = context.currentTime + wait;
    const { level } = this.hold();
    const quietAt = at - Math.min(beat / 4, wait / 2);
    fade(this.level.gain, level, 0, quietAt);
    this.open(at);
    // A little room for the thump
    this.level.gain.setValueAtTime(0, at);
    this.level.gain.linearRampToValueAtTime(0.62, at + EDGE);
    this.level.gain.linearRampToValueAtTime(1, at + beat);
    if (loudness > 0) this.thump(at);
  }

  /** Back to the plain song, without a drop. */
  cancel() {
    this.silence();
    const now = this.context.currentTime;
    const { level } = this.hold();
    this.open(now + EDGE);
    fade(this.level.gain, level, 1, now + EDGE);
  }

  /** Stops where it is. */
  private hold() {
    const { currentTime: now } = this.context;
    const { beats } = this;
    const { highPass, level, hiss, repeat } = tensionAt(beats, this.length);
    const set = (param: AudioParam, value: number) => {
      param.cancelScheduledValues(now);
      param.setValueAtTime(value, now);
    };
    for (const { frequency } of this.filters) set(frequency, highPass);
    set(this.level.gain, level);
    set(this.hiss.gain, hiss * this.loudness);
    set(this.hissTone.frequency, 900 * (6500 / 900) ** Math.min(1, beats / this.length));
    const looping = repeat > 0 ? 1 : 0;
    set(this.plain.gain, 0);
    set(this.filtered.gain, 1);
    set(this.dry.gain, 1 - looping);
    set(this.loopIn.gain, 1 - looping);
    set(this.feedback.gain, looping);
    set(this.loopOut.gain, looping);
    if (looping) set(this.delay.delayTime, this.loopSeconds(repeat));
    return { level };
  }

  /** Lets the plain song through from `at` on. The level isn't changed. */
  private open(at: number) {
    for (const { gain } of [this.hiss, this.loopOut, this.feedback, this.filtered]) ease(gain, 0, at);
    for (const { gain } of [this.dry, this.loopIn, this.plain]) ease(gain, 1, at);
    this.playing.forEach((source) => source.stop(at + 0.05));
  }

  private begin(at: number) {
    for (const [param, value] of [[this.dry.gain, 1], [this.loopIn.gain, 1], [this.feedback.gain, 0], [this.loopOut.gain, 0], [this.plain.gain, 1], [this.filtered.gain, 0]] as const) {
      param.cancelScheduledValues(0);
      param.setValueAtTime(value, at);
    }
    for (const param of [this.level.gain, this.hiss.gain, this.hissTone.frequency, this.delay.delayTime, ...this.filters.map((f) => f.frequency)]) param.cancelScheduledValues(0);
  }

  /** A low boom and a cymbal, both quieter than the song. */
  private thump(at: number) {
    const { context, loudness } = this;
    const boom = new OscillatorNode(context, { frequency: 105 });
    boom.frequency.setValueAtTime(105, at);
    boom.frequency.exponentialRampToValueAtTime(38, at + 0.22);
    const splash = new AudioBufferSourceNode(context, { buffer: this.noise, loop: true });
    const bright = new BiquadFilterNode(context, { type: "highpass", frequency: 5000 });
    for (const [source, into, volume, seconds] of [[boom, null, 0.34, 0.8], [splash, bright, 0.075, 1.5]] as const) {
      const gain = new GainNode(context, { gain: 0 });
      gain.gain.setValueAtTime(volume * loudness, at);
      gain.gain.exponentialRampToValueAtTime(FAINTEST * loudness, at + seconds);
      if (into) into.connect(gain);
      gain.connect(this.output);
      this.play(source, into ?? gain, at, seconds);
      source.addEventListener("ended", () => gain.disconnect());
    }
  }

  private play(source: AudioScheduledSourceNode, into: AudioNode, at: number, seconds?: number) {
    source.connect(into);
    source.start(at);
    if (seconds) source.stop(at + seconds);
    this.playing.push(source);
    source.addEventListener("ended", () => {
      source.disconnect();
      this.playing = this.playing.filter((s) => s !== source);
    });
  }

  private silence() {
    this.playing.forEach((source) => source.stop());
  }
}

function fade(param: AudioParam, from: number, to: number, at: number) {
  param.setValueAtTime(from, at);
  param.linearRampToValueAtTime(to, at + EDGE);
}

/** Goes to `to` from wherever it is. */
function ease(param: AudioParam, to: number, at: number) {
  param.setTargetAtTime(to, at, EDGE / 4);
  param.setValueAtTime(to, at + EDGE * 3);
}

function whiteNoise(context: BaseAudioContext): AudioBuffer {
  const buffer = context.createBuffer(1, context.sampleRate, context.sampleRate);
  const data = buffer.getChannelData(0);
  for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;
  return buffer;
}
