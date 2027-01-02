import { BeatListener } from "@/lib/local/beatListener";
import { beatMs, type Effects } from "@/lib/local/effects";
import type { Deck } from "@/lib/local/deck";
import type { SoundRack } from "@/lib/local/soundRack";
import { type ArpBeats, type ArpOrder, arpAt } from "@/lib/studio/arpeggio";
import { type Drum, DRUMS, Instrument, type Voice } from "@/lib/studio/instrument";
import { BeatClock, type LoopEvent, LoopStation } from "@/lib/studio/loopStation";
import { chromaOf, keyFrom, moveKey, type MusicKey } from "@/lib/studio/musicKey";

const LISTEN_MS = 150;
/** Notes from longer ago count less and less, because songs can change their key. */
const FORGET = 0.996;
/** How many looks it takes until there's enough of the song. */
const ENOUGH = 40;
const GRID_EVERY = 3;
/** How much of a small correction to the beat is taken at once, so drums stay even. */
const CORRECT = 0.25;
const SAMPLES = 16384;

const DRUM_LOOK_MS = 25;
const DRUM_AHEAD_SECONDS = 0.12;

/** A song's position comes in small jumps. Notes that are off by less than this are evened out. */
const UNEVEN_SECONDS = 0.045;
/** When to play a note that should come `step` after the one `before`, all in seconds. */
export function evenOut(due: number, before: number | null, step: number): number {
  const even = before === null ? due : before + step;
  return Math.abs(due - even) < UNEVEN_SECONDS ? even + (due - even) * CORRECT : due;
}

/** Each note of an arpeggio ends a little before the next one. */
const ARP_PART = 0.85;

export interface Arpeggio {
  /** From low to high. */
  notes: number[];
  order: ArpOrder;
  beats: ArpBeats;
  voice: Voice;
  cents: number;
  strength: number;
}

interface AlongHost {
  rack: () => SoundRack | null;
  deck: () => Deck;
  bpm: () => number | null;
  rate: () => number;
  playing: () => boolean;
  effects: () => Effects;
}

/** How many half steps higher a song sounds because it plays faster. */
const higherBy = ({ audio }: Deck) => (audio.preservesPitch ? 0 : 12 * Math.log2(Math.max(0.1, audio.playbackRate)));

/** The next place of a drum in the song, in seconds, that wasn't played yet. */
export function nextHit(now: number, beatAt: number, step: number, last: number | null): number {
  const from = last === null ? now : Math.max(now, last + step * 0.5);
  return beatAt + Math.ceil((from - beatAt) / step - 1e-6) * step;
}

type Grid = { bpm: number; beatAt: number };

/** Follows the beat without jumping, as long as the tempo is about the same. */
export function followGrid(before: Grid | null, heard: Grid | null): Grid | null {
  if (!before || !heard) return heard ?? before;
  if (Math.abs(heard.bpm / before.bpm - 1) > 0.02) return heard;
  const beat = 60 / heard.bpm;
  // The same beat, counted from near the new one
  const same = before.beatAt + Math.round((heard.beatAt - before.beatAt) / (60 / before.bpm)) * (60 / before.bpm);
  const off = heard.beatAt - same;
  return { bpm: heard.bpm, beatAt: Math.abs(off) > beat / 4 ? heard.beatAt : same + off * CORRECT };
}

/** Hears a song's key and beat, so an instrument can play along with it. */
export class PlayAlong {
  private host: AlongHost;
  private instrument: Instrument | null = null;
  private ear: { path: string; deck: Deck; beat: BeatListener; tap: NonNullable<ReturnType<SoundRack["listenTo"]>>; chroma: number[]; looks: number; visits: number; grid: Grid | null } | null = null;
  private beatTimer = 0;
  private earTimer = 0;
  /** How many listen for the key and beat. */
  private ears = 0;
  private unhear: () => void = () => {};
  /** Where each drum that goes on was hit last, in seconds of the song. */
  private beating = new Map<Drum, number | null>();
  private arp: (Arpeggio & { step: number; before: number | null; last: number | null; due: number | null; inSong: boolean }) | null = null;
  /** What the song's own notes say. */
  private heard: MusicKey | null = null;
  readonly loops = new LoopStation();
  private counter = new BeatClock();
  onChange: () => void = () => {};
  /** A drum is heard now. */
  onHit: (drum: Drum) => void = () => {};
  /** A note of the arpeggio is heard now. */
  onStep: (note: number) => void = () => {};

  constructor(host: AlongHost) {
    this.host = host;
  }

  open() {
    if (this.instrument) return;
    this.instrument = new Instrument();
    this.unhear = this.hear();
    this.beatTimer = window.setInterval(() => this.beat(), DRUM_LOOK_MS);
  }

  /** Listens for the song's key and beat until the function it returns is called. */
  hear(): () => void {
    if (this.ears++ === 0) this.earTimer = window.setInterval(() => this.listen(), LISTEN_MS);
    let gone = false;
    return () => {
      if (gone) return;
      gone = true;
      if (--this.ears > 0) return;
      window.clearInterval(this.earTimer);
      this.deafen();
    };
  }

  get bpm(): number | null {
    return this.host.bpm();
  }

  /** How far what's heard is past the nearest beat, from -0.5 to 0.5. `ago` is in seconds and below 0 for earlier. */
  beatOff(ago: number): number | null {
    const grid = this.ear?.grid;
    if (!grid || !this.host.playing()) return null;
    const heard = this.host.deck().audio.currentTime + (ago - (this.host.rack()?.delay ?? 0)) * this.host.rate();
    const beats = ((heard - grid.beatAt) / 60) * grid.bpm;
    return beats - Math.round(beats);
  }

  close() {
    window.clearInterval(this.beatTimer);
    this.unhear();
    this.beating.clear();
    this.arp = null;
    this.loops.rest();
    this.instrument?.close();
    this.instrument = null;
    this.onChange = () => {};
    this.onHit = () => {};
    this.onStep = () => {};
  }

  get sound(): Instrument | null {
    return this.instrument;
  }

  private deafen() {
    this.ear?.beat.stop();
    this.ear?.tap.stop();
    this.ear = null;
    this.heard = null;
  }

  private listen() {
    const deck = this.host.deck();
    const path = deck.track?.path;
    if (this.ear && (this.ear.path !== path || this.ear.deck !== deck)) {
      this.deafen();
      this.onChange();
    }
    if (!path || !this.host.playing()) return;
    if (!this.ear) {
      const rack = this.host.rack();
      const tap = rack?.listenTo(deck.audio, SAMPLES);
      if (rack && tap) this.ear = { path, deck, tap, beat: new BeatListener(rack, deck), chroma: new Array<number>(12).fill(0), looks: 0, visits: 0, grid: null };
      return;
    }
    const { ear } = this;
    const bpm = this.host.bpm();
    if (++ear.visits % GRID_EVERY === 0 && bpm) {
      const beatAt = ear.beat.beatAt(bpm);
      ear.grid = followGrid(ear.grid, beatAt === null ? null : { bpm, beatAt });
    }
    const chroma = chromaOf(ear.tap.spectrum(), ear.tap.sampleRate, higherBy(deck));
    const all = chroma.reduce((sum, v) => sum + v, 0);
    if (all <= 0) return;
    ear.looks++;
    // Loud and quiet parts count the same
    ear.chroma = ear.chroma.map((v, i) => v * FORGET + chroma[i] / all);
    if (ear.looks < ENOUGH || ear.looks % 5 !== 0) return;
    const heard = keyFrom(ear.chroma);
    if (!heard || (heard.root === this.heard?.root && heard.minor === this.heard.minor)) return;
    this.heard = heard;
    this.onChange();
  }

  /** The key the song has in the speakers right now, from its own key. */
  key(own: MusicKey | null): { key: MusicKey; cents: number; heard: boolean } | null {
    const key = own ?? this.heard;
    return key && { ...moveKey(key, higherBy(this.host.deck()) + this.host.effects().pitch), heard: !own };
  }

  /** How many beats have gone by, for loops. */
  get beats(): number {
    return this.counter.beats;
  }

  /** The beat's length in the song's own time, and how fast that goes by. */
  private get tempo() {
    return { beat: beatMs(this.ear?.grid?.bpm ?? this.host.bpm()) / 1000, rate: this.host.rate() };
  }

  /** The song is on its way to the speakers for longer than what's played here. */
  private get late(): number {
    return this.host.playing() ? (this.host.rack()?.delay ?? 0) - (this.instrument?.delay ?? 0) : 0;
  }

  /** At which beat something is heard that's played in `wait` seconds. */
  private heardAt(wait: number): number {
    const { beat, rate } = this.tempo;
    return this.beats + ((wait - this.late) * rate) / beat;
  }

  play(note: number, voice: Voice, cents: number, strength: number) {
    this.instrument?.play(note, voice, { cents, strength });
    this.loops.played({ note, voice, cents, strength }, this.heardAt(0));
  }

  stop(note: number) {
    this.instrument?.stop(note);
    this.loops.ended(note, this.heardAt(0));
  }

  private hit(drum: Drum, wait = 0) {
    this.instrument?.hit(drum, wait);
    this.loops.played({ drum }, this.heardAt(wait));
  }

  private runLoops() {
    const { host, instrument, tempo: { beat, rate } } = this;
    if (!instrument) return;
    // Without the song, they go on at the same speed
    if (host.playing()) this.counter.tick(host.deck(), host.deck().audio.currentTime, beat, this.ear?.grid?.beatAt ?? null);
    else this.counter.tick(instrument, instrument.context.currentTime, beat / rate, null);
    const seconds = beat / rate;
    this.loops.run(this.beats, this.beats + (DRUM_AHEAD_SECONDS * 2) / seconds, ({ sound, length }: LoopEvent, beats) => {
      const wait = beats * seconds + this.late;
      if ("drum" in sound) instrument.hit(sound.drum, wait);
      else instrument.pluck(sound.note, sound.voice, { cents: sound.cents, strength: sound.strength, wait, length: length * seconds });
      window.setTimeout(() => this.instrument && ("drum" in sound ? this.onHit(sound.drum) : this.onStep(sound.note)), Math.max(0, wait * 1000));
    });
  }

  /** Goes on from note to note until it's null. The first one is heard right away. */
  setArpeggio(arp: Arpeggio | null) {
    if (!arp || arp.notes.length === 0) {
      this.arp = null;
      return;
    }
    if (this.arp) {
      Object.assign(this.arp, arp);
      return;
    }
    const inSong = this.host.playing();
    this.arp = { ...arp, step: 0, before: null, last: this.clock(inSong), due: null, inSong };
    this.step(0);
  }

  /** In seconds. Without a song, it's the instrument's own. */
  private clock(inSong: boolean): number {
    return inSong ? this.host.deck().audio.currentTime : (this.instrument?.context.currentTime ?? 0);
  }

  private step(wait: number) {
    const { arp, instrument } = this;
    if (!arp || !instrument) return;
    const at = arpAt(arp.order, arp.notes.length, arp.step++, arp.before, Math.random);
    arp.before = at;
    const note = arp.notes[at];
    const { voice, cents, strength } = arp;
    const beats = arp.beats * ARP_PART;
    instrument.pluck(note, voice, { cents, strength, wait, length: (this.tempo.beat / this.tempo.rate) * beats });
    this.loops.played({ note, voice, cents, strength }, this.heardAt(wait), beats);
    window.setTimeout(() => this.arp && this.onStep(note), Math.max(0, wait * 1000));
  }

  private arpeggiate() {
    const { arp, host, instrument } = this;
    if (!arp || !instrument) return;
    const inSong = host.playing();
    const now = this.clock(inSong);
    // Another clock, or the song went somewhere else
    if (inSong !== arp.inSong || (arp.last !== null && Math.abs(now - arp.last) > 3)) arp.last = null;
    arp.inSong = inSong;
    // In the instrument's own time, the song's speed is part of the beat
    const rate = inSong ? this.tempo.rate : 1;
    const grid = inSong ? this.ear?.grid : null;
    const step = (this.tempo.beat / (inSong ? 1 : this.tempo.rate)) * arp.beats;
    const at = nextHit(now, grid?.beatAt ?? arp.last ?? now, step, arp.last);
    if ((at - now) / rate > DRUM_AHEAD_SECONDS) return;
    arp.last = at;
    const { currentTime } = instrument.context;
    arp.due = evenOut(currentTime + (at - now) / rate + this.late, arp.due, step / rate);
    this.step(arp.due - currentTime);
  }

  /** Starts a drum right away. It goes on in the song's time until `endBeat`. */
  startBeat(drum: Drum) {
    this.beating.set(drum, this.host.deck().audio.currentTime);
    this.hit(drum);
    this.onHit(drum);
  }

  endBeat(drum: Drum) {
    this.beating.delete(drum);
  }

  private beat() {
    this.instrument?.setBeat(this.tempo.beat / this.tempo.rate);
    this.runLoops();
    this.arpeggiate();
    const { host, instrument } = this;
    if (this.beating.size === 0 || !instrument || !host.playing()) return;
    const rate = host.rate();
    const grid = this.ear?.grid;
    const beat = beatMs(grid?.bpm ?? host.bpm()) / 1000;
    const now = host.deck().audio.currentTime;
    for (const { id, beats } of DRUMS) {
      let last = this.beating.get(id);
      if (last === undefined) continue;
      // The song went back
      if (last !== null && last > now + 1) last = null;
      const step = beat * beats;
      // Without a clear beat, it goes on from where it was started
      const beatAt = grid?.beatAt ?? last ?? now;
      // Every second beat counts from where it was started
      const from = beats > 1 && last !== null ? beatAt + Math.round((last - beatAt) / beat) * beat : beatAt;
      const at = nextHit(now, from, step, last);
      if ((at - now) / rate > DRUM_AHEAD_SECONDS) {
        if (last === null) this.beating.set(id, null);
        continue;
      }
      this.beating.set(id, at);
      // The song is on its way to the speakers for longer than the drum
      const wait = (at - now) / rate + (host.rack()?.delay ?? 0) - instrument.delay;
      this.hit(id, wait);
      window.setTimeout(() => this.beating.has(id) && this.onHit(id), Math.max(0, wait * 1000));
    }
  }
}
