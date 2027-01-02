import { roomSound } from "@/lib/local/rooms";
import { filterQ, type OwnSound } from "@/lib/studio/ownSound";

/** Long releases add up. More than this at once only costs. */
const MOST_RINGING = 24;
/** As loud as the other sounds. */
const LEVEL = 0.24;
const LOUD: Record<OwnSound["wave"], number> = { sawtooth: 1.5, square: 1.1, triangle: 1.4, sine: 1.2 };
/** How quickly a turned knob is followed, in seconds. Jumps would click. */
const FOLLOW = 0.015;
const SILENT = 0.0001;
/** A wobble goes this far up and down, in cents. */
const WOBBLE = 2600;
/** High notes open the filter a little more, in cents for each half step. */
const TRACK = 40;
const LONGEST_ECHO = 2;

interface Ringing {
  level: GainNode;
  waves: [OscillatorNode, OscillatorNode];
  parts: [GainNode, GainNode];
  filter: BiquadFilterNode;
  wobble: OscillatorNode;
  depth: GainNode;
}

/**
 * Plays the sound that someone made. Everything but the shape of a note can be turned while it sounds, and changes the
 * notes of a loop too.
 */
export class OwnSynth {
  private context: BaseAudioContext;
  private ringing: Ringing[] = [];
  private into: GainNode;
  private after: GainNode;
  private echo: GainNode;
  private delay: DelayNode;
  private room: GainNode;
  private hasRoom = false;
  private out: AudioNode;
  private last: number | null = null;
  private beat = 0.5;

  constructor(context: BaseAudioContext, out: AudioNode, private sound: OwnSound, private most = MOST_RINGING) {
    this.context = context;
    this.out = out;
    this.into = new GainNode(context);
    this.after = new GainNode(context);
    const curve = Float32Array.from({ length: 1025 }, (_, i) => Math.tanh((i / 512 - 1) * 3) / 3);
    this.into.connect(new WaveShaperNode(context, { curve, oversample: "2x" })).connect(this.after).connect(out);
    this.echo = new GainNode(context, { gain: 0 });
    this.delay = new DelayNode(context, { maxDelayTime: LONGEST_ECHO, delayTime: 0.375 });
    // Each echo is a little darker than the one before
    const darker = new BiquadFilterNode(context, { type: "lowpass", frequency: 3800, Q: 0 });
    this.after.connect(this.echo).connect(this.delay).connect(darker).connect(new GainNode(context, { gain: 0.45 })).connect(this.delay);
    darker.connect(out);
    this.room = new GainNode(context, { gain: 0 });
    this.set(sound);
  }

  private turn(param: AudioParam, to: number) {
    param.setTargetAtTime(to, this.context.currentTime, FOLLOW);
  }

  /** Follows the knobs. */
  set(sound: OwnSound) {
    this.sound = sound;
    const { into, after, echo, room, context } = this;
    const push = 0.15 * 20 ** sound.drive;
    this.turn(into.gain, push);
    this.turn(after.gain, (1 / 0.15) * 20 ** (-0.75 * sound.drive));
    this.turn(echo.gain, sound.echo * 0.7);
    if (sound.reverb > 0 && !this.hasRoom) {
      // It costs some computing, so it's only made for someone who wants it
      this.hasRoom = true;
      after.connect(room).connect(new ConvolverNode(context, { buffer: roomSound(context) })).connect(this.out);
    }
    this.turn(room.gain, sound.reverb * 0.9);
    this.ringing.forEach((note) => this.shape(note));
    this.keepTime();
  }

  /** How long a beat of the song is right now, in seconds. */
  setBeat(seconds: number) {
    if (!(seconds > 0) || Math.abs(seconds / this.beat - 1) < 0.005) return;
    this.beat = seconds;
    this.keepTime();
  }

  private get wobbles() {
    return 1 / (this.beat * this.sound.wobbleBeats);
  }

  private keepTime() {
    this.delay.delayTime.setTargetAtTime(Math.min(LONGEST_ECHO, this.beat * this.sound.echoBeats), this.context.currentTime, 0.05);
    for (const { wobble } of this.ringing) this.turn(wobble.frequency, this.wobbles);
  }

  private shape({ waves, parts, filter, depth }: Ringing) {
    const { sound } = this;
    waves[0].type = sound.wave;
    waves[1].type = sound.second;
    this.turn(waves[0].detune, -sound.apart / 2);
    this.turn(waves[1].detune, sound.apart / 2 + sound.octave * 1200);
    this.turn(parts[0].gain, (1 - sound.blend) * LOUD[sound.wave]);
    this.turn(parts[1].gain, sound.blend * LOUD[sound.second]);
    filter.type = sound.filter;
    this.turn(filter.frequency, sound.cutoff);
    this.turn(filter.Q, filterQ(sound));
    this.turn(depth.gain, sound.wobble * WOBBLE);
  }

  /** Starts a note, which goes on until its level is turned down. */
  start(note: number, frequency: number, strength: number, at: number): { level: GainNode; sources: OscillatorNode[] } {
    const { context, sound } = this;
    while (this.ringing.length >= this.most) this.cut(this.ringing[0]);
    const filter = new BiquadFilterNode(context, { type: sound.filter, frequency: sound.cutoff, Q: filterQ(sound) });
    const makeWave = (type: OscillatorType, detune: number, gain: number): [OscillatorNode, GainNode] => {
      const wave = new OscillatorNode(context, { type, frequency, detune });
      if (sound.glide > 0 && this.last !== null) {
        wave.frequency.setValueAtTime(this.last, at);
        wave.frequency.exponentialRampToValueAtTime(frequency, at + sound.glide);
      }
      const part = new GainNode(context, { gain });
      wave.connect(part).connect(filter);
      return [wave, part];
    };
    const [first, firstPart] = makeWave(sound.wave, -sound.apart / 2, (1 - sound.blend) * LOUD[sound.wave]);
    const [second, secondPart] = makeWave(sound.second, sound.apart / 2 + sound.octave * 1200, sound.blend * LOUD[sound.second]);
    this.last = frequency;

    const open = (note - 60) * TRACK;
    filter.detune.setValueAtTime(open + sound.sweep * 1200, at);
    filter.detune.setTargetAtTime(open, at + sound.attack, sound.decay / 3);
    const wobble = new OscillatorNode(context, { frequency: this.wobbles });
    const depth = new GainNode(context, { gain: sound.wobble * WOBBLE });
    wobble.connect(depth).connect(filter.detune);

    const level = new GainNode(context, { gain: 0 });
    const loud = LEVEL * strength;
    level.gain.setValueAtTime(SILENT, at);
    level.gain.linearRampToValueAtTime(loud, at + sound.attack);
    level.gain.setTargetAtTime(loud * sound.sustain, at + sound.attack, sound.decay / 3);
    filter.connect(level).connect(this.into);

    const ringing: Ringing = { level, waves: [first, second], parts: [firstPart, secondPart], filter, wobble, depth };
    this.ringing.push(ringing);
    const sources = [first, second, wobble];
    for (const source of sources) source.start(at);
    first.addEventListener("ended", () => (this.ringing = this.ringing.filter((r) => r !== ringing)));
    return { level, sources };
  }

  private cut(ringing: Ringing) {
    this.ringing = this.ringing.filter((r) => r !== ringing);
    const { currentTime } = this.context;
    const { level, waves, wobble } = ringing;
    level.gain.cancelAndHoldAtTime?.(currentTime);
    level.gain.setTargetAtTime(0, currentTime, 0.01);
    for (const source of [...waves, wobble]) source.stop(currentTime + 0.08);
  }
}
