import { BeatListener } from "@/lib/local/beatListener";
import { beatMs, type Effects } from "@/lib/local/effects";
import type { Deck } from "@/lib/local/deck";
import type { SoundRack } from "@/lib/local/soundRack";
import { type ArpBeats, type ArpOrder, arpAt } from "@/lib/studio/arpeggio";
import { type Drum, DRUMS, Instrument, type Voice } from "@/lib/studio/instrument";
import { BEATS_PER_BAR, BeatClock, type LoopEvent, LoopStation } from "@/lib/studio/loopStation";
import { asLoop, DEFAULT_MACHINE, hitsBetween, type Machine, placeAt } from "@/lib/studio/drumMachine";
import type { KeptLoop } from "@/lib/studio/loopBook";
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

/** While Glint has no song of its own. */
const NO_SONG: AlongHost = {
  rack: () => null,
  deck: () => ({ track: null, audio: { currentTime: 0, playbackRate: 1, preservesPitch: true } }) as unknown as Deck,
  bpm: () => null,
  rate: () => 1,
  playing: () => false,
  effects: () => ({ pitch: 0 }) as Effects,
};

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
  /** Where each drum that goes on was hit last, in seconds of the song, or in beats without it. */
  private beating = new Map<Drum, number | null>();
  private beatInSong = false;
  /** Beats per minute that someone set for everything that's played here, or null to follow the song. */
  ownBpm: number | null = null;
  /** A metronome. Loops don't record it. */
  click = false;
  private clicked = 0;
  private arp: (Arpeggio & { step: number; before: number | null; last: number | null; due: number | null; inSong: boolean }) | null = null;
  /** What the song's own notes say. */
  private heard: MusicKey | null = null;
  readonly loops = new LoopStation();
  private counter = new BeatClock();
  private counted = 0;
  /** What the drum machine plays. It can change at any time. */
  machine: Machine = DEFAULT_MACHINE;
  /** While the drum machine runs: at which beat it began, and up to where it was played. */
  private runs: { start: number; done: number } | null = null;
  /** The drum machine started or stopped. */
  onMachine: () => void = () => {};
  onChange: () => void = () => {};
  /** A drum is heard now. */
  onHit: (drum: Drum) => void = () => {};
  /** A note of the arpeggio is heard now. */
  onStep: (note: number) => void = () => {};

  constructor(host: AlongHost = NO_SONG) {
    this.host = host;
  }

  /** From now on, songs come from here. What's played goes on. */
  join(host: AlongHost): this {
    this.deafen();
    this.host = host;
    return this;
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
    this.stopMachine();
    this.loops.rest();
    this.instrument?.close();
    this.instrument = null;
    this.onChange = () => {};
    this.onHit = () => {};
    this.onStep = () => {};
    this.onMachine = () => {};
  }

  /** What the song goes through, made now if it has to be. */
  get songRack(): SoundRack | null {
    return this.host.rack();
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
    if (this.ownBpm !== null) return { beat: 60 / this.ownBpm, rate: 1 };
    return { beat: beatMs(this.ear?.grid?.bpm ?? this.host.bpm()) / 1000, rate: this.host.rate() };
  }

  /** In beats per minute, as it's heard. */
  get beatsPerMinute(): number {
    const { beat, rate } = this.tempo;
    return (60 / beat) * rate;
  }

  /** Whether what's played here keeps to the song. Otherwise, it has the instrument's own time. */
  private get inSong(): boolean {
    return this.ownBpm === null && this.host.playing();
  }

  /** The song is on its way to the speakers for longer than what's played here. */
  private get late(): number {
    return this.inSong ? (this.host.rack()?.delay ?? 0) - (this.instrument?.delay ?? 0) : 0;
  }

  /** At which beat something is heard that's played in `wait` seconds. */
  private heardAt(wait: number): number {
    this.count();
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

  private hit(drum: Drum, wait = 0, strength?: number) {
    this.instrument?.hit(drum, wait, strength);
    this.loops.played(strength === undefined ? { drum } : { drum, strength }, this.heardAt(wait));
  }

  /** Hits a drum once. Loops record it. */
  tap(drum: Drum, strength: number) {
    this.begin();
    this.hit(drum, 0, strength);
    this.onHit(drum);
  }

  private count() {
    const { host, instrument, tempo: { beat, rate } } = this;
    if (!instrument) return;
    const { currentTime } = instrument.context;
    const gone = currentTime - this.counted;
    this.counted = currentTime;
    // Without the song, they go on at the same speed
    if (this.inSong) this.counter.tick(host.deck(), host.deck().audio.currentTime, beat, this.ear?.grid?.beatAt ?? null, gone * rate);
    else this.counter.tick(instrument, currentTime, beat / rate, null, gone);
  }

  /** Nothing has a beat yet that something new would have to fit. */
  private get quiet(): boolean {
    return !this.inSong && this.loops.idle && this.beating.size === 0 && !this.arp && !this.runs;
  }

  /** Without the song, the first thing that's played makes the beat. */
  private begin(by = 1) {
    this.count();
    if (this.quiet && !this.click) this.counter.align(by);
  }

  get machineRuns(): boolean {
    return this.runs !== null;
  }

  /** Right away, or on the next bar line when something else plays. */
  startMachine() {
    if (this.runs || !this.instrument) return;
    this.instrument.wake();
    this.begin(BEATS_PER_BAR);
    const start = this.nextBar;
    this.runs = { start, done: start };
    this.runMachine();
    this.onMachine();
  }

  stopMachine() {
    if (!this.runs) return;
    this.runs = null;
    this.onMachine();
  }

  private get nextBar(): number {
    return Math.ceil(this.beats / BEATS_PER_BAR - 1e-6) * BEATS_PER_BAR;
  }

  /** Where the drum machine is, or null while it doesn't run or waits for the bar. */
  get machinePlace(): ReturnType<typeof placeAt> | null {
    return this.runs && this.beats >= this.runs.start ? placeAt(this.machine, this.runs.start, this.beats) : null;
  }

  /** Goes on as a loop instead, without a gap. Says which loop it is, or null when none is empty. */
  machineToLoop(): number | null {
    if (!this.runs) this.begin(BEATS_PER_BAR);
    const { start, done } = this.runs ?? { start: this.nextBar, done: this.nextBar };
    const { beats, events } = asLoop(this.machine);
    const loop = this.loops.put(start, beats, events, done);
    if (loop !== null) this.stopMachine();
    return loop;
  }

  /** Kept loops, from the next bar on, or right away when nothing else plays. Returns a way to take it back. */
  loadLoops(loops: readonly (KeptLoop | null)[]): () => void {
    const { loops: station } = this;
    const before = station.loops.filter((l) => l.beats > 0).length > 0 ? station.loops.map((l) => (l.beats > 0 ? l : undefined)) : [];
    station.replace([], 0);
    this.begin(BEATS_PER_BAR);
    const start = this.nextBar;
    station.replace(loops.map((l) => ({ state: !l ? "empty" : l.muted ? "muted" : "playing", start, beats: l?.beats ?? 0, events: l?.events ?? [] })), start);
    this.runLoops();
    return () => {
      this.count();
      station.replace(before.map((l) => l ?? { state: "empty", start: 0, beats: 0, events: [] }), this.beats);
    };
  }

  private runMachine() {
    const { runs, instrument, tempo: { beat, rate } } = this;
    if (!runs || !instrument) return;
    const seconds = beat / rate;
    const until = this.beats + (DRUM_AHEAD_SECONDS * 2) / seconds;
    const from = Math.max(this.beats, runs.done);
    if (from >= until) return;
    for (const { drum, strength, at } of hitsBetween(this.machine, runs.start, from, until)) this.sayHit(drum, (at - this.beats) * seconds + this.late, strength);
    runs.done = until;
  }

  /** It isn't for loops, since it already repeats. */
  private sayHit(drum: Drum, wait: number, strength?: number) {
    this.instrument?.hit(drum, wait, strength);
    window.setTimeout(() => this.instrument && this.onHit(drum), Math.max(0, wait * 1000));
  }

  /** What's next for a loop. */
  pressLoop(i: number) {
    if (this.loops.countIn && this.loops.loops[i].state === "empty" && this.quiet) {
      // Nothing else is heard, so the count can start right away
      this.count();
      this.counter.align(BEATS_PER_BAR);
      this.clicked = 0;
    } else this.count();
    this.loops.press(i, this.beats);
  }

  private runLoops() {
    const { instrument, tempo: { beat, rate } } = this;
    if (!instrument) return;
    this.count();
    const seconds = beat / rate;
    const until = this.beats + (DRUM_AHEAD_SECONDS * 2) / seconds;
    if (this.click || this.loops.loops.some((l) => l.state === "counting")) {
      for (let at = Math.ceil(Math.max(this.beats, this.clicked) - 1e-6); at < until; at++) {
        instrument.block(at % BEATS_PER_BAR === 0 ? 1 : 0, (at - this.beats) * seconds + this.late);
        this.clicked = at + 1;
      }
    }
    this.loops.run(this.beats, until, ({ sound, length }: LoopEvent, beats) => {
      const wait = beats * seconds + this.late;
      if ("drum" in sound) return this.sayHit(sound.drum, wait, sound.strength);
      instrument.pluck(sound.note, sound.voice, { cents: sound.cents, strength: sound.strength, wait, length: length * seconds });
      window.setTimeout(() => this.instrument && this.onStep(sound.note), Math.max(0, wait * 1000));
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
    this.begin();
    const { inSong } = this;
    this.arp = { ...arp, step: 0, before: null, last: this.clock(inSong), due: null, inSong };
    this.step(0);
  }

  /** In seconds of the song, or in beats without it. */
  private clock(inSong: boolean): number {
    return inSong ? this.host.deck().audio.currentTime : this.beats;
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
    const { arp, inSong, instrument } = this;
    if (!arp || !instrument) return;
    const now = this.clock(inSong);
    // Another clock, or the song went somewhere else
    if (inSong !== arp.inSong || (arp.last !== null && Math.abs(now - arp.last) > 3)) arp.last = null;
    arp.inSong = inSong;
    const { beat, rate: speed } = this.tempo;
    // How much of the clock goes by in a second
    const rate = inSong ? speed : speed / beat;
    const step = (inSong ? beat : 1) * arp.beats;
    const at = nextHit(now, inSong ? (this.ear?.grid?.beatAt ?? arp.last ?? now) : 0, step, arp.last);
    if ((at - now) / rate > DRUM_AHEAD_SECONDS) return;
    arp.last = at;
    const { currentTime } = instrument.context;
    arp.due = evenOut(currentTime + (at - now) / rate + this.late, arp.due, step / rate);
    this.step(arp.due - currentTime);
  }

  /** Starts a drum right away. It goes on in the song's time until `endBeat`. */
  startBeat(drum: Drum) {
    this.begin();
    this.beatInSong = this.inSong;
    this.beating.set(drum, this.clock(this.beatInSong));
    this.hit(drum);
    this.onHit(drum);
  }

  endBeat(drum: Drum) {
    this.beating.delete(drum);
  }

  private beat() {
    this.instrument?.setBeat(this.tempo.beat / this.tempo.rate);
    this.runLoops();
    this.runMachine();
    this.arpeggiate();
    const { inSong, instrument } = this;
    if (this.beating.size === 0 || !instrument) return;
    if (inSong !== this.beatInSong) {
      // Another clock
      this.beatInSong = inSong;
      for (const drum of this.beating.keys()) this.beating.set(drum, null);
    }
    const rate = inSong ? this.tempo.rate : this.tempo.rate / this.tempo.beat;
    const grid = inSong ? this.ear?.grid : { beatAt: 0 };
    const beat = inSong ? this.tempo.beat : 1;
    const now = this.clock(inSong);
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
      const wait = (at - now) / rate + this.late;
      this.hit(id, wait);
      window.setTimeout(() => this.beating.has(id) && this.onHit(id), Math.max(0, wait * 1000));
    }
  }
}

/** There's only one, so loops go on when the first song starts or the last one ends. */
export const playAlong = new PlayAlong();
