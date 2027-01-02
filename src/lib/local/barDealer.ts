import { asItWas, type Dealt, findBars, isAsItWas, placeAt, refit } from "@/lib/local/bars";
import type { Deck } from "@/lib/local/deck";
import { SongSound } from "@/lib/local/songSound";
import { type SongStudy, studySong } from "@/lib/local/songStudy";
import type { DeckStandIn, SoundRack } from "@/lib/local/soundRack";

const LOOK_MS = 30;
/** Bars are planned this far ahead, so a busy page doesn't make them late. In seconds. */
const AHEAD = 0.2;
/** Windows nobody sees are only asked once a second. */
const AHEAD_HIDDEN = 1.5;
/** Two bars overlap for this long, so nothing clicks. */
const EDGE = 0.006;
/** A bar starts this much before its first beat, or the drum there would lose its edge. */
const LEAD = 0.02;
/** The song's clock is read with small errors, so only this much of them counts. Larger ones are jumps. */
const SETTLE = 0.15;
const JUMP = 0.06;
/** A bar that would start this much too early or late is planned again. */
const MOST_OFF = 0.004;

interface DealHost {
  rack: () => SoundRack | null;
  deck: () => Deck;
  bpm: () => number | null;
  /** Bars will play soon, so they should sound like the song. */
  prepare: () => void;
}

interface Table {
  path: string;
  sound: AudioBuffer;
  study: SongStudy;
  /** Where each bar starts, and where the last one ends. */
  lines: number[];
  /** How many beats the bars were moved. */
  from: number;
}

/** What the tool shows. */
export interface BarTable extends Dealt {
  /** How loud each bar is, from 0 to 1. */
  loud: number[];
  from: number;
}

interface Heard {
  source: AudioBufferSourceNode;
  level: GainNode;
  place: number;
  /** On the audio clock. */
  at: number;
}

/**
 * Plays the song's bars in another order. The song itself goes on silently, so its position, its end and everything
 * that follows its beat stay right: at each place, another bar is heard.
 */
export class BarDealer {
  private host: DealHost;
  private song: SongSound;
  private table: Table | null = null;
  private dealt: Dealt = { order: [], locked: [] };
  /** The order of the last song, for someone who comes back. */
  private kept: (Dealt & { path: string; from: number }) | null = null;
  private deck: Deck | null = null;
  private standIn: DeckStandIn | null = null;
  private timer: number | undefined;
  private now: Heard | null = null;
  private next: Heard | null = null;
  /** Where the song was at a time on the audio clock. */
  private clock: { at: number; time: number; rate: number } | null = null;
  private volume = -1;
  private turn = 0;

  constructor(host: DealHost) {
    this.host = host;
    this.song = new SongSound(host);
  }

  /** Cuts the song that plays into bars. */
  async open(from = this.keptHere()?.from ?? 0): Promise<BarTable | "too-long" | "no-beat" | null> {
    const turn = ++this.turn;
    const song = await this.song.read();
    if (!song || song === "too-long") return song;
    const { path, sound } = song;
    const study = this.table?.path === path ? this.table.study : await studySong(sound, { bpm: this.host.bpm() ?? undefined });
    const lines = await findBars(study, sound.duration, from);
    if (turn !== this.turn || this.host.deck().track?.path !== path) return null;
    if (!lines) return "no-beat";
    const before = this.keptHere();
    this.table = { path, sound, study, lines, from };
    this.dealt = before ? refit(before, lines.length - 1) : { order: asItWas(lines.length - 1), locked: [] };
    this.keep();
    this.restart();
    return this.shown();
  }

  private keptHere() {
    const path = this.host.deck().track?.path;
    return this.kept?.path === path ? this.kept : null;
  }

  private keep() {
    const { table, dealt } = this;
    if (table) this.kept = { ...dealt, path: table.path, from: table.from };
  }

  private shown(): BarTable | null {
    const { table, dealt } = this;
    if (!table) return null;
    const { bars } = table.study;
    const loud = table.lines.slice(0, -1).map((at, i) => bars[Math.min(bars.length - 1, Math.floor(((at + table.lines[i + 1]) / 2 / table.sound.duration) * bars.length))] ?? 0);
    return { ...dealt, loud, from: table.from };
  }

  /** Another order. What's heard changes right away, on the same beat of the bar. */
  lay(dealt: Dealt) {
    if (!this.table) return;
    const { place } = this.now ?? { place: -1 };
    const same = place < 0 || this.dealt.order[place] === dealt.order[place];
    this.dealt = dealt;
    this.keep();
    // The one that's planned may be another one now
    this.drop(this.next);
    this.next = null;
    if (!same || !this.standIn || isAsItWas(dealt.order)) this.restart();
  }

  /** Whether bars are heard in place of the song. */
  get on(): boolean {
    return this.standIn !== null;
  }

  /** The place that's heard right now, or -1. */
  get place(): number {
    const { table, host } = this;
    const deck = host.deck();
    if (!table || deck.track?.path !== table.path) return -1;
    const at = placeAt(table.lines, deck.audio.currentTime - (host.rack()?.delay ?? 0) * deck.audio.playbackRate);
    return at < table.lines.length - 1 ? at : -1;
  }

  /** Where a place starts, in milliseconds. A little later, so rounding doesn't end up on the one before. */
  startMs(place: number): number {
    return (this.table?.lines[place] ?? 0) * 1000 + 2;
  }

  private restart() {
    this.end();
    const rack = this.host.rack();
    const deck = this.host.deck();
    // The song plays itself when nothing was dealt
    if (!this.table || !rack || isAsItWas(this.dealt.order) || deck.track?.path !== this.table.path) return;
    this.standIn = rack.standIn(deck.audio);
    if (!this.standIn) return;
    this.deck = deck;
    this.volume = -1;
    this.host.prepare();
    this.timer = window.setInterval(() => this.look(), LOOK_MS);
    this.look();
  }

  /** At another speed, songs keep their pitch by themselves, and bars need help with it. */
  setPitch(halfSteps: number) {
    this.standIn?.setPitch(halfSteps);
  }

  private look() {
    const { table, deck, standIn } = this;
    const rack = this.host.rack();
    if (!table || !deck || !standIn || !rack) return;
    // While songs blend, it goes on until its deck is let go
    if (deck.track?.path !== table.path) return this.end();
    const { audio } = deck;
    if (audio.volume !== this.volume) standIn.setVolume((this.volume = audio.volume));
    if (audio.paused || audio.seeking) return this.silence();
    const time = rack.context.currentTime;
    const rate = audio.playbackRate;
    const { clock } = this;
    const expected = clock && clock.at + (time - clock.time) * clock.rate;
    const off = expected === null ? Infinity : audio.currentTime - expected;
    const jumped = Math.abs(off) > JUMP;
    const at = jumped ? audio.currentTime : expected! + off * SETTLE;
    this.clock = { at, time, rate };
    if (jumped) this.silence(false);

    const { lines } = table;
    const place = placeAt(lines, at);
    if (!this.now) this.now = this.begin(rack, place, at, time, rate);
    else this.now.source.playbackRate.value = rate;
    // It may have started since the last look
    if (this.next && this.next.at <= time) {
      this.now = this.next;
      this.next = null;
      this.now.source.playbackRate.value = rate;
    }
    // A busy page can have missed a few
    const after = Math.max(this.now.place + 1, place);
    if (after >= lines.length) return;
    const starts = time + Math.max(0, (lines[after] - at) / rate - LEAD);
    if (this.next && Math.abs(this.next.at - starts) > MOST_OFF) {
      this.drop(this.next);
      this.next = null;
      this.hold(this.now, time);
    }
    if (this.next || starts > time + (document.hidden ? AHEAD_HIDDEN : AHEAD)) return;
    this.next = this.begin(rack, after, at + (starts - time) * rate, starts, rate);
    this.fade(this.now, this.next.at);
  }

  /** Starts what belongs on a place. `at` is where the song is then, which can be in the middle of a bar. */
  private begin(rack: SoundRack, place: number, at: number, time: number, rate: number): Heard {
    const { table, dealt, standIn } = this;
    const { lines, sound } = table!;
    // What's before the first bar and after the last one is the song itself
    const bar = place < 0 || place >= lines.length - 1 ? place : dealt.order[place];
    const offset = place < 0 ? at : lines[bar] + (at - lines[place]);
    const source = new AudioBufferSourceNode(rack.context, { buffer: sound, playbackRate: rate });
    const level = new GainNode(rack.context, { gain: 0 });
    source.connect(level).connect(standIn!.into);
    source.addEventListener("ended", () => level.disconnect());
    level.gain.setValueAtTime(0, time);
    level.gain.linearRampToValueAtTime(1, time + EDGE);
    source.start(time, Math.max(0, Math.min(sound.duration, offset)));
    return { source, level, place, at: time };
  }

  private fade({ source, level }: Heard, at: number) {
    level.gain.cancelScheduledValues(at);
    level.gain.setValueAtTime(1, at);
    level.gain.linearRampToValueAtTime(0, at + EDGE);
    source.stop(at + EDGE * 2);
  }

  /** Its end was planned, and now it's another one. */
  private hold({ source, level }: Heard, now: number) {
    level.gain.cancelScheduledValues(now);
    level.gain.setValueAtTime(1, now);
    // The last call counts
    source.stop(now + 3600);
  }

  private drop(heard: Heard | null) {
    if (!heard) return;
    const now = this.host.rack()!.context.currentTime;
    if (heard.at > now) {
      heard.level.gain.cancelScheduledValues(0);
      heard.source.stop();
      heard.level.disconnect();
    } else this.fade(heard, now);
  }

  private silence(forget = true) {
    this.drop(this.next);
    this.drop(this.now);
    this.now = this.next = null;
    if (forget) this.clock = null;
  }

  /** Gives the song back. */
  end() {
    window.clearInterval(this.timer);
    if (!this.standIn) return;
    this.silence();
    this.standIn.close();
    this.standIn = this.deck = null;
  }

  /** Lets go of everything in memory. The order is kept until another song is cut. */
  forget() {
    this.turn++;
    this.end();
    this.song.forget();
    this.table = null;
  }
}
