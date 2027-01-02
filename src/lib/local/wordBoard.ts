import { beatMs } from "@/lib/local/effects";
import { beatNear, type PadHost, padWait, REST_MS, wrap } from "@/lib/local/padBoard";
import { SongSound } from "@/lib/local/songSound";
import type { PlayingPad } from "@/lib/local/soundRack";

/** A sung word, or a whole line. In seconds of the song. */
export interface Piece {
  start: number;
  end: number;
}

/** A little more on both sides, because voices start before they're loud. */
const AROUND = 0.02;
const FADE_IN = 0.004;
const FADE_OUT = 0.015;
/** Words start with every half beat. One that ends this much of it too late is cut a little shorter. */
const STEPS_PER_BEAT = 2;
const OVER = 0.25;
const LOOK_MS = 40;

/** Where each piece starts and how long it lasts, one after another or on the steps of a beat. All in seconds. */
export function layOut(pieces: Piece[], beat: number | null): { parts: { at: number; seconds: number }[]; length: number } {
  const parts: { at: number; seconds: number }[] = [];
  const step = beat && beat / STEPS_PER_BEAT;
  let end = 0;
  for (const piece of pieces) {
    const at = step ? Math.max(0, Math.ceil(end / step - OVER)) * step : end;
    const last = parts[parts.length - 1];
    if (last) last.seconds = Math.min(last.seconds, at - last.at);
    const seconds = Math.max(0.03, piece.end - piece.start);
    parts.push({ at, seconds });
    end = at + seconds;
  }
  // Going around stays on the beat too
  const length = beat ? Math.max(1, Math.ceil(end / beat - OVER / STEPS_PER_BEAT)) * beat : end;
  const last = parts[parts.length - 1];
  if (last) last.seconds = Math.min(last.seconds, length - last.at);
  return { parts, length };
}

/** Puts pieces of a song into one sound, each with soft edges. */
export function joinPieces(song: AudioBuffer, pieces: Piece[], { parts, length }: ReturnType<typeof layOut>, make: (length: number) => AudioBuffer): AudioBuffer {
  const { sampleRate } = song;
  const joined = make(Math.max(1, Math.round(length * sampleRate)));
  for (let c = 0; c < song.numberOfChannels; c++) {
    const from = song.getChannelData(c);
    const to = joined.getChannelData(c);
    parts.forEach(({ at, seconds }, i) => {
      const start = Math.round(pieces[i].start * sampleRate);
      const place = Math.round(at * sampleRate);
      const size = Math.round(seconds * sampleRate);
      for (let k = 0; k < size && place + k < to.length; k++) {
        const soft = Math.min(1, k / sampleRate / FADE_IN, (size - k) / sampleRate / FADE_OUT);
        to[place + k] += (from[start + k] ?? 0) * soft;
      }
    });
  }
  return joined;
}

/** Plays sung words in any order. The song goes on silently, so it's still in the right place afterwards. */
export class WordBoard {
  private host: PadHost;
  private song: SongSound;
  private now: PlayingPad | null = null;
  private timer: number | undefined;
  private restTimer: number | undefined;
  private turn = 0;
  /** Whether someone opened it for this song. */
  ready = false;
  /** Which piece is heard, or null once it's over. */
  onChange: (piece: number | null) => void = () => {};

  constructor(host: PadHost) {
    this.host = host;
    this.song = new SongSound(host);
  }

  /** Reads the song ahead, so the first word comes right away. */
  async open(): Promise<"too-long" | "ready" | null> {
    const song = await this.song.read();
    this.ready = true;
    this.host.prepare?.();
    return typeof song === "object" ? song && "ready" : song;
  }

  /** False when the song can't be read. */
  async play(wanted: Piece[], { onBeat = false, repeat = false } = {}): Promise<boolean> {
    const turn = ++this.turn;
    const song = await this.song.read();
    const { host } = this;
    const rack = host.rack();
    if (!rack || !song || song === "too-long") return false;
    if (turn !== this.turn || wanted.length === 0) return true;
    const { sound } = song;
    window.clearTimeout(this.restTimer);
    const deck = host.deck();
    const playing = host.playing();
    if (!playing) rack.resume();

    const pieces = wanted.map(({ start, end }) => ({ start: Math.max(0, start - AROUND), end: Math.min(sound.duration, end + AROUND) }));
    const beat = beatMs(host.bpm()) / 1000;
    const plan = layOut(pieces, onBeat ? beat : null);
    const joined = joinPieces(sound, pieces, plan, (length) => rack.context.createBuffer(sound.numberOfChannels, length, sound.sampleRate));
    const { currentTime } = deck.audio;
    const rate = host.rate();
    const wait = onBeat && playing ? padWait(wrap(beatNear(sound, currentTime, 1 / (beat / 60)) - currentTime, beat), beat) / rate : 0;
    const mine = rack.playPad(joined, { volume: deck.audio.volume, rate, loops: repeat, wait });
    this.now = mine;

    const startsAt = performance.now() + (wait + rack.delay) * 1000;
    let shown = -1;
    const look = () => {
      const passed = ((performance.now() - startsAt) / 1000) * rate;
      if (passed < 0) return;
      const at = repeat ? passed % plan.length : passed;
      const piece = plan.parts.findIndex((p) => at >= p.at && at < p.at + p.seconds);
      // Between two words, the last one stays lit
      if (piece < 0 || piece === shown) return;
      shown = piece;
      this.onChange(piece);
    };
    window.clearInterval(this.timer);
    this.timer = window.setInterval(look, LOOK_MS);
    look();
    mine.onEnd(() => {
      if (this.now !== mine) return;
      this.quiet();
      if (!host.playing()) this.restTimer = window.setTimeout(() => host.playing() || rack.rest(), REST_MS);
    });
    return true;
  }

  setVolume(volume: number) {
    this.now?.setVolume(volume);
  }

  stop() {
    this.turn++;
    this.now?.stop();
    if (this.now) this.quiet();
  }

  private quiet() {
    this.now = null;
    window.clearInterval(this.timer);
    this.onChange(null);
  }

  /** Lets go of everything in memory. */
  forget() {
    this.stop();
    this.ready = false;
    this.song.forget();
  }
}
