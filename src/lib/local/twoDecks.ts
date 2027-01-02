import { type Grid, beatsLate, matchTempo, nudge } from "@/lib/local/beatMatch";
import type { Deck } from "@/lib/local/deck";
import { followGrid } from "@/lib/local/playAlong";
import { RecordHand } from "@/lib/local/recordHand";
import { QUIET_NEEDLE, setNeedle } from "@/lib/local/scratch";
import { SongSound } from "@/lib/local/songSound";
import { type SongStudy, studySong } from "@/lib/local/songStudy";
import type { SoundRack } from "@/lib/local/soundRack";
import type { LocalTrack } from "@/lib/local/types";

export type Side = "left" | "right";
export const SIDES = ["left", "right"] as const;
const otherSide = (side: Side): Side => (side === "left" ? "right" : "left");

export type Tone = "bass" | "treble";
/** In decibels. The lowest takes a sound away completely. */
export const TONE_RANGE = { min: -26, max: 6 } as const;

const STEP_MS = 50;
const NEWS_MS = 100;
/** Once the slider was at the end for this long, the record there is the one that plays. */
const SETTLED_MS = 2500;
/** How far the slider is from an end to still count as there. */
const END = 0.02;
export const GLIDE_MS = 8000;
const QUICK_MS = 700;
/** After a mix, a song goes back to its own speed so slowly that nobody notices. In parts of the speed per second. */
const RELAX = 0.01;
/** Beats further apart than this jump into place while nobody hears it. In seconds. */
const JUMP = 0.03;
/** A record needs a moment to start before its beats can be compared. */
const ALIGN_MS = [250, 600, 1000];
const GRID_EVERY_MS = 1000;
/** Seconds after the needle where a beat is looked for, until there is one. */
const LOOK_AHEAD = [0, 8, 16, 32];

/** How loud both sides are with the slider at `fader`, from 0 for left to 1 for right. Together they're always as loud as one. */
export const faderLevels = (fader: number): Record<Side, number> => ({
  left: fader >= 1 ? 0 : Math.cos((fader * Math.PI) / 2),
  right: fader <= 0 ? 0 : Math.sin((fader * Math.PI) / 2),
});

export interface DeckView {
  track: LocalTrack | null;
  positionMs: number;
  durationMs: number;
  playing: boolean;
  /** It's the song of the player. The other one is next in the queue. */
  main: boolean;
  failed: boolean;
  /** How loud each part of the song is. Null until it was looked through. */
  bars: number[] | null;
  bpm: number | null;
  /** How fast it plays. 1 is its own speed. */
  rate: number;
  tone: Record<Tone, number>;
}

export interface DecksView {
  left: DeckView;
  right: DeckView;
  fader: number;
  gliding: boolean;
  /** The beats of both are kept together. */
  synced: boolean;
  /** Why they can't be. */
  sync: "ready" | "listening" | "unknown" | "too-far";
}

interface DecksHost {
  rack: () => SoundRack | null;
  main: () => Deck;
  other: () => Deck;
  /** The next song in the queue. */
  next: () => LocalTrack | null;
  /** How fast all songs play. */
  rate: () => number;
  playing: () => boolean;
  toggle: () => void;
  /** Ends a transition that's still going on. */
  settle: () => void;
  /** Makes the other deck's song the one that plays. The decks change their roles, and their sides stay. */
  handOver: () => void;
  /** After a deck's `rate` or `fade` changed. */
  apply: () => void;
}

/** What belongs to one side, whatever role its deck has. */
interface Plate {
  deck: Deck;
  sound: SongSound;
  hand: RecordHand;
  /** The song that `study` is about. */
  studied: LocalTrack | null;
  /** Counts the readings, to tell an old one from the newest. */
  looks: number;
  study: SongStudy | null;
  grid: { bpm: number; beatAt: number } | null;
  gridAt: number;
  tone: Record<Tone, number>;
}

/** Two records to mix by hand. One is the player's song, the other the next in the queue. */
export class TwoDecks {
  on = false;
  /** The page is closed, and both records play on until one of them is left. */
  private away = false;
  private host: DecksHost;
  private plates: Record<Side, Plate> | null = null;
  private fader = 0;
  private glide: { from: number; to: number; at: number; ms: number } | null = null;
  private synced = false;
  private otherPlays = false;
  /** The player was paused while the other record played too. */
  private otherWaits = false;
  private settledAt: number | null = null;
  /** A record that was stopped by hand stays on its side, so it can go on. Only until the queue has something else to say. */
  private kept: { next: LocalTrack | null } | "now" | null = null;
  private aligns: number[] = [];
  private timer: number | undefined;
  private steppedAt = 0;
  private toldAt = 0;
  onChange: (view: DecksView) => void = () => {};
  /** The mix goes on without its page, or that's over. */
  onAway: (away: boolean) => void = () => {};

  constructor(host: DecksHost) {
    this.host = host;
  }

  private sideOf(deck: Deck): Side {
    return this.plates?.right.deck === deck ? "right" : "left";
  }

  private get mainSide(): Side {
    return this.sideOf(this.host.main());
  }

  open() {
    const { host } = this;
    if (this.on) {
      this.setAway(false);
      this.tell();
      return;
    }
    if (!host.rack()) return;
    host.settle();
    this.on = true;
    host.rack()?.setLouder("decks", true);
    const plate = (deck: Deck): Plate => ({
      deck, sound: new SongSound({ rack: host.rack, deck: () => deck }),
      hand: new RecordHand({ rack: host.rack, deck: () => deck, onSound: () => {
        deck.fade = 0;
        host.apply();
      } }),
      studied: null, looks: 0, study: null, grid: null, gridAt: 0, tone: { bass: 0, treble: 0 },
    });
    // It may still be open from a moment ago, with a song on its way back to its own speed
    this.plates ??= { left: plate(host.main()), right: plate(host.other()) };
    this.fader = this.mainSide === "left" ? 0 : 1;
    this.synced = this.otherPlays = this.otherWaits = false;
    this.kept = null;
    this.applyFader();
    this.check();
    this.start();
    this.tell();
  }

  /** The page was closed. A mix where both are heard goes on, and ends by itself once one record is left. */
  leave() {
    if (this.on && this.mixing && (this.glide || SIDES.every((side) => this.levelOf(side) > 0))) this.setAway(true);
    else this.close();
  }

  private get mixing() {
    return this.otherPlays || this.otherWaits;
  }

  private setAway(away: boolean) {
    if (this.away === away) return;
    this.away = away;
    this.onAway(away);
  }

  /** The louder record plays on, and the other one is put away. With `stops`, nothing plays on. */
  close(stops = false) {
    if (!this.on || !this.plates) return;
    if (!stops && this.otherPlays && this.levelOf(otherSide(this.mainSide)) > this.levelOf(this.mainSide)) this.handOver();
    this.on = false;
    this.setAway(false);
    this.host.rack()?.setLouder("decks", false);
    this.glide = null;
    this.stopOther();
    this.host.other().close();
    for (const side of SIDES) {
      const { deck, sound, hand, tone } = this.plates[side];
      sound.forget();
      hand.forget();
      // A song that wasn't read to its end is read again next time
      if (!this.plates[side].study) this.plates[side].studied = null;
      tone.bass = tone.treble = 0;
      this.host.rack()?.setTone(deck.audio, tone);
      // Songs follow each other by themselves again, and need both decks for it
      this.host.rack()?.setLevel(deck.audio, 1);
    }
    this.start();
  }

  private start() {
    this.steppedAt = performance.now();
    this.timer ??= window.setInterval(() => this.step(), STEP_MS);
  }

  private levelOf = (side: Side) => faderLevels(this.fader)[side];

  private applyFader() {
    const { plates } = this;
    if (!plates) return;
    const levels = faderLevels(this.fader);
    for (const side of SIDES) this.host.rack()?.setLevel(plates[side].deck.audio, levels[side]);
  }

  setFader(to: number) {
    this.glide = null;
    this.fader = Math.max(0, Math.min(1, to));
    this.settledAt = null;
    this.applyFader();
    this.tell();
  }

  /** Slides over by itself. A record that isn't playing yet starts first. */
  slide(to: Side, ms = GLIDE_MS) {
    if (!this.plates?.[to].deck.track) return;
    if (to !== this.mainSide && !this.otherPlays) this.toggle(to);
    this.glide = { from: this.fader, to: to === "left" ? 0 : 1, at: performance.now(), ms };
    this.settledAt = null;
    this.tell();
  }

  setTone(side: Side, tone: Tone, decibels: number) {
    const plate = this.plates?.[side];
    if (!plate) return;
    plate.tone[tone] = Math.max(TONE_RANGE.min, Math.min(TONE_RANGE.max, decibels));
    this.host.rack()?.setTone(plate.deck.audio, plate.tone);
    this.tell();
  }

  toggle(side: Side) {
    const { host } = this;
    if (side === this.mainSide) {
      if (!host.playing() || !this.otherPlays) return host.toggle();
      // The one that goes on is the player's song from here
      this.keepWhile(() => {
        this.handOver();
        this.stopOther();
      });
    } else if (this.otherPlays) this.stopOther();
    else {
      const deck = host.other();
      if (!deck.track || deck.failed) return;
      if (!host.playing()) {
        // Alone, it's simply the song that plays
        this.keepWhile(() => this.handOver());
        if (!host.playing()) host.toggle();
        this.slide(side, QUICK_MS);
        return;
      }
      this.otherPlays = true;
      this.otherWaits = false;
      deck.play();
      this.align();
    }
    this.tell();
  }

  private keepWhile(then: () => void) {
    this.kept = "now";
    then();
    this.kept = { next: this.host.next() };
  }

  seek(side: Side, positionMs: number) {
    this.plates?.[side].deck.seek(Math.max(0, positionMs / 1000));
    if (this.synced) this.align();
    this.tell();
  }

  /** `speed` is how fast a hand moves the record, or null once it's let go. */
  scratch(side: Side, speed: number | null) {
    const plate = this.plates?.[side];
    if (!plate) return;
    const { deck, hand } = plate;
    if (speed === null) hand.release();
    else if (side === this.mainSide ? this.host.playing() : this.otherPlays) hand.turn(speed * this.host.rate());
    setNeedle(hand.heard ? QUIET_NEEDLE : 1);
    deck.bends = speed !== null;
    deck.rate = speed === null ? 1 : Math.max(0.0625, speed);
    deck.fade = speed === null ? 1 : hand.heard ? 0 : Math.min(1, Math.max(0, speed * 4));
    this.host.apply();
    if (speed === null && this.synced) this.align();
  }

  setSynced(on: boolean) {
    this.synced = on && this.syncState() === "ready";
    if (this.synced) this.align();
    this.tell();
  }

  private syncState(): DecksView["sync"] {
    const { left, right } = this.plates!;
    if (!left.deck.track || !right.deck.track) return "unknown";
    if ([left, right].some((p) => !p.study && !p.deck.failed && p.studied === p.deck.track)) return "listening";
    if (!left.study?.bpm || !right.study?.bpm) return "unknown";
    return matchTempo(left.study.bpm, right.study.bpm) ? "ready" : "too-far";
  }

  // ---- What the player tells ----

  /** The queue may have changed. */
  check() {
    if (!this.on || !this.plates) return;
    const { host } = this;
    const other = host.other();
    const next = host.next();
    const keeps = this.kept === "now" || (this.kept !== null && this.kept.next === next);
    if (!this.otherPlays && !this.otherWaits && !keeps && other.track !== next) {
      this.synced = false;
      this.kept = null;
      other.rate = 1;
      if (next) void other.open(next);
      else other.close();
    }
    for (const side of SIDES) this.look(this.plates[side]);
  }

  /** The player's song came to its end. True when the other one goes on. */
  ended(): boolean {
    if (!this.on || !this.otherPlays) return false;
    this.handOver();
    this.stopOther();
    this.slide(this.mainSide, QUICK_MS);
    return true;
  }

  /** Someone wants the next song. True when it's mixed in. */
  skip(): boolean {
    if (!this.on || !this.host.playing() || !this.host.other().track || !this.host.other().ready) return false;
    this.slide(otherSide(this.mainSide), GLIDE_MS / 4);
    return true;
  }

  /** Another song was picked, so everything starts over with it. */
  replaced() {
    if (!this.on) return;
    this.otherPlays = this.otherWaits = this.synced = false;
    this.kept = null;
    this.host.main().rate = 1;
    this.glide = { from: this.fader, to: this.mainSide === "left" ? 0 : 1, at: performance.now(), ms: QUICK_MS / 2 };
    this.check();
  }

  paused() {
    if (!this.otherPlays) return;
    this.stopOther();
    this.otherWaits = true;
  }

  resumed() {
    if (!this.otherWaits) return;
    this.otherWaits = false;
    this.otherPlays = true;
    this.host.other().play();
    this.align();
  }

  // ---- Every step ----

  private handOver() {
    this.host.handOver();
    // What was the player's song plays on until it's put away
    this.otherPlays = !this.host.other().audio.paused;
    this.otherWaits = false;
    this.settledAt = null;
  }

  private stopOther() {
    this.otherPlays = this.otherWaits = false;
    this.host.other().pause();
  }

  private look(plate: Plate) {
    const { track } = plate.deck;
    if (plate.studied === track) return;
    plate.studied = track;
    plate.study = plate.grid = null;
    plate.sound.forget();
    if (!track) return;
    const look = ++plate.looks;
    const current = () => plate.looks === look && plate.studied === track;
    void plate.sound.read().then(async (song) => {
      if (!current() || !song || song === "too-long") {
        // So it doesn't look like it's still going on
        if (current()) plate.study = { bars: [], bpm: track.bpm ?? null, beatNear: () => null };
        return;
      }
      const study = await studySong(song.sound, track);
      // The sound itself isn't needed anymore, and it's large
      if (!current()) return;
      plate.sound.forget();
      plate.study = study;
      this.tell();
    });
  }

  private gridOf(plate: Plate): Grid | null {
    const { study, deck } = plate;
    if (!study?.bpm) return null;
    const now = performance.now();
    if (!plate.grid || now - plate.gridAt > GRID_EVERY_MS) {
      plate.gridAt = now;
      let beatAt: number | null = null;
      // A quiet part has no beat of its own, but it keeps the one of what comes next
      for (const ahead of LOOK_AHEAD) beatAt ??= study.beatNear(deck.audio.currentTime + ahead);
      plate.grid = followGrid(plate.grid, beatAt === null ? null : { bpm: study.bpm, beatAt });
    }
    return plate.grid && { bpm: study.bpm, beatAt: plate.grid.beatAt, rate: this.host.rate() * deck.rate };
  }

  /** How many seconds the other record's beats come too late. */
  private late(): number | null {
    const { plates, host } = this;
    if (!plates) return null;
    const main = plates[this.mainSide];
    const other = plates[otherSide(this.mainSide)];
    const [a, b] = [this.gridOf(main), this.gridOf(other)];
    if (!a || !b || !host.playing() || !this.otherPlays) return null;
    return beatsLate(a, main.deck.audio.currentTime, b, other.deck.audio.currentTime);
  }

  /** Puts the other record on the beat. It takes a few looks, because records start with a delay that's different each time. */
  private align() {
    for (const timer of this.aligns) window.clearTimeout(timer);
    this.aligns = [];
    if (!this.synced || !this.otherPlays) return;
    this.step();
    this.aligns = ALIGN_MS.map((ms) => window.setTimeout(() => {
      const late = this.late();
      const deck = this.host.other();
      if (!this.on || !this.synced || late === null || Math.abs(late) < JUMP) return;
      const { bpm } = this.plates![this.sideOf(deck)].study!;
      const to = deck.audio.currentTime + late * this.host.rate() * deck.rate;
      deck.seek(to < 0 ? to + 60 / bpm! : to);
    }, ms));
  }

  private step() {
    const now = performance.now();
    const passed = now - this.steppedAt;
    this.steppedAt = now;
    const { host, plates } = this;
    if (!plates) return;
    const main = host.main();
    const other = host.other();

    if (this.on && this.otherPlays && other.audio.ended) this.stopOther();
    if (this.glide) {
      const { from, to, at, ms } = this.glide;
      const part = Math.min(1, (now - at) / ms);
      this.fader = from + (to - from) * part;
      if (part === 1) {
        this.glide = null;
        // There's nothing to wait for after someone let it slide over
        this.settledAt = now - SETTLED_MS - 1;
      }
      this.applyFader();
    }

    // The player's song leads, and goes back to its own speed when it's alone
    if (!main.bends && main.rate !== 1 && !(this.synced && this.otherPlays)) {
      const by = (RELAX * passed) / 1000;
      main.rate = Math.abs(main.rate - 1) <= by ? 1 : main.rate - Math.sign(main.rate - 1) * by;
      host.apply();
    }
    if (this.on && !other.bends) {
      const tempo = this.synced ? this.tempo() : 1;
      const late = this.synced && tempo !== null ? this.late() : null;
      const rate = (tempo ?? 1) * (late === null ? 1 : nudge(late));
      if (Math.abs(rate - other.rate) > 0.0002) {
        other.rate = rate;
        host.apply();
      }
    }

    const away = otherSide(this.mainSide);
    const over = this.on && this.otherPlays && !this.glide && this.levelOf(this.mainSide) < Math.sin((END * Math.PI) / 2) && this.levelOf(away) > 0;
    this.settledAt = over ? this.settledAt ?? now : null;
    if (this.settledAt !== null && now - this.settledAt > SETTLED_MS) {
      this.handOver();
      this.stopOther();
      this.synced = false;
      this.kept = null;
      this.check();
    }

    if (this.away && !this.mixing && !this.glide) this.close();
    if (!this.on && main.rate === 1) {
      window.clearInterval(this.timer);
      this.timer = undefined;
    }
    if (this.on && now - this.toldAt > NEWS_MS) this.tell();
  }

  /** How fast the other record has to turn to have the same tempo. */
  private tempo(): number | null {
    const main = this.plates![this.mainSide];
    const other = this.plates![otherSide(this.mainSide)];
    const { bpm } = main.study ?? {};
    return matchTempo(bpm && bpm * main.deck.rate, other.study?.bpm) ?? matchTempo(bpm, other.study?.bpm);
  }

  private viewOf(side: Side): DeckView {
    const { deck, study, tone } = this.plates![side];
    const main = this.mainSide === side;
    return {
      track: deck.track, positionMs: deck.positionMs, durationMs: deck.durationMs, main, failed: deck.failed,
      playing: main ? this.host.playing() : this.otherPlays,
      bars: study?.bars ?? null, bpm: study?.bpm ?? deck.track?.bpm ?? null, rate: deck.rate, tone: { ...tone },
    };
  }

  view(): DecksView | null {
    if (!this.on || !this.plates) return null;
    return { left: this.viewOf("left"), right: this.viewOf("right"), fader: this.fader, gliding: this.glide !== null, synced: this.synced, sync: this.syncState() };
  }

  private tell() {
    this.toldAt = performance.now();
    const view = this.view();
    if (view) this.onChange(view);
  }
}
