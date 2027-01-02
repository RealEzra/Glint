import { beatMs } from "@/lib/local/effects";
import { makeSentence, type Piece } from "@/lib/local/joinPieces";
import { beatNear, type PadHost, padWait, REST_MS, wrap } from "@/lib/local/padBoard";
import { SongSound } from "@/lib/local/songSound";
import type { PlayingPad } from "@/lib/local/soundRack";

const LOOK_MS = 40;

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

    const beat = beatMs(host.bpm()) / 1000;
    const { plan, joined } = makeSentence(sound, wanted, onBeat ? beat : null, (length) => rack.context.createBuffer(sound.numberOfChannels, length, sound.sampleRate));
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
