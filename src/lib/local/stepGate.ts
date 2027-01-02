import { BeatListener } from "@/lib/local/beatListener";
import type { Deck } from "@/lib/local/deck";
import { beatMs } from "@/lib/local/effects";
import { type Gate, gateMoves, inBar, stepAt } from "@/lib/local/gate";
import { followGrid } from "@/lib/local/playAlong";
import type { SoundRack } from "@/lib/local/soundRack";

const LOOK_MS = 40;
/** Moves are planned this far ahead, so a busy page doesn't make them late. In seconds. */
const AHEAD = 0.25;
const LISTEN_EVERY = 10;
/** The song's clock is read with small errors, so only this much of them counts. Larger ones are jumps. */
const SETTLE = 0.15;
const JUMP = 0.06;
/** What was due this long ago is done again. It may have been planned a little later, and was taken back just now. */
const AGAIN = 0.03;

interface GateHost {
  rack: () => SoundRack | null;
  deck: () => Deck;
  bpm: () => number | null;
  rate: () => number;
  playing: () => boolean;
}

/** Opens and closes the song on its beat. */
export class StepGate {
  private host: GateHost;
  private gate: Gate | null = null;
  private ear: BeatListener | null = null;
  private path: string | undefined;
  private grid: { bpm: number; beatAt: number } | null = null;
  private timer: number | undefined;
  private looks = 0;
  /** The audio clock when the song was at 0, if it always played at this speed. */
  private zero: number | null = null;

  constructor(host: GateHost) {
    this.host = host;
  }

  set(gate: Gate | null) {
    if (gate === this.gate) return;
    this.gate = gate;
    if (gate) {
      this.timer ??= window.setInterval(() => this.look(), LOOK_MS);
      return this.look();
    }
    window.clearInterval(this.timer);
    this.timer = undefined;
    this.ear?.stop();
    this.ear = this.grid = null;
    this.open();
  }

  /** Which step of the bar is heard right now. Null while nothing plays. */
  get step(): number | null {
    const { gate, host } = this;
    if (!gate || !host.playing()) return null;
    const beat = beatMs(host.bpm()) / 1000;
    const at = host.deck().audio.currentTime - (host.rack()?.delay ?? 0) * host.rate();
    return inBar(stepAt(at, this.grid?.beatAt ?? 0, beat), gate.from);
  }

  private open() {
    const rack = this.host.rack();
    if (!rack) return;
    const { gain } = rack.gate;
    gain.cancelScheduledValues(rack.context.currentTime);
    gain.setTargetAtTime(1, rack.context.currentTime, 0.01);
  }

  private look() {
    const { host, gate } = this;
    const rack = host.rack();
    if (!gate || !rack) return;
    const deck = host.deck();
    if (this.ear?.deck !== deck || this.path !== deck.track?.path) {
      this.ear?.stop();
      this.ear = new BeatListener(rack, deck);
      this.path = deck.track?.path;
      this.grid = null;
      this.zero = null;
    }
    const bpm = host.bpm();
    if (bpm && this.looks++ % LISTEN_EVERY === 0) {
      const beatAt = this.ear.beatAt(bpm);
      this.grid = followGrid(this.grid, beatAt === null ? null : { bpm, beatAt });
    }
    if (!host.playing() || deck.audio.paused) {
      this.zero = null;
      return;
    }
    const now = rack.context.currentTime;
    const rate = host.rate();
    const zero = now - deck.audio.currentTime / rate;
    const off = this.zero === null ? Infinity : zero - this.zero;
    this.zero = Math.abs(off) > JUMP ? zero : this.zero! + off * SETTLE;
    const at = (now - this.zero) * rate;
    const { gain } = rack.gate;
    // What was planned from the last look may be different by now
    gain.cancelScheduledValues(now);
    const late = rack.pitchDelay;
    for (const move of gateMoves(gate, this.grid?.beatAt ?? 0, beatMs(bpm) / 1000, at - (late + AGAIN) * rate, at + AHEAD * rate)) {
      gain.setTargetAtTime(move.level, Math.max(now, this.zero + move.at / rate + late), move.ease / rate);
    }
  }
}
