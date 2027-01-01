import { type Grid, beatsLate, nudge } from "@/lib/local/beatMatch";
import type { Deck } from "@/lib/local/deck";
import { makeNoise } from "@/lib/local/noises";
import type { DeckStrip, SoundRack } from "@/lib/local/soundRack";
import { type Curve, type DeckMoves, type TransitionPlan, valueAt } from "@/lib/local/transitionPlans";

/** Often enough that a falling pitch glides. */
const STEP_MS = 25;

interface RunOptions {
  plan: TransitionPlan;
  ending: Deck;
  starting: Deck;
  /** Without it, only volumes and speeds change. */
  rack: SoundRack | null;
  /** How loud the noises are, from 0 to 1. */
  loudness: number;
  /** The beats of both songs, to keep them together. */
  grids?: { ending: Grid; starting: Grid };
  /** After the decks' `fade` or `rate` changed. */
  onStep: () => void;
  /** Time for the next song to play. */
  onStart: () => void;
  onDone: () => void;
}

/** Moves the controls the way a plan says, from when it's made until it's over or stopped. */
export class TransitionRun {
  readonly plan: TransitionPlan;
  /** Whether the next song plays yet. */
  started = false;
  private options: RunOptions;
  private startedAt = performance.now();
  private timers: number[] = [];
  private noises: { setLoudness: (loudness: number) => void; stop: () => void }[] = [];

  constructor(options: RunOptions) {
    this.options = options;
    const { plan, rack, ending, starting, loudness } = options;
    this.plan = plan;
    ending.bends = Boolean(plan.bends);
    if (rack) {
      schedule(rack, ending, plan.ending);
      schedule(rack, starting, plan.starting);
      rack.setTail(Boolean(plan.tail));
      const { sampleRate } = rack.context;
      this.noises = (plan.noises ?? []).map(({ kind, at, ms }) => rack.playNoise(makeNoise(kind, ms, sampleRate), loudness, at / 1000));
    }
    this.step();
    if (plan.startsAt > 0) this.timers.push(window.setTimeout(() => this.start(), plan.startsAt));
    else this.start();
    this.timers.push(window.setInterval(() => this.step(), STEP_MS));
  }

  setLoudness(loudness: number) {
    for (const noise of this.noises) noise.setLoudness(loudness);
  }

  /** Puts everything back, wherever it was. */
  stop() {
    for (const timer of this.timers) window.clearInterval(timer);
    for (const noise of this.noises) noise.stop();
    const { rack, ending, starting } = this.options;
    for (const deck of [ending, starting]) {
      deck.fade = deck.rate = 1;
      deck.bends = false;
      rack?.openStrip(deck.audio);
    }
  }

  private start() {
    if (this.started) return;
    this.started = true;
    this.options.onStart();
  }

  private step() {
    const { plan, ending, starting, rack } = this.options;
    const ms = performance.now() - this.startedAt;
    if (ms >= plan.ms) return this.options.onDone();
    ending.rate = plan.ending.rate ? valueAt(plan.ending.rate, ms) : 1;
    starting.rate = (plan.starting.rate ? valueAt(plan.starting.rate, ms) : 1) * this.nudge(ms);
    if (!rack) {
      ending.fade = plan.ending.volume ? valueAt(plan.ending.volume, ms) : 1;
      starting.fade = plan.starting.volume ? valueAt(plan.starting.volume, ms) : 1;
    }
    this.options.onStep();
  }

  /** Starting a song takes a moment that's different each time, so its beats are pulled into place afterwards. */
  private nudge(ms: number): number {
    const { grids, ending, starting, plan } = this.options;
    const over = plan.ending.volume?.[plan.ending.volume.length - 1][0] ?? 0;
    if (!grids || !this.started || ms > over || ending.audio.ended || starting.audio.currentTime <= 0) return 1;
    return nudge(beatsLate(grids.ending, ending.audio.currentTime, grids.starting, starting.audio.currentTime));
  }
}

function schedule(rack: SoundRack, deck: Deck, moves: DeckMoves) {
  rack.openStrip(deck.audio);
  const strip = rack.strip(deck.audio);
  if (strip) scheduleMoves(strip, moves, rack.context.currentTime);
}

/** Hands the curves to the audio engine, which follows them exactly. */
export function scheduleMoves(strip: DeckStrip, moves: DeckMoves, startAt: number) {
  const follow = (param: AudioParam, curve: Curve | undefined, even: boolean) => {
    if (!curve) return;
    param.cancelScheduledValues(startAt);
    param.setValueAtTime(curve[0][1], startAt);
    // Or it would already move towards the second point before the first one
    if (curve[0][0] > 0) param.setValueAtTime(curve[0][1], startAt + curve[0][0] / 1000);
    for (const [ms, value] of curve.slice(1)) {
      if (even) param.linearRampToValueAtTime(value, startAt + ms / 1000);
      // Equal steps in pitch sound equally large
      else param.exponentialRampToValueAtTime(value, startAt + ms / 1000);
    }
  };
  follow(strip.volume, moves.volume, true);
  follow(strip.echo, moves.echo, true);
  follow(strip.lowPass, moves.lowPass, false);
  follow(strip.highPass, moves.highPass, false);
}
