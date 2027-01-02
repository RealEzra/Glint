import type { Deck } from "@/lib/local/deck";
import { HandSound } from "@/lib/local/handSound";
import { SongSound } from "@/lib/local/songSound";
import type { SoundRack } from "@/lib/local/soundRack";

/** The song stays in memory for this long after someone last touched it. */
const KEEP_MS = 120_000;

interface HandHost {
  rack: () => SoundRack | null;
  deck: () => Deck;
  /** The sound under the hand is there, so the song itself can be silent. */
  onSound: () => void;
}

/** Someone's hand on a playing record. It takes a moment until the song can be heard under it, so until then it only counts where it is. */
export class RecordHand {
  private host: HandHost;
  private song: SongSound;
  private sound: HandSound | null = null;
  private held: { deck: Deck; at: number; speed: number; since: number } | null = null;
  private timer: number | undefined;

  constructor(host: HandHost) {
    this.host = host;
    this.song = new SongSound(host);
  }

  /** The song is heard under the hand. */
  get heard(): boolean {
    return this.sound !== null;
  }

  /** In seconds of the song. Null while nobody holds it. */
  get position(): number | null {
    if (this.sound) return this.sound.position;
    const { held } = this;
    return held && Math.max(0, held.at + ((performance.now() - held.since) / 1000) * held.speed);
  }

  turn(speed: number, ramp?: number) {
    const deck = this.host.deck();
    if (this.held?.deck !== deck) {
      this.release();
      this.held = { deck, at: deck.positionMs / 1000, speed, since: performance.now() };
      void this.open(deck);
      return;
    }
    this.held = { deck, at: this.position!, speed, since: performance.now() };
    this.sound?.turn(speed, ramp);
  }

  private async open(deck: Deck) {
    window.clearTimeout(this.timer);
    const song = await this.song.read();
    const rack = this.host.rack();
    const into = rack?.into(deck.audio);
    if (!song || song === "too-long" || !rack || !into || this.held?.deck !== deck || this.sound) return;
    this.sound = new HandSound(rack.context, into, song.sound, this.position!, deck.level);
    this.sound.turn(this.held.speed);
    this.host.onSound();
  }

  setVolume(volume: number) {
    this.sound?.setVolume(volume);
  }

  /** Takes the hand away. Returns where the record is, or null when nobody held it. */
  release(): number | null {
    const at = this.held && this.position;
    this.held = null;
    this.sound?.stop();
    this.sound = null;
    window.clearTimeout(this.timer);
    this.timer = window.setTimeout(() => this.song.forget(), KEEP_MS);
    return at;
  }

  forget() {
    this.release();
    window.clearTimeout(this.timer);
    this.song.forget();
  }
}
