import type { Heard } from "@/lib/local/walk";

const EASE = 0.06;
/** Until it's gone for good after it was turned off. The hall rings for this long. */
const OUT_SECONDS = 5;
const FLAT_Q = -3;
const HALL_SECONDS = 4.2;
/** How much treble gets lost when something is behind you, in decibels. */
const BEHIND_DB = -7;

/** Lets everything sound as if it came from a speaker somewhere else. It sits between `from` and `to`, and costs nothing while it's off. */
export class WalkSound {
  private context: BaseAudioContext;
  private from: AudioNode;
  private past: GainNode;
  private input: GainNode;
  private filters: BiquadFilterNode[];
  private back: BiquadFilterNode;
  private level: GainNode;
  private panner: StereoPannerNode;
  private room: GainNode;
  private hall: GainNode;
  private out: GainNode;
  private on = false;
  private restTimer: ReturnType<typeof setTimeout> | undefined;
  private connected = false;

  /** `past` is the way around it. `roomSound` is what a normal room answers. */
  constructor(context: BaseAudioContext, from: AudioNode, past: GainNode, to: AudioNode, roomSound: AudioBuffer) {
    this.context = context;
    this.from = from;
    this.past = past;
    const gain = (value: number) => new GainNode(context, { gain: value });
    this.input = gain(1);
    // Two in a row, because walls take away a lot
    this.filters = [0, 1].map(() => new BiquadFilterNode(context, { type: "lowpass", frequency: 20_000, Q: FLAT_Q }));
    this.back = new BiquadFilterNode(context, { type: "highshelf", frequency: 3000, gain: 0 });
    this.level = gain(1);
    this.panner = new StereoPannerNode(context, { pan: 0 });
    this.room = gain(0);
    this.hall = gain(0);
    this.out = gain(0);
    const muffled = this.input.connect(this.filters[0]).connect(this.filters[1]);
    muffled.connect(this.back).connect(this.level).connect(this.panner).connect(this.out);
    // Rooms answer from everywhere, and as loud from afar as from nearby
    muffled.connect(this.room).connect(new ConvolverNode(context, { buffer: roomSound })).connect(this.out);
    muffled.connect(this.hall).connect(new ConvolverNode(context, { buffer: hallSound(context) })).connect(this.out);
    this.out.connect(to);
  }

  set(heard: Heard | null) {
    const starts = heard !== null && !this.on;
    if (heard) {
      clearTimeout(this.restTimer);
      if (!this.connected) this.from.connect(this.input);
      this.connected = true;
      // While it can't be heard yet, it's already where it should be
      const seconds = starts ? 0.001 : EASE;
      for (const filter of this.filters) this.ease(filter.frequency, heard.cutoff, seconds);
      this.ease(this.back.gain, heard.behind * BEHIND_DB, seconds);
      this.ease(this.level.gain, heard.level, seconds);
      this.ease(this.panner.pan, heard.pan, seconds);
      this.ease(this.room.gain, heard.room, seconds);
      this.ease(this.hall.gain, heard.hall, seconds);
    }
    if (this.on === (heard !== null)) return;
    this.on = heard !== null;
    this.ease(this.past.gain, this.on ? 0 : 1, EASE);
    this.ease(this.out.gain, this.on ? 1 : 0, EASE);
    if (this.on) return;
    this.restTimer = setTimeout(() => {
      this.from.disconnect(this.input);
      this.connected = false;
    }, OUT_SECONDS * 1000);
  }

  private ease(param: AudioParam, value: number, seconds: number) {
    const now = this.context.currentTime;
    param.cancelScheduledValues(now);
    param.setTargetAtTime(value, now, seconds);
    param.setValueAtTime(value, now + seconds * 12);
  }
}

/** A stadium: the first answers come late and one by one, and the rest gets darker while it fades. */
function hallSound(context: BaseAudioContext): AudioBuffer {
  const { sampleRate } = context;
  const length = Math.round(sampleRate * HALL_SECONDS);
  const buffer = context.createBuffer(2, length, sampleRate);
  const start = Math.round(sampleRate * 0.07);
  for (let c = 0; c < 2; c++) {
    const data = buffer.getChannelData(c);
    let smooth = 0;
    for (let i = start; i < length; i++) {
      const part = (i - start) / (length - start);
      // Less and less of each new step, so the treble goes first
      smooth += (Math.random() * 2 - 1 - smooth) * (0.55 - 0.48 * part);
      data[i] = smooth * Math.min(1, part * 25) * (1 - part) ** 2.5;
    }
    // The stands on the other side
    for (const [seconds, loud] of [[0.11, 0.8], [0.19, 0.6], [0.31, 0.4]]) {
      const at = Math.round(sampleRate * (seconds + c * 0.013));
      for (let i = 0; i < 160; i++) data[at + i] += (Math.random() * 2 - 1) * loud * (1 - i / 160);
    }
  }
  return buffer;
}
