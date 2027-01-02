import { playThrough } from "@/lib/local/outlets";
import { brightness, pianoNote, tunePiano } from "@/lib/studio/grandPiano";
import { type OwnSound, USUAL_SOUND } from "@/lib/studio/ownSound";
import { OwnSynth } from "@/lib/studio/ownSynth";

export const VOICES = [
  { id: "piano", name: "Piano" },
  { id: "organ", name: "Organ" },
  { id: "synth", name: "Synth" },
  { id: "bells", name: "Bells" },
  { id: "own", name: "Your sound" },
] as const;
export type Voice = (typeof VOICES)[number]["id"];
/** The ones that are made here and always sound the same. */
type MadeVoice = Exclude<Voice, "own">;

export const DRUMS = [
  { id: "kick", name: "Kick", beats: 1 },
  { id: "snare", name: "Snare", beats: 2 },
  { id: "clap", name: "Clap", beats: 2 },
  { id: "hat", name: "Hi-hat", beats: 0.5 },
] as const;
/** Everything that the drum machine can play. Only the first ones have a pad. */
export const KIT = [...DRUMS, { id: "open", name: "Open hat" }, { id: "tom", name: "Tom" }, { id: "rim", name: "Rim" }, { id: "cowbell", name: "Cowbell" }] as const;
export type Drum = (typeof KIT)[number]["id"];

/** More at once would only be mud. */
const MOST_NOTES = 20;
/** Silent, for controls that can't go to 0. */
const SILENT = 0.0001;

export const hertz = (note: number, cents = 0) => 440 * 2 ** ((note - 69 + cents / 100) / 12);

interface Shape {
  /** Seconds until it's loud, and until it has faded to `holds`. */
  attack: number;
  decay: number;
  holds: number;
  release: number;
  level: number;
}

const SHAPES: Record<MadeVoice, Shape> = {
  // How it begins and fades is in the note itself
  piano: { attack: 0.001, decay: 0.1, holds: 1, release: 0.3, level: 0.9 },
  organ: { attack: 0.012, decay: 0.1, holds: 0.9, release: 0.06, level: 0.24 },
  synth: { attack: 0.012, decay: 0.4, holds: 0.6, release: 0.2, level: 0.24 },
  bells: { attack: 0.002, decay: 3, holds: 0, release: 0.9, level: 0.32 },
};

interface Sounding {
  note: number;
  voice: Voice;
  level: GainNode;
  release: number;
  sources: AudioScheduledSourceNode[];
}

/**
 * A small synthesizer and drum machine. It has its own way to the speakers, because the one for songs is made to never
 * skip and answers too late to play on.
 */
export class Instrument {
  readonly context: BaseAudioContext;
  /** Null when it only works out a file. */
  readonly live: AudioContext | null;
  /** When somebody played a note last, by `performance.now()`. */
  playedAt = -Infinity;
  private out: GainNode;
  /** Everything, as it goes to the speakers. */
  private last: AudioNode;
  private notes: Sounding[] = [];
  private noise: AudioBuffer;
  private unplug: () => void = () => {};
  private ownSound: OwnSound = USUAL_SOUND;
  /** Made for the first note that needs it. */
  private own: OwnSynth | null = null;
  private beat = 0.5;
  /** The pitch wheel, in cents. Only for keys that are played, and not for loops. */
  private bend: ConstantSourceNode;
  /** Open hats that still sound. A closed one ends them, like on a real drum kit. */
  private open: { level: GainNode; at: number }[] = [];
  private stopTuning: (() => void) | null = null;

  /** Without `file` it plays. With it, everything goes into that context, and `plain` leaves it as loud as it is. */
  constructor(file?: { context: OfflineAudioContext; plain: boolean }) {
    this.live = file ? null : new AudioContext({ latencyHint: "interactive" });
    const context = (this.context = this.live ?? file!.context);
    if (this.live) this.unplug = playThrough(this.live);
    this.out = new GainNode(context, { gain: 0.6 });
    // Many notes at once don't get too loud
    this.last = file?.plain ? this.out : this.out.connect(new DynamicsCompressorNode(context, { threshold: -14, ratio: 6, knee: 10, attack: 0.003, release: 0.15 }));
    this.last.connect(context.destination);
    this.bend = new ConstantSourceNode(context, { offset: 0 });
    this.bend.start();
    this.noise = context.createBuffer(1, context.sampleRate, context.sampleRate);
    const samples = this.noise.getChannelData(0);
    for (let i = 0; i < samples.length; i++) samples[i] = Math.random() * 2 - 1;
  }

  /** From 0 to 1. */
  setVolume(volume: number) {
    this.out.gain.setTargetAtTime(volume, this.context.currentTime, 0.02);
  }

  /** The sound that someone made. It changes notes that sound right now, too. */
  setOwn(sound: OwnSound) {
    this.ownSound = sound;
    this.own?.set(sound);
    for (const n of this.notes) if (n.voice === "own") n.release = sound.release;
  }

  /** Gets a voice ready that takes a moment, so its first notes come at once. */
  prepare(voice: Voice) {
    if (voice === "piano") this.stopTuning ??= tunePiano(this.context);
  }

  /** How long a beat of the song is, in seconds, for echoes and wobbles in time with it. */
  setBeat(seconds: number) {
    this.beat = seconds;
    this.own?.setBeat(seconds);
  }

  /** Lets someone listen to everything it plays. Returns a way to stop. */
  tap(node: AudioNode): () => void {
    this.last.connect(node);
    return () => this.last.disconnect(node);
  }

  /** How long until it's heard, in seconds. */
  get delay(): number {
    return Math.min(0.5, this.live?.outputLatency || this.live?.baseLatency || 0);
  }

  wake() {
    if (this.live?.state === "suspended") void this.live.resume();
  }

  play(note: number, voice: Voice, { cents = 0, strength = 0.8 } = {}) {
    this.wake();
    this.playedAt = performance.now();
    this.stop(note);
    const { sources } = this.start(note, voice, cents, strength, this.context.currentTime);
    for (const source of sources) {
      if (!("detune" in source)) continue;
      const detune = source.detune as AudioParam;
      this.bend.connect(detune);
      source.addEventListener("ended", () => this.bend.disconnect(detune));
    }
  }

  setBend(cents: number) {
    this.bend.offset.setTargetAtTime(cents, this.context.currentTime, 0.005);
  }

  /** A note that ends by itself. `wait` and `length` are in seconds. */
  pluck(note: number, voice: Voice, { cents = 0, strength = 0.8, wait = 0, length = 0.2 } = {}) {
    this.wake();
    const at = this.context.currentTime + Math.max(0, wait);
    this.end(this.start(note, voice, cents, strength, at), at + length);
  }

  private start(note: number, voice: Voice, cents: number, strength: number, now: number): Sounding {
    // In a file, notes from all over the song are started at once
    while (this.live && this.notes.length >= MOST_NOTES) this.stop(this.notes[0].note);
    if (voice === "own") {
      if (!this.own) {
        this.own = new OwnSynth(this.context, this.out, this.ownSound, this.live ? undefined : Infinity);
        this.own.setBeat(this.beat);
      }
      return this.keep({ note, voice, release: this.ownSound.release, ...this.own.start(note, hertz(note, cents), strength, now) });
    }
    const { context } = this;
    const { attack, decay, holds, release, level } = SHAPES[voice];
    const loud = level * strength;
    const gain = new GainNode(context, { gain: SILENT });
    gain.gain.setValueAtTime(SILENT, now);
    gain.gain.exponentialRampToValueAtTime(loud, now + attack);
    gain.gain.setTargetAtTime(loud * holds, now + attack, decay / 3);
    gain.connect(this.out);
    const sources = voice === "piano" ? [this.makePiano(note, cents, strength, gain)] : this.makeVoice(voice, hertz(note, cents), gain, now);
    for (const source of sources) {
      source.start(now);
      // Nothing is left of it by then
      if (holds === 0) source.stop(now + decay * 3);
    }
    return this.keep({ note, voice, level: gain, release, sources });
  }

  private keep(sounding: Sounding): Sounding {
    sounding.sources[0].onended = () => {
      sounding.level.disconnect();
      this.notes = this.notes.filter((n) => n !== sounding);
    };
    this.notes.push(sounding);
    return sounding;
  }

  private makePiano(note: number, cents: number, strength: number, to: AudioNode): AudioScheduledSourceNode {
    const { context } = this;
    const { buffer, from } = pianoNote(context, note);
    const source = new AudioBufferSourceNode(context, { buffer, playbackRate: hertz(note, cents) / hertz(from) });
    source.connect(new BiquadFilterNode(context, { type: "lowpass", frequency: brightness(note, strength), Q: -3 })).connect(to);
    return source;
  }

  private makeVoice(voice: Exclude<MadeVoice, "piano">, frequency: number, to: AudioNode, now: number): AudioScheduledSourceNode[] {
    const { context } = this;
    const tone = (times: number, gain: number, type: OscillatorType = "sine", detune = 0) => {
      const source = new OscillatorNode(context, { type, frequency: frequency * times, detune });
      source.connect(new GainNode(context, { gain })).connect(to);
      return source;
    };
    /** One tone that bends another one, which is how electric bells were made. */
    const bent = (times: number, depth: number, fades: number, level: number) => {
      const carrier = new OscillatorNode(context, { frequency });
      const bender = new OscillatorNode(context, { frequency: frequency * times });
      const amount = new GainNode(context, { gain: frequency * depth });
      amount.gain.setTargetAtTime(frequency * depth * 0.06, now, fades);
      bender.connect(amount).connect(carrier.frequency);
      carrier.connect(new GainNode(context, { gain: level })).connect(to);
      return [carrier, bender];
    };
    switch (voice) {
      case "bells":
        return [...bent(3.5, 2.4, 0.7, 0.75), tone(2, 0.18)];
      case "organ":
        return [tone(1, 0.6), tone(2, 0.4), tone(3, 0.22), tone(4, 0.12), tone(0.5, 0.35)];
      case "synth": {
        const filter = new BiquadFilterNode(context, { type: "lowpass", Q: 3, frequency: Math.min(9000, frequency * 7) });
        filter.frequency.setTargetAtTime(Math.min(4000, frequency * 2.5), now, 0.18);
        filter.connect(to);
        return [-7, 7].map((detune) => {
          const source = new OscillatorNode(context, { type: "sawtooth", frequency, detune });
          source.connect(new GainNode(context, { gain: 0.5 })).connect(filter);
          return source;
        });
      }
    }
  }

  stop(note: number) {
    for (const sounding of this.notes.filter((n) => n.note === note)) {
      this.notes = this.notes.filter((n) => n !== sounding);
      this.end(sounding, this.context.currentTime);
    }
  }

  private end(sounding: Sounding, at: number) {
    const { gain } = sounding.level;
    gain.cancelAndHoldAtTime?.(at);
    gain.setTargetAtTime(0, at, sounding.release / 3);
    for (const source of sounding.sources) source.stop(at + sounding.release * 2.5);
  }

  stopAll() {
    for (const { note } of [...this.notes]) this.stop(note);
  }

  /** `wait` is in seconds. */
  hit(drum: Drum, wait = 0, strength = 1) {
    this.wake();
    const { context } = this;
    const at = context.currentTime + Math.max(0, wait);
    const fade = (loud: number, seconds: number, start = at, to: AudioNode = this.out) => {
      const gain = new GainNode(context, { gain: 0 });
      gain.gain.setValueAtTime(loud * strength, start);
      gain.gain.exponentialRampToValueAtTime(SILENT, start + seconds);
      gain.connect(to);
      return gain;
    };
    const hiss = (type: BiquadFilterType, frequency: number, Q: number, loud: number, seconds: number, start = at, to?: AudioNode) => {
      const source = new AudioBufferSourceNode(context, { buffer: this.noise });
      const gain = fade(loud, seconds, start, to);
      source.connect(new BiquadFilterNode(context, { type, frequency, Q })).connect(gain);
      source.start(start, Math.random() * 0.5, seconds);
      source.onended = () => gain.disconnect();
      return source;
    };
    const thump = (from: number, to: number, loud: number, seconds: number) => {
      const source = new OscillatorNode(context, { frequency: from });
      source.frequency.setValueAtTime(from, at);
      source.frequency.exponentialRampToValueAtTime(to, at + seconds * 0.3);
      const gain = fade(loud, seconds);
      source.connect(gain);
      source.start(at);
      source.stop(at + seconds);
      source.onended = () => gain.disconnect();
    };
    const ring = (type: OscillatorType, tones: [frequency: number, loud: number][], seconds: number) => {
      for (const [frequency, loud] of tones) {
        const source = new OscillatorNode(context, { type, frequency });
        const gain = fade(loud, seconds);
        source.connect(gain);
        source.start(at);
        source.stop(at + seconds);
        source.onended = () => gain.disconnect();
      }
    };
    switch (drum) {
      case "kick":
        thump(160, 46, 1.1, 0.34);
        break;
      case "snare":
        thump(230, 170, 0.45, 0.13);
        hiss("highpass", 1400, 0.7, 0.55, 0.19);
        break;
      case "clap":
        for (const late of [0, 0.011, 0.023]) hiss("bandpass", 1500, 1.3, 0.75, late < 0.02 ? 0.02 : 0.17, at + late);
        break;
      case "hat":
        for (const { level, at: began } of this.open) if (began < at) level.gain.setTargetAtTime(0, at, 0.004);
        hiss("highpass", 7500, 0.8, 0.32, 0.055);
        break;
      case "open": {
        const level = new GainNode(context);
        level.connect(this.out);
        const sounding = { level, at };
        this.open.push(sounding);
        hiss("highpass", 7000, 0.8, 0.3, 0.42, at, level).addEventListener("ended", () => {
          level.disconnect();
          this.open = this.open.filter((o) => o !== sounding);
        });
        break;
      }
      case "tom":
        thump(190, 92, 0.85, 0.4);
        break;
      case "rim":
        ring("triangle", [[1720, 0.5], [455, 0.4]], 0.035);
        break;
      case "cowbell":
        ring("square", [[562, 0.16], [845, 0.16]], 0.26);
    }
  }

  /** One of two woodblocks. Nobody plays them. They only answer. */
  block(which: 0 | 1, wait: number) {
    this.wake();
    const { context } = this;
    const at = context.currentTime + Math.max(0, wait);
    const pitch = [830, 1108][which];
    for (const [times, loud, seconds] of [[1, 0.9, 0.09], [2.42, 0.35, 0.035]]) {
      const source = new OscillatorNode(context, { frequency: pitch * times });
      const gain = new GainNode(context, { gain: 0 });
      gain.gain.setValueAtTime(loud, at);
      gain.gain.exponentialRampToValueAtTime(SILENT, at + seconds);
      source.connect(gain).connect(this.out);
      source.start(at);
      source.stop(at + seconds);
      source.onended = () => gain.disconnect();
    }
  }

  close() {
    this.stopTuning?.();
    this.stopAll();
    this.unplug();
    void this.live?.close();
  }
}
