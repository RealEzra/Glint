import { BuildUp } from "@/lib/local/buildUp";
import { type CompressorSettings, type Effects, filterCutoffs, filterQ, type HoldEffect, NO_EFFECTS, OPEN_HIGH_PASS, OPEN_LOW_PASS, ringLevel } from "@/lib/local/effects";
import { playThrough } from "@/lib/local/outlets";
import { PitchShifter } from "@/lib/local/pitchShifter";
import { hearFrom } from "@/lib/local/walk";
import { WalkSound } from "@/lib/local/walkSound";
import { EQUALIZER_BANDS, EQUALIZER_Q, equalizerHeadroom, FLAT } from "@/lib/local/sound";

/** Long enough that moving a slider doesn't click. */
const EASE_SECONDS = 0.02;
const MAX_ECHO_SECONDS = 2;
/** The song goes through this much memory all the time. */
const LONGEST_LOOP = 2;
/** A moment for the old piece to fade before its length changes. */
const LOOP_FADES = 0.05;
/** Short, or the first moment of a drum gets lost. */
const PAD_EASE = 0.0015;
/** After this many times the easing time, a control goes to its exact value. The rest of the way is less than anyone can hear. */
const EASED = 12;
/** A part that was just connected starts with a jump, so it's only heard after this. Sound is made some time ahead. */
const WARM_UP_SECONDS = 0.1;
/** Where the bass that karaoke keeps ends, in hertz. */
const KARAOKE_BASS = 180;
/** Where the bass and the treble begin that can be taken out, in hertz. Each goes through two filters, so they end quickly. */
const CUT_BASS = 180;
const CUT_TREBLE = 3500;
const CUT_SECONDS = 0.015;
/** The Q of two filters in a row that fall off together without a bump, in decibels. */
const PAIR_Q = [-5.3, 2.3];
/** The loudest that sound gets while effects add to it, in decibels. */
const LIMIT = -1.5;
const LIMIT_RATIO = 20;
/** In decibels. A filter with this doesn't ring at all. */
const FLAT_Q = -3;

/** An effect that's mixed in with `wet`. */
interface Part {
  wet: GainNode;
  /** What to leave of the sound without it. */
  dry?: GainNode;
  /** Connects it, the first time it's needed. Until then it costs nothing. */
  make?: () => void;
  /** When it was warm, on the audio context's clock. */
  warmAt?: number;
}

/** A piece of sound that plays in the songs' place. */
export interface PlayingPad {
  /** Now, or in `wait` seconds. */
  stop: (wait?: number) => void;
  /** The volume can change while it goes around. */
  setVolume: (volume: number) => void;
  onEnd: (then: () => void) => void;
}

/** Something that plays in a deck's place, while the deck goes on silently. */
export interface DeckStandIn {
  into: AudioNode;
  setVolume: (volume: number) => void;
  /** How much higher it has to be to sound like the song at its speed, in half steps. */
  setPitch: (halfSteps: number) => void;
  /** Gives the deck its place back. */
  close: () => void;
}

/** The controls of one deck, for moving from one song to the next. */
export interface DeckStrip {
  /** From 0 to 1, on top of the audio element's own volume. */
  volume: AudioParam;
  /** Cutoffs in hertz. Open at OPEN_LOW_PASS and OPEN_HIGH_PASS. */
  lowPass: AudioParam;
  highPass: AudioParam;
  /** How much goes into the echo, which keeps ringing after the song is gone. */
  echo: AudioParam;
}

/**
 * Changes the sound of the audio elements added to it: equalizer, effects and compressor. They can't leave it
 * again, so everything that's off lets the sound through unchanged.
 */
export class SoundRack {
  readonly context: AudioContext;
  /** What comes out in the end, for meters. */
  readonly output: GainNode;
  /** After the output, so meters go on while it's muted. */
  private speakers: GainNode;
  private strips = new WeakMap<HTMLAudioElement, DeckStrip>();
  private sources = new WeakMap<HTMLAudioElement, AudioNode>();
  private volumes = new WeakMap<HTMLAudioElement, GainNode>();
  /** Only the deck's own sound, without what plays in its place. */
  private own = new WeakMap<HTMLAudioElement, GainNode>();
  /** Bass and treble of a deck, once someone turned them. */
  private tones = new WeakMap<HTMLAudioElement, { bass: BiquadFilterNode; treble: BiquadFilterNode }>();
  /** Only the songs, so something else can play in their place. */
  private songs: GainNode;
  private pad: PlayingPad | null = null;
  /** Where pieces of a song come in. At another speed they keep their pitch here, as songs do by themselves. */
  private padsIn: { from: GainNode; dry: GainNode; shifter: PitchShifter | null };
  private decksIn: GainNode;
  private echoIn: GainNode;
  private echoDelay: DelayNode;
  private echoFeedback: GainNode;
  private preamp: GainNode;
  private bands: BiquadFilterNode[];
  private filterLevel: GainNode;
  private lowPass: BiquadFilterNode;
  private highPass: BiquadFilterNode;
  private noBass: Part;
  private noTreble: Part;
  /** `quieter` turns down everything but the bass. */
  private vocals: Part & { quieter: BiquadFilterNode };
  /** Opens and closes the song, see `StepGate`. */
  readonly gate: GainNode;
  private pitch: { from: GainNode; dry: GainNode; to: GainNode; shifter: PitchShifter | null };
  private radio: Part;
  private warmth: Part;
  private orbit: Part;
  private loop: { input: GainNode; dry: GainNode; delay: DelayNode; feedback: GainNode; wet: GainNode };
  private reverb: Part;
  private echoSend: GainNode;
  private room: GainNode;
  private compressor: { node: DynamicsCompressorNode; makeup: GainNode; dry: GainNode; wet: GainNode };
  /** Only while something adds to the song, so plain listening stays as it is. */
  private limiter: Part;
  /** What adds to the song besides the effects, such as a second record. */
  private louder = new Set<string>();
  /** The song goes past it until someone walks around. */
  private walk: { from: GainNode; past: GainNode; to: GainNode; sound: WalkSound | null };
  private effects = NO_EFFECTS;
  private held: HoldEffect | null = null;
  private build: BuildUp | null = null;
  private beatSeconds = 0.5;
  private longTail = false;
  private madeAt: number;

  constructor(context = new AudioContext({ latencyHint: "playback" })) {
    this.context = context;
    this.madeAt = context.currentTime;
    playThrough(context);
    const gain = (value = 1) => new GainNode(context, { gain: value });

    // Decks → equalizer
    this.songs = gain();
    this.decksIn = gain();
    this.songs.connect(this.decksIn);
    this.padsIn = { from: gain(), dry: gain(), shifter: null };
    this.padsIn.from.connect(this.padsIn.dry).connect(this.decksIn);
    this.preamp = gain();
    this.bands = EQUALIZER_BANDS.map((frequency) => new BiquadFilterNode(context, { type: "peaking", frequency, Q: EQUALIZER_Q, gain: 0 }));
    let last: AudioNode = this.decksIn.connect(this.preamp);
    for (const band of this.bands) last = last.connect(band);

    // Bass and treble to take out
    const without = (type: BiquadFilterType, frequency: number): Part => {
      const before = last;
      const after = gain();
      const part: Part = {
        dry: gain(),
        wet: gain(0),
        make: () => PAIR_Q.reduce<AudioNode>((from, Q) => from.connect(new BiquadFilterNode(context, { type, frequency, Q })), before).connect(part.wet).connect(after),
      };
      last = before.connect(part.dry!).connect(after);
      return part;
    };
    this.noBass = without("highpass", CUT_BASS);
    this.noTreble = without("lowpass", CUT_TREBLE);

    // Vocals: the middle is what both sides share. It's taken away, and comes back with only its bass at full volume.
    const beforeSide = last;
    const afterSide = gain();
    beforeSide.connect(afterSide);
    const quieter = new BiquadFilterNode(context, { type: "highshelf", frequency: KARAOKE_BASS, gain: 0 });
    this.vocals = {
      wet: gain(0),
      quieter,
      make: () => {
        const middle = new GainNode(context, { gain: 1, channelCount: 1, channelCountMode: "explicit" });
        beforeSide.connect(middle);
        middle.connect(gain(-1)).connect(this.vocals.wet);
        middle.connect(quieter).connect(this.vocals.wet).connect(afterSide);
      },
    };

    // Pitch
    const afterPitch = gain();
    this.pitch = { from: afterSide, dry: gain(), to: afterPitch, shifter: null };
    afterSide.connect(this.pitch.dry).connect(afterPitch);

    // Stutter and loop: the last piece goes around while nothing new comes in
    this.loop = { input: gain(), dry: gain(), delay: new DelayNode(context, { maxDelayTime: LONGEST_LOOP, delayTime: 0.25 }), feedback: gain(0), wet: gain(0) };
    const afterLoop = gain();
    afterPitch.connect(this.loop.dry).connect(afterLoop);
    afterPitch.connect(this.loop.input).connect(this.loop.delay);
    this.loop.delay.connect(this.loop.feedback).connect(this.loop.delay);
    this.loop.delay.connect(this.loop.wet).connect(afterLoop);

    // Filter
    this.filterLevel = gain();
    this.lowPass = new BiquadFilterNode(context, { type: "lowpass", frequency: OPEN_LOW_PASS, Q: FLAT_Q });
    this.highPass = new BiquadFilterNode(context, { type: "highpass", frequency: OPEN_HIGH_PASS, Q: FLAT_Q });
    this.gate = gain();
    last = afterLoop.connect(this.filterLevel).connect(this.lowPass).connect(this.highPass).connect(this.gate);

    // Old radio, then warmth
    const beforeRadio = last;
    const afterRadio = gain();
    this.radio = {
      dry: gain(),
      wet: gain(0),
      make: () =>
        beforeRadio
          .connect(new BiquadFilterNode(context, { type: "highpass", frequency: 450, Q: 0.9 }))
          .connect(new BiquadFilterNode(context, { type: "lowpass", frequency: 2800, Q: 0.9 }))
          .connect(new GainNode(context, { gain: 1.4, channelCount: 1, channelCountMode: "explicit" }))
          .connect(this.radio.wet)
          .connect(afterRadio),
    };
    beforeRadio.connect(this.radio.dry!).connect(afterRadio);
    const afterWarmth = gain();
    this.warmth = {
      dry: gain(),
      wet: gain(0),
      make: () => afterRadio.connect(new WaveShaperNode(context, { curve: warmCurve(), oversample: "2x" })).connect(this.warmth.wet).connect(afterWarmth),
    };
    afterRadio.connect(this.warmth.dry!).connect(afterWarmth);

    // Around your head
    const panner = new StereoPannerNode(context, { pan: 0 });
    this.orbit = {
      wet: gain(0),
      make: () => {
        const turning = new OscillatorNode(context, { frequency: 0.1 });
        turning.connect(this.orbit.wet).connect(panner.pan);
        turning.start();
      },
    };
    this.room = gain();
    afterWarmth.connect(panner).connect(this.room);

    // Echo and reverb are added on top
    const wet = gain();
    this.echoIn = gain();
    this.echoSend = gain(0);
    this.echoDelay = new DelayNode(context, { maxDelayTime: MAX_ECHO_SECONDS, delayTime: 0.375 });
    this.echoFeedback = gain(0.45);
    panner.connect(this.echoSend).connect(this.echoIn).connect(this.echoDelay);
    this.echoDelay.connect(new BiquadFilterNode(context, { type: "lowpass", frequency: 5000, Q: FLAT_Q })).connect(this.echoFeedback).connect(this.echoDelay);
    this.echoDelay.connect(wet);
    this.reverb = {
      wet: gain(0),
      make: () => panner.connect(this.reverb.wet).connect(new ConvolverNode(context, { buffer: roomSound(context) })).connect(wet),
    };

    // The speaker everything comes from, somewhere on the map
    const beforeCompressor = gain();
    this.walk = { from: gain(), past: gain(), to: beforeCompressor, sound: null };
    this.room.connect(this.walk.from);
    wet.connect(this.walk.from);
    this.walk.from.connect(this.walk.past).connect(beforeCompressor);

    // Compressor
    this.compressor = { node: new DynamicsCompressorNode(context), makeup: gain(), dry: gain(), wet: gain(0) };
    this.output = gain();
    const beforeLimit = gain();
    beforeCompressor.connect(this.compressor.dry).connect(beforeLimit);
    beforeCompressor.connect(this.compressor.node).connect(this.compressor.makeup).connect(this.compressor.wet).connect(beforeLimit);
    this.limiter = {
      dry: gain(),
      wet: gain(0),
      make: () =>
        beforeLimit
          .connect(new DynamicsCompressorNode(context, { threshold: LIMIT, ratio: LIMIT_RATIO, knee: 0, attack: 0.002, release: 0.12 }))
          // Browsers make everything louder to match, and that would take the room away again
          .connect(gain(10 ** (-browserMakeup(LIMIT, LIMIT_RATIO) / 20)))
          .connect(this.limiter.wet)
          .connect(this.output),
    };
    beforeLimit.connect(this.limiter.dry!).connect(this.output);
    this.speakers = gain();
    this.output.connect(this.speakers).connect(context.destination);
  }

  add(audio: HTMLAudioElement) {
    this.plug(audio, this.context.createMediaElementSource(audio));
  }

  /** Connects a deck through its own volume and filters. */
  private plug(audio: HTMLAudioElement, source: AudioNode) {
    const { context } = this;
    const own = new GainNode(context);
    const volume = new GainNode(context);
    const lowPass = new BiquadFilterNode(context, { type: "lowpass", frequency: OPEN_LOW_PASS, Q: FLAT_Q });
    const highPass = new BiquadFilterNode(context, { type: "highpass", frequency: OPEN_HIGH_PASS, Q: FLAT_Q });
    const echo = new GainNode(context, { gain: 0 });
    source.connect(own).connect(volume).connect(lowPass).connect(highPass).connect(this.songs);
    highPass.connect(echo).connect(this.echoIn);
    this.sources.set(audio, source);
    this.own.set(audio, own);
    this.volumes.set(audio, volume);
    this.strips.set(audio, { volume: volume.gain, lowPass: lowPass.frequency, highPass: highPass.frequency, echo: echo.gain });
  }

  strip(audio: HTMLAudioElement): DeckStrip | undefined {
    return this.strips.get(audio);
  }

  /** Where something can play in a deck's place, with its volume and tone. */
  into(audio: HTMLAudioElement): AudioNode | undefined {
    return this.tones.get(audio)?.bass ?? this.volumes.get(audio);
  }

  /** Silences a deck, for something that plays instead. Everything that's done to the deck is done to it too. */
  standIn(audio: HTMLAudioElement): DeckStandIn | null {
    const { context } = this;
    const [own, to] = [this.own.get(audio), this.into(audio)];
    if (!own || !to) return null;
    const volume = new GainNode(context, { gain: audio.volume });
    const pitch = { from: volume, dry: new GainNode(context), shifter: null as PitchShifter | null };
    volume.connect(pitch.dry).connect(to);
    this.ease(own.gain, 0, PAD_EASE);
    return {
      into: volume,
      setVolume: (value) => this.ease(volume.gain, value),
      setPitch: (halfSteps) => this.shift(pitch, to, halfSteps),
      close: () => {
        this.ease(own.gain, 1, PAD_EASE);
        pitch.shifter?.stop(() => {});
        window.setTimeout(() => volume.disconnect(), 300);
        window.setTimeout(() => pitch.dry.disconnect(), 300);
      },
    };
  }

  /** How loud a deck is when two are mixed by hand, from 0 to 1. */
  setLevel(audio: HTMLAudioElement, level: number) {
    const volume = this.volumes.get(audio);
    if (volume) this.ease(volume.gain, level, 0.012);
  }

  /** A deck's bass and treble, in decibels. */
  setTone(audio: HTMLAudioElement, { bass, treble }: { bass: number; treble: number }) {
    let tone = this.tones.get(audio);
    const [source, volume] = [this.own.get(audio), this.volumes.get(audio)];
    if (!source || !volume || (!tone && !bass && !treble)) return;
    if (!tone) {
      const shelf = (type: BiquadFilterType, frequency: number) => new BiquadFilterNode(this.context, { type, frequency, gain: 0 });
      this.tones.set(audio, (tone = { bass: shelf("lowshelf", 220), treble: shelf("highshelf", 3200) }));
      // At 0 they let everything through as it is, so nobody hears the change
      source.disconnect(volume);
      source.connect(tone.bass).connect(tone.treble).connect(volume);
    }
    this.ease(tone.bass.gain, bass);
    this.ease(tone.treble.gain, treble);
  }

  /** Puts a deck's controls back where they don't change anything. */
  openStrip(audio: HTMLAudioElement) {
    const strip = this.strips.get(audio);
    if (!strip) return;
    const now = this.context.currentTime;
    for (const [param, value] of [[strip.volume, 1], [strip.lowPass, OPEN_LOW_PASS], [strip.highPass, OPEN_HIGH_PASS], [strip.echo, 0]] as const) {
      param.cancelScheduledValues(now);
      param.setValueAtTime(value, now);
    }
  }

  /** Lets the echo ring for longer, for a song that ends in it. */
  setTail(on: boolean) {
    this.longTail = on;
    this.apply();
  }

  /** Plays a generated sound along with the songs, `delay` seconds from now. */
  playNoise(samples: Float32Array<ArrayBuffer>, loudness: number, delay = 0): { setLoudness: (loudness: number) => void; stop: () => void } {
    const { context } = this;
    const buffer = context.createBuffer(1, samples.length, context.sampleRate);
    buffer.copyToChannel(samples, 0);
    const source = new AudioBufferSourceNode(context, { buffer });
    const volume = new GainNode(context, { gain: loudness });
    source.connect(volume).connect(this.decksIn);
    source.onended = () => volume.disconnect();
    source.start(context.currentTime + delay);
    return {
      setLoudness: (to) => this.ease(volume.gain, to),
      stop: () => {
        this.ease(volume.gain, 0, 0.01);
        source.stop(context.currentTime + 0.05);
      },
    };
  }

  /** Plays a piece in the songs' place, `wait` seconds from now. They go on silently and come back when it ends. */
  playPad(piece: AudioBuffer, { volume, rate, loops, wait }: { volume: number; rate: number; loops: boolean; wait: number }): PlayingPad {
    const { context, songs } = this;
    const at = context.currentTime + wait;
    const source = new AudioBufferSourceNode(context, { buffer: piece, loop: loops, playbackRate: rate });
    const level = new GainNode(context, { gain: 0 });
    source.connect(level).connect(this.padsIn.from);
    level.gain.setValueAtTime(volume, at);
    let ending = false;
    source.start(at);
    const before = this.pad as (PlayingPad & { endAt: (at: number) => void }) | null;
    before?.endAt(at);
    songs.gain.cancelScheduledValues(context.currentTime);
    songs.gain.setTargetAtTime(0, at, PAD_EASE);
    const songsBack = (from: number) => {
      songs.gain.cancelScheduledValues(context.currentTime);
      songs.gain.setTargetAtTime(1, from, PAD_EASE);
      songs.gain.setValueAtTime(1, from + PAD_EASE * EASED);
    };
    if (!loops) {
      const end = at + piece.duration / rate;
      songs.gain.setTargetAtTime(1, end, PAD_EASE);
      songs.gain.setValueAtTime(1, end + PAD_EASE * EASED);
    }
    const endAt = (end: number) => {
      ending = true;
      level.gain.setTargetAtTime(0, end, PAD_EASE);
      source.stop(end + PAD_EASE * EASED);
    };
    const pad = {
      endAt,
      stop: (wait = 0) => {
        // It may not have started yet
        const end = Math.max(context.currentTime + wait, at);
        endAt(end);
        if (this.pad === pad) songsBack(end);
      },
      setVolume: (to: number) => {
        // Its end is planned already
        if (ending) return;
        if (context.currentTime >= at) return this.ease(level.gain, to);
        level.gain.cancelScheduledValues(context.currentTime);
        level.gain.setValueAtTime(to, at);
      },
      onEnd: (then: () => void) => source.addEventListener("ended", () => {
        level.disconnect();
        if (this.pad === pad) this.pad = null;
        then();
      }),
    };
    this.pad = pad;
    return pad;
  }

  /** What a deck plays right now, before anything changes it. `length` is how many samples it keeps. */
  listenTo(audio: HTMLAudioElement, length: number): { read: () => Float32Array; spectrum: () => Float32Array; sampleRate: number; stop: () => void } | null {
    const source = this.sources.get(audio);
    if (!source) return null;
    const analyser = new AnalyserNode(this.context, { fftSize: length, smoothingTimeConstant: 0 });
    const samples = new Float32Array(length);
    const levels = new Float32Array(analyser.frequencyBinCount);
    source.connect(analyser);
    return {
      read: () => {
        analyser.getFloatTimeDomainData(samples);
        return samples;
      },
      /** In decibels, from the lowest frequency to the highest. */
      spectrum: () => {
        analyser.getFloatFrequencyData(levels);
        return levels;
      },
      sampleRate: this.context.sampleRate,
      stop: () => source.disconnect(analyser),
    };
  }

  /** How long a song takes from here to someone's ears, in seconds. Bluetooth headphones make it longer. */
  get delay(): number {
    const { outputLatency, baseLatency, state } = this.context;
    if (state !== "running") return 0;
    return Math.min(1, outputLatency || baseLatency || 0) + (this.pitch.shifter?.delay ?? 0);
  }

  /** How much later another pitch makes the song, in seconds. */
  get pitchDelay(): number {
    return this.pitch.shifter?.delay ?? 0;
  }

  /** How much quieter the compressor makes the sound right now, in decibels. 0 or less. */
  get reduction(): number {
    return this.effects.compressor.on ? this.compressor.node.reduction : 0;
  }

  setEqualizer(gains: number[] | null) {
    const shown = gains ?? FLAT;
    this.ease(this.preamp.gain, 10 ** (-equalizerHeadroom(shown) / 20));
    this.bands.forEach((band, i) => this.ease(band.gain, shown[i]));
  }

  setBeat(ms: number) {
    this.beatSeconds = ms / 1000;
    this.apply();
  }

  setEffects(effects: Effects) {
    this.effects = effects;
    this.apply();
  }

  /** An effect that lasts until this is called with null. */
  hold(effect: HoldEffect | null) {
    const started = effect !== this.held;
    this.held = effect;
    if (started && effect === "loop") {
      // All at once, as it would be heard moving there
      const { delayTime } = this.loop.delay;
      delayTime.cancelScheduledValues(0);
      delayTime.setValueAtTime(loopSeconds(this.beatSeconds, this.context.currentTime - this.madeAt), this.context.currentTime);
    }
    this.apply();
    if (effect !== "echo-out" || !started) return;
    // What just played goes into the echo, then only the echo is left
    this.ease(this.echoSend.gain, 0, this.beatSeconds / 2, { from: 0.9 });
  }

  /** Starts a build-up on the song's beat. It lasts until `drop` or `cancel`. */
  buildUp(loudness: number, { beat = this.beatSeconds, ...how }: { beat?: number; wait?: number; length?: number } = {}): BuildUp {
    this.setLouder("build-up", true);
    this.build ??= new BuildUp(this.context, this.decksIn, this.preamp);
    this.build.start(beat, loudness, how);
    return this.build;
  }

  resume() {
    void this.context.resume().catch(() => {});
  }

  /** How much higher pieces of a song have to be, in half steps, to sound like the song at its speed. It takes a moment until that's heard. */
  setPadPitch(halfSteps: number) {
    this.shift(this.padsIn, this.decksIn, halfSteps);
  }

  /** Something plays on top of the song, or doesn't anymore. */
  setLouder(what: string, on: boolean) {
    if (on === this.louder.has(what)) return;
    if (on) this.louder.add(what);
    else this.louder.delete(what);
    this.limit();
  }

  private limit() {
    const { effects: fx, held, louder } = this;
    const adds = louder.size > 0 || fx.echo > 0 || fx.reverb > 0 || fx.walk !== null || (fx.compressor.on && fx.compressor.makeup > 0) || (held !== null && held !== "tape-stop" && held !== "rewind");
    this.blend(this.limiter, adds ? 1 : 0);
  }

  setMuted(muted: boolean) {
    this.speakers.gain.value = muted ? 0 : 1;
  }

  /** Lets go of the speakers while nothing plays. */
  rest() {
    this.setLouder("build-up", false);
    void this.context.suspend().catch(() => {});
  }

  /** Goes to `value`, from where it is or from `from`. It can start a little later. */
  private ease(param: AudioParam, value: number, seconds = EASE_SECONDS, { from, at }: { from?: number; at?: number } = {}) {
    const now = this.context.currentTime;
    const start = at ?? now;
    param.cancelScheduledValues(now);
    if (from !== undefined) param.setValueAtTime(from, now);
    param.setTargetAtTime(value, start, seconds);
    // It would get closer forever and never be there. Real silence lets the reverb rest.
    param.setValueAtTime(value, start + seconds * EASED);
  }

  /** How much of an effect is heard, from 0 to 1. */
  private blend(part: Part, amount: number, seconds = EASE_SECONDS) {
    const { currentTime } = this.context;
    if (amount > 0 && part.make) {
      part.make();
      part.make = undefined;
      part.warmAt = currentTime + WARM_UP_SECONDS;
    }
    // This often runs twice in a row
    const at = Math.max(currentTime, part.warmAt ?? 0);
    if (part.dry) this.ease(part.dry.gain, 1 - amount, seconds, { at });
    this.ease(part.wet.gain, amount, seconds, { at });
  }

  private shift(pitch: { from: GainNode; dry: GainNode; shifter: PitchShifter | null }, to: AudioNode, halfSteps: number) {
    const { from, shifter } = pitch;
    if (halfSteps && shifter) return shifter.set(halfSteps);
    if (halfSteps) {
      const made = (pitch.shifter = new PitchShifter(this.context, halfSteps));
      from.connect(made.input);
      made.output.connect(to);
      this.ease(pitch.dry.gain, 0, EASE_SECONDS, { at: made.startsAt });
    } else if (shifter) {
      pitch.shifter = null;
      shifter.stop(() => from.disconnect(shifter.input));
      this.ease(pitch.dry.gain, 1);
    }
  }

  private apply() {
    const { effects: fx, held } = this;
    const muffled = held === "underwater" || held === "next-room";
    const { lowPass, highPass } = filterCutoffs(fx.filter);
    this.ease(this.lowPass.frequency, muffled ? Math.min(lowPass, held === "underwater" ? 420 : 700) : lowPass, muffled ? 0.08 : EASE_SECONDS);
    this.ease(this.highPass.frequency, highPass);
    // The filter's own Q is in decibels here. It only rings while the filter does something.
    const lowQ = held === "underwater" ? 4 : lowPass < OPEN_LOW_PASS ? filterQ(fx.resonance) : FLAT_Q;
    const highQ = highPass > OPEN_HIGH_PASS ? filterQ(fx.resonance) : FLAT_Q;
    this.ease(this.lowPass.Q, lowQ);
    this.ease(this.highPass.Q, highQ);
    this.ease(this.filterLevel.gain, 10 ** (ringLevel(lowQ, highQ) / 20));

    this.blend(this.noBass, fx.cutBass ? 1 : 0, CUT_SECONDS);
    this.blend(this.noTreble, fx.cutTreble ? 1 : 0, CUT_SECONDS);
    const lessVocals = fx.cutVoice ? 1 : fx.lessVocals;
    if (lessVocals) {
      const { gain, frequency } = karaokeShelf(lessVocals);
      this.ease(this.vocals.quieter.gain, gain);
      this.ease(this.vocals.quieter.frequency, frequency);
    }
    this.blend(this.vocals, lessVocals ? 1 : 0);
    this.shift(this.pitch, this.pitch.to, fx.pitch);
    this.blend(this.radio, fx.radio);
    this.blend(this.warmth, fx.warmth);
    this.blend(this.orbit, fx.orbit * 0.9, 0.2);

    const stutter = held === "stutter" || held === "loop";
    if (!stutter) this.ease(this.loop.delay.delayTime, Math.min(LONGEST_LOOP, this.beatSeconds / 2), 0.001, { at: this.context.currentTime + LOOP_FADES });
    this.ease(this.loop.input.gain, stutter ? 0 : 1, 0.002);
    this.ease(this.loop.feedback.gain, stutter ? 1 : 0, 0.002);
    this.ease(this.loop.dry.gain, stutter ? 0 : 1, 0.004);
    this.ease(this.loop.wet.gain, stutter ? 1 : 0, 0.004);

    const echoOut = held === "echo-out";
    this.ease(this.echoDelay.delayTime, Math.min(MAX_ECHO_SECONDS, this.beatSeconds * 0.75), 0.05);
    this.ease(this.echoFeedback.gain, echoOut ? 0.72 : this.longTail ? 0.62 : 0.45);
    // Only when the hold starts, or else a new tempo would let more of the song in
    if (!echoOut) this.ease(this.echoSend.gain, fx.echo * 0.7);
    this.ease(this.room.gain, echoOut ? 0 : held === "next-room" ? 0.55 : 1, echoOut ? 0.06 : EASE_SECONDS);
    this.blend(this.reverb, Math.max(fx.reverb, held === "underwater" ? 0.4 : held === "next-room" ? 0.25 : 0));

    const { walk } = this;
    if (fx.walk) walk.sound ??= new WalkSound(this.context, walk.from, walk.past, walk.to, roomSound(this.context));
    walk.sound?.set(fx.walk && hearFrom(fx.walk));

    this.setCompressor(fx.compressor);
    this.limit();
  }

  private setCompressor({ on, threshold, ratio, knee, attack, release, makeup }: CompressorSettings) {
    const { node } = this.compressor;
    this.ease(node.threshold, threshold);
    this.ease(node.ratio, ratio);
    this.ease(node.knee, knee);
    this.ease(node.attack, attack);
    this.ease(node.release, release);
    this.ease(this.compressor.makeup.gain, 10 ** (makeup / 20));
    this.blend(this.compressor, on ? 1 : 0);
  }
}

/** How many decibels browsers add after a compressor without a knee, as the Web Audio standard says. */
export const browserMakeup = (threshold: number, ratio: number) => -0.6 * (threshold - threshold / ratio);

/**
 * Turns the middle down by `amount`, from 0 to 1, and leaves its bass. The deeper the shelf the wider its slope, so it
 * moves up to keep the same bass.
 */
export function karaokeShelf(amount: number): { gain: number; frequency: number } {
  const gain = Math.max(-40, 20 * Math.log10(Math.max(0.01, 1 - amount)));
  return { gain, frequency: KARAOKE_BASS * 10 ** (-gain / 80) };
}

function warmCurve(): Float32Array<ArrayBuffer> {
  const curve = new Float32Array(1025);
  for (let i = 0; i < curve.length; i++) curve[i] = Math.tanh(((i / 512) - 1) * 2.2) / Math.tanh(2.2) * 0.8;
  return curve;
}

/** Noise that dies away, which sounds like a room when songs are played through it. */
function roomSound(context: BaseAudioContext): AudioBuffer {
  const length = Math.round(context.sampleRate * 2.4);
  const buffer = context.createBuffer(2, length, context.sampleRate);
  for (let c = 0; c < 2; c++) {
    const data = buffer.getChannelData(c);
    for (let i = 0; i < length; i++) data[i] = (Math.random() * 2 - 1) * (1 - i / length) ** 3;
  }
  return buffer;
}

/** How long "loop" goes back: up to four beats, and never to before there was any sound. */
export function loopSeconds(beat: number, heard: number): number {
  const longest = Math.min(LONGEST_LOOP, heard);
  return [4, 2, 1].map((beats) => beats * beat).find((seconds) => seconds <= longest) ?? Math.min(LONGEST_LOOP, beat / 2);
}
