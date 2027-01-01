import { BeatListener } from "@/lib/local/beatListener";
import { beatMs, type Effects } from "@/lib/local/effects";
import type { Deck } from "@/lib/local/deck";
import type { SoundRack } from "@/lib/local/soundRack";
import { type Drum, DRUMS, Instrument } from "@/lib/studio/instrument";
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
  private timers: number[] = [];
  /** Where each drum that goes on was hit last, in seconds of the song. */
  private beating = new Map<Drum, number | null>();
  /** What the song's own notes say. */
  private heard: MusicKey | null = null;
  onChange: () => void = () => {};
  /** A drum is heard now. */
  onHit: (drum: Drum) => void = () => {};

  constructor(host: AlongHost) {
    this.host = host;
  }

  open() {
    if (this.instrument) return;
    this.instrument = new Instrument();
    this.timers = [window.setInterval(() => this.listen(), LISTEN_MS), window.setInterval(() => this.beat(), DRUM_LOOK_MS)];
  }

  close() {
    this.timers.forEach((timer) => window.clearInterval(timer));
    this.timers = [];
    this.beating.clear();
    this.deafen();
    this.instrument?.close();
    this.instrument = null;
    this.onChange = () => {};
    this.onHit = () => {};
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

  /** Starts a drum right away. It goes on in the song's time until `endBeat`. */
  startBeat(drum: Drum) {
    this.beating.set(drum, this.host.deck().audio.currentTime);
    this.instrument?.hit(drum);
    this.onHit(drum);
  }

  endBeat(drum: Drum) {
    this.beating.delete(drum);
  }

  private beat() {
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
      instrument.hit(id, wait);
      window.setTimeout(() => this.beating.has(id) && this.onHit(id), Math.max(0, wait * 1000));
    }
  }
}
