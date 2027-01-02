import { findBeat, onsetsOf } from "@/lib/local/beatMatch";
import { beatMs } from "@/lib/local/effects";
import type { Deck } from "@/lib/local/deck";
import { makeSentence, type Piece } from "@/lib/local/joinPieces";
import { PADS } from "@/lib/local/pads";
import { SongSound } from "@/lib/local/songSound";
import type { PlayingPad, SoundRack } from "@/lib/local/soundRack";

export { PADS };
/** How many beats one pad can hold. */
export const PAD_BEATS = [0.5, 1, 2] as const;
export type PadBeats = (typeof PAD_BEATS)[number];

/** This much around the place is looked through for the beat. */
const LOOK_SECONDS = 8;
const HOP_SECONDS = 0.01;
/** Pads start with the next quarter of a beat. */
const STEPS_PER_BEAT = 4;
/** Someone who presses this late meant the step that just passed. */
const LATE_SECONDS = 0.035;
const EDGE_SECONDS = 0.003;
/** Bars in the picture of one pad. */
const BARS = 22;
/** After a pad was played in a paused song, the speakers are let go. */
export const REST_MS = 2500;
/** How many cuts of one song stay in memory. */
const MOST_CUTS = 16;

/** A sentence of sung words that takes the place of one piece. */
export interface PadWords {
  pad: number;
  text: string;
  pieces: Piece[];
  onBeat: boolean;
}

export interface PadCut {
  /** Where the first pad starts, in seconds of the song. */
  start: number;
  /** How long one pad is, in seconds. */
  each: number;
  beats: PadBeats;
  /** How loud each piece of each pad is, from 0 to 1. */
  shapes: number[][];
  words?: PadWords[];
}
type CutPlan = Pick<PadCut, "start" | "each" | "beats" | "words">;

export const wrap = (value: number, period: number) => ((value % period) + period) % period;

/** The eight pieces that end with the last beat before `now`. Close to the start of a song they begin with its first beat. */
export function cutBefore(now: number, bpm: number, beatAt: number, beats: number): { start: number; each: number } {
  const beat = 60 / bpm;
  const each = beat * beats;
  const start = now - wrap(now - beatAt, beat) - PADS * each;
  // Rounding would otherwise skip a beat that's right at the start
  return { start: start < -0.001 ? wrap(beatAt, beat) : Math.max(0, start), each };
}

/** How many seconds to wait, with the next step in `untilNext` seconds and one step every `step`. */
export const padWait = (untilNext: number, step: number) => (step - untilNext < Math.min(LATE_SECONDS, step / 3) ? 0 : untilNext);

/** The loudest parts of a sound, for a picture of it. The loudest of all is 1. */
export function shapesOf(samples: Float32Array, pieces: number, bars: number): number[][] {
  const each = samples.length / pieces / bars;
  const peaks = Array.from({ length: pieces * bars }, (_, i) => {
    let most = 0;
    for (let at = Math.floor(i * each); at < Math.min(samples.length, (i + 1) * each); at++) most = Math.max(most, Math.abs(samples[at]));
    return most;
  });
  const top = Math.max(0.001, ...peaks);
  return Array.from({ length: pieces }, (_, i) => peaks.slice(i * bars, (i + 1) * bars).map((peak) => Math.round((peak / top) * 100) / 100));
}

export interface PadHost {
  /** Makes the sound go through the rack, or gives null when that can't be done. */
  rack: () => SoundRack | null;
  deck: () => Deck;
  bpm: () => number | null;
  rate: () => number;
  playing: () => boolean;
  /** Pieces of the song will play soon, so they should sound like it. */
  prepare?: () => void;
}

export interface PadOptions {
  /** Goes around for as long as it's held. */
  repeat: boolean;
  backwards: boolean;
  /** Waits for the song's next step. */
  onBeat?: boolean;
  /** Starts when the song gets here instead, in milliseconds. */
  atMs?: number;
}

/** What's heard of the pads. `at` is the place in the song, in milliseconds. */
export type PadMove = { at: number } & (
  | { cut: CutPlan }
  | { pad: number; repeat: boolean; backwards: boolean }
  | { up: number }
);

interface Pieces {
  path: string;
  bpm: number;
  beatAt: number;
  cut: PadCut;
  forwards: AudioBuffer[];
  backwards: AudioBuffer[];
}

/** Eight pieces of the song to play by hand. The song goes on silently, so it's still in the right place afterwards. */
export class PadBoard {
  private host: PadHost;
  private song: SongSound;
  private pieces: Pieces | null = null;
  /** Earlier cuts of this song, for remixes that go back to them. */
  private earlier = new Map<string, Pieces>();
  private now: { pad: number; sound: PlayingPad; loops: boolean } | null = null;
  private restTimer: number | undefined;
  /** Goes up with each new cut, so a slow one doesn't replace a newer one. */
  private turn = 0;
  /** What's done to the song is being written down, or done again. The song has to keep its time for that. */
  remixing = false;
  /** Who has the pads in front of them. They stay in memory until both are gone. */
  inStudio = false;
  onPhone = false;
  /** Which pad is heard. */
  onChange: (pad: number | null) => void = () => {};
  /** Other pieces are on the pads now. */
  onCut: (cut: PadCut) => void = () => {};
  /** Someone cuts or plays. */
  onMove: (move: PadMove) => void = () => {};

  constructor(host: PadHost) {
    this.host = host;
    this.song = new SongSound(host);
  }

  /** Where the song is. */
  get positionMs(): number {
    return this.host.deck().positionMs;
  }

  get rate(): number {
    return this.host.rate();
  }

  /** How long a beat is now. */
  get beatMs(): number {
    return beatMs(this.host.bpm()) / this.host.rate();
  }

  /** What's on the pads, when it's from the song that plays. */
  get shown(): PadCut | null {
    return this.pieces && this.pieces.path === this.host.deck().track?.path ? this.pieces.cut : null;
  }

  /** What's on the pads. */
  get cutNow(): CutPlan | null {
    if (!this.pieces) return null;
    const { start, each, beats, words } = this.pieces.cut;
    return { start, each, beats, ...(words && { words }) };
  }

  /**
   * Cuts what was just heard, or the part from a place on. Without `each`, pads are as long as the song's beats say.
   * Sentences go on top of their pads. Null when the song can't be read, or something newer came.
   */
  async cut(beats: PadBeats, part?: { start: number; each?: number }, words: PadWords[] = []): Promise<PadCut | "too-long" | null> {
    const start = part?.start;
    const { host } = this;
    const turn = ++this.turn;
    const now = host.deck().positionMs / 1000;
    const rack = host.rack();
    const song = await this.song.read();
    if (!rack || !song || song === "too-long") return song && "too-long";
    if (turn !== this.turn) return null;
    const { path, sound } = song;
    if (this.pieces?.path !== path) this.earlier.clear();
    const bpm = 60_000 / beatMs(host.bpm());
    const beatAt = beatNear(sound, start ?? now, bpm);
    const cut = start === undefined ? cutBefore(now, bpm, beatAt, beats) : { start, each: part?.each ?? (60 / bpm) * beats };
    const all = mono(sound, cut.start, cut.each * PADS);
    const piece = (i: number, backwards: boolean) => copyPiece(rack.context, sound, cut.start + i * cut.each, cut.each, backwards);
    const both = [false, true].map((backwards) => Array.from({ length: PADS }, (_, i) => piece(i, backwards)));
    const shapes = shapesOf(all, PADS, BARS);
    for (const { pad, pieces, onBeat } of words) {
      const { joined } = makeSentence(sound, pieces, onBeat ? 60 / bpm : null, (length) => rack.context.createBuffer(sound.numberOfChannels, length, sound.sampleRate));
      both[0][pad] = joined;
      both[1][pad] = copyPiece(rack.context, joined, 0, joined.duration, true);
      [shapes[pad]] = shapesOf(mono(joined, 0, joined.duration), 1, BARS);
    }
    const pieces: Pieces = { path, bpm, beatAt, cut: { ...cut, beats, shapes, ...(words.length > 0 && { words }) }, forwards: both[0], backwards: both[1] };
    this.earlier.set(keyOf(pieces.cut), pieces);
    for (const key of this.earlier.keys()) if (this.earlier.size > MOST_CUTS) this.earlier.delete(key);
    this.put(pieces);
    host.prepare?.();
    return pieces.cut;
  }

  /** Goes back to an earlier cut right away. */
  use(cut: Omit<CutPlan, "beats">) {
    const pieces = this.earlier.get(keyOf(cut));
    if (pieces && pieces !== this.pieces) this.put(pieces);
  }

  private put(pieces: Pieces) {
    this.stop();
    this.pieces = pieces;
    this.onCut(pieces.cut);
    this.onMove({ at: this.positionMs, cut: this.cutNow! });
  }

  press(pad: number, { repeat, backwards, onBeat = false, atMs }: PadOptions) {
    const { host, pieces } = this;
    const deck = host.deck();
    const rack = host.rack();
    if (!pieces || !rack || deck.track?.path !== pieces.path) return;
    window.clearTimeout(this.restTimer);
    const playing = host.playing();
    if (!playing) rack.resume();
    const step = 60 / pieces.bpm / STEPS_PER_BEAT;
    const { currentTime } = deck.audio;
    const wait = !playing ? 0 : atMs !== undefined ? Math.max(0, atMs / 1000 - currentTime) : onBeat ? padWait(wrap(pieces.beatAt - currentTime, step), step) : 0;
    const sound = rack.playPad((backwards ? pieces.backwards : pieces.forwards)[pad], { volume: deck.audio.volume, rate: host.rate(), loops: repeat, wait: wait / host.rate() });
    const mine = { pad, sound, loops: repeat };
    this.now = mine;
    this.onChange(pad);
    this.onMove({ at: (currentTime + wait) * 1000, pad, repeat, backwards });
    sound.onEnd(() => {
      if (this.now !== mine) return;
      this.quiet();
      if (!host.playing()) this.restTimer = window.setTimeout(() => host.playing() || rack.rest(), REST_MS);
    });
  }

  /** Only repeating pads end here, now or when the song gets to `atMs`. The others play to their end. */
  release(pad: number, atMs?: number) {
    if (this.now?.pad !== pad || !this.now.loops) return;
    const { positionMs } = this;
    this.now.sound.stop(atMs === undefined || !this.host.playing() ? 0 : Math.max(0, atMs - positionMs) / 1000 / this.host.rate());
    this.onMove({ at: atMs ?? positionMs, up: pad });
  }

  /** Whether there are pieces to play. */
  get ready(): boolean {
    return this.pieces !== null;
  }

  setVolume(volume: number) {
    this.now?.sound.setVolume(volume);
  }

  /** Right away, because a sound never ends while the speakers rest. */
  stop() {
    this.now?.sound.stop();
    if (this.now) this.quiet();
  }

  private quiet() {
    this.now = null;
    this.onChange(null);
  }

  /** Lets go of everything in memory. */
  forget() {
    this.turn++;
    this.stop();
    this.song.forget();
    this.pieces = null;
    this.earlier.clear();
  }
}

const keyOf = ({ start, each, words }: Omit<CutPlan, "beats">) => `${start.toFixed(4)} ${each.toFixed(4)} ${JSON.stringify(words ?? [])}`;

function mono(sound: AudioBuffer, start: number, seconds: number): Float32Array {
  const from = Math.max(0, Math.round(start * sound.sampleRate));
  const out = new Float32Array(Math.round(seconds * sound.sampleRate));
  for (let c = 0; c < sound.numberOfChannels; c++) {
    const data = sound.getChannelData(c);
    for (let i = 0; i < out.length; i++) out[i] += (data[from + i] ?? 0) / sound.numberOfChannels;
  }
  return out;
}

/** Where a beat is, in seconds of the song. Without a clear one, the place itself counts as one. */
export function beatNear(sound: AudioBuffer, at: number, bpm: number): number {
  const from = Math.max(0, at - LOOK_SECONDS);
  const onsets = onsetsOf(mono(sound, from, LOOK_SECONDS * 1.5), sound.sampleRate, HOP_SECONDS);
  return findBeat(onsets.map((strength, i) => ({ at: from + (i + 0.5) * HOP_SECONDS, strength })), bpm) ?? at;
}

function copyPiece(context: BaseAudioContext, sound: AudioBuffer, start: number, seconds: number, backwards: boolean): AudioBuffer {
  const { sampleRate, numberOfChannels } = sound;
  const length = Math.max(1, Math.round(seconds * sampleRate));
  const from = Math.round(start * sampleRate);
  const piece = context.createBuffer(numberOfChannels, length, sampleRate);
  const edge = Math.min(length / 2, EDGE_SECONDS * sampleRate);
  for (let c = 0; c < numberOfChannels; c++) {
    const [data, out] = [sound.getChannelData(c), piece.getChannelData(c)];
    for (let i = 0; i < length; i++) {
      // Its ends are silent, so it doesn't click when it goes around
      const soft = Math.min(1, i / edge, (length - 1 - i) / edge);
      out[i] = (data[from + (backwards ? length - 1 - i : i)] ?? 0) * soft;
    }
  }
  return piece;
}
