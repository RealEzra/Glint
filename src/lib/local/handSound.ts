/** A hand changes how fast the record moves this quickly, in seconds. */
const HAND_SECONDS = 0.02;
/** From one direction to the other. It's nearly silent there, because the record stands still. */
const SWAP_SECONDS = 0.004;
/** Slower than this, a record gets quieter. */
const FULL_SPEED = 0.25;
/** Browsers can't play backwards, so a part of the song is turned around for it: this much before a place, and after it. */
const BEFORE = 25;
const AFTER = 15;
/** A new part is made this long before the last one is over, in seconds of the song. */
const EDGE = 2;
const LOOK_MS = 250;

/** How far something gets in `passed` seconds, when its speed goes evenly from `v0` to `v1` within `ramp` seconds. */
export function travelled(v0: number, v1: number, ramp: number, passed: number): number {
  const turning = Math.min(Math.max(0, passed), ramp);
  const gained = ramp > 0 ? ((v1 - v0) * turning * turning) / (2 * ramp) : 0;
  return v0 * turning + gained + v1 * (Math.max(0, passed) - turning);
}

/** When the speed goes through zero on its way from `v0` to `v1`, in seconds. Null when it doesn't. */
export const turnsAt = (v0: number, v1: number, ramp: number) => (v0 * v1 < 0 ? (ramp * Math.abs(v0)) / (Math.abs(v0) + Math.abs(v1)) : null);

interface Playing {
  source: AudioBufferSourceNode;
  level: GainNode;
  backwards: boolean;
}

/** Plays a song at any speed, also backwards, as a record does under a hand. */
export class HandSound {
  private context: BaseAudioContext;
  private song: AudioBuffer;
  private volume: GainNode;
  private playing: Playing | null = null;
  /** The part that's turned around, in seconds of the song. */
  private turned: { from: number; to: number; sound: AudioBuffer } | null = null;
  /** Where it was at `since`, and how the speed changes from there. */
  private move: { at: number; since: number; v0: number; v1: number; ramp: number };
  private timer: number;

  constructor(context: BaseAudioContext, out: AudioNode, song: AudioBuffer, at: number, volume: number) {
    this.context = context;
    this.song = song;
    this.volume = new GainNode(context, { gain: volume });
    this.volume.connect(out);
    this.move = { at, since: context.currentTime, v0: 0, v1: 0, ramp: 0 };
    this.timer = window.setInterval(() => this.look(), LOOK_MS);
  }

  /** Where the needle is, in seconds of the song. */
  get position(): number {
    return this.placeAt(this.context.currentTime);
  }

  private placeAt(time: number): number {
    const { at, since, v0, v1, ramp } = this.move;
    return Math.max(0, Math.min(this.song.duration, at + travelled(v0, v1, ramp, time - since)));
  }

  private speedAt(time: number): number {
    const { since, v0, v1, ramp } = this.move;
    const part = ramp > 0 ? Math.min(1, (time - since) / ramp) : 1;
    return v0 + (v1 - v0) * part;
  }

  setVolume(volume: number) {
    this.volume.gain.setTargetAtTime(volume, this.context.currentTime, HAND_SECONDS);
  }

  /** 1 is how fast the record turns by itself, and less than 0 is backwards. */
  turn(speed: number, ramp = HAND_SECONDS) {
    const now = this.context.currentTime;
    const v0 = this.speedAt(now);
    this.move = { at: this.placeAt(now), since: now, v0, v1: speed, ramp };
    const turns = turnsAt(v0, speed, ramp);
    const backwards = speed < 0 || (speed === 0 && v0 < 0);
    if (turns === null && this.playing?.backwards === backwards) this.steer(this.playing, now, Math.abs(v0), now + ramp, Math.abs(speed));
    else {
      const at = now + (turns ?? 0);
      if (this.playing && turns !== null) this.steer(this.playing, now, Math.abs(v0), at, 0);
      this.begin(backwards, at, turns === null ? Math.abs(v0) : 0, now + ramp, Math.abs(speed));
    }
  }

  private steer({ source, level }: Playing, from: number, v0: number, to: number, v1: number) {
    const { playbackRate } = source;
    playbackRate.cancelScheduledValues(from);
    playbackRate.setValueAtTime(v0, from);
    playbackRate.linearRampToValueAtTime(v1, Math.max(to, from + 0.001));
    level.gain.cancelScheduledValues(from);
    level.gain.setValueAtTime(Math.min(1, v0 / FULL_SPEED), from);
    level.gain.linearRampToValueAtTime(Math.min(1, v1 / FULL_SPEED), Math.max(to, from + 0.001));
  }

  private begin(backwards: boolean, at: number, v0: number, to: number, v1: number) {
    this.end(at);
    const place = this.placeAt(at);
    const sound = backwards ? this.turnedAt(place) : null;
    const source = new AudioBufferSourceNode(this.context, { buffer: sound?.sound ?? this.song, playbackRate: v0 });
    const playing: Playing = { source, level: new GainNode(this.context, { gain: 0 }), backwards };
    source.connect(playing.level).connect(this.volume);
    source.addEventListener("ended", () => playing.level.disconnect());
    source.start(at, sound ? sound.to - place : place);
    this.playing = playing;
    this.steer(playing, at, v0, to, v1);
  }

  private end(at: number) {
    if (!this.playing) return;
    const { source, level } = this.playing;
    this.playing = null;
    level.gain.setTargetAtTime(0, at, SWAP_SECONDS / 3);
    source.stop(at + SWAP_SECONDS * 2);
  }

  /** The song backwards around a place. Scratching goes back and forth there many times. */
  private turnedAt(place: number) {
    const has = this.turned;
    if (has && place <= has.to && (place >= has.from + EDGE || has.from === 0)) return has;
    const { sampleRate, numberOfChannels, length } = this.song;
    const from = Math.max(0, Math.round((place - BEFORE) * sampleRate));
    const to = Math.min(length, Math.round((place + AFTER) * sampleRate));
    const sound = this.context.createBuffer(numberOfChannels, Math.max(1, to - from), sampleRate);
    for (let c = 0; c < numberOfChannels; c++) sound.copyToChannel(this.song.getChannelData(c).slice(from, to).reverse(), c);
    return (this.turned = { from: from / sampleRate, to: to / sampleRate, sound });
  }

  /** Goes on with the part before, when it's far back. */
  private look() {
    const { playing, turned } = this;
    if (!playing?.backwards || !turned || turned.from === 0 || this.position > turned.from + EDGE) return;
    const now = this.context.currentTime;
    const speed = this.speedAt(now);
    this.move = { at: this.placeAt(now), since: now, v0: speed, v1: speed, ramp: 0 };
    this.begin(true, now, Math.abs(speed), now, Math.abs(speed));
  }

  /** Lets go of it. What's heard fades within a moment. */
  stop() {
    window.clearInterval(this.timer);
    this.end(this.context.currentTime);
    window.setTimeout(() => this.volume.disconnect(), 200);
  }
}
