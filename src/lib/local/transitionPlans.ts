import { OPEN_HIGH_PASS, OPEN_LOW_PASS } from "@/lib/local/effects";
import type { NoiseKind } from "@/lib/local/noises";
import { crossfadeVolumes, type PlayedStyle } from "@/lib/local/transitions";

/** Values over time, as [milliseconds, value]. In between, it moves in a straight line. */
export type Curve = (readonly [ms: number, value: number])[];

/** What happens to one of the songs. Anything left out stays normal. */
export interface DeckMoves {
  /** From 0 to 1, on top of the song's own volume. */
  volume?: Curve;
  /** In hertz. */
  lowPass?: Curve;
  highPass?: Curve;
  /** How much goes into the echo. */
  echo?: Curve;
  /** Times the normal speed. */
  rate?: Curve;
}

/** How one song turns into the next. Everything is back to normal at the end. */
export interface TransitionPlan {
  style: PlayedStyle;
  ms: number;
  /** When the next song starts to play. */
  startsAt: number;
  /** How long before the ending song's end this has to begin. */
  leadMs: number;
  ending: DeckMoves;
  starting: DeckMoves;
  /** The ending song's pitch falls with its speed, like a tape or record. */
  bends?: boolean;
  /** The songs only follow each other, as they do without a transition. */
  gapless?: boolean;
  /** The echo rings for longer. */
  tail?: boolean;
  noises?: { kind: NoiseKind; at: number; ms: number }[];
}

export interface PlanOptions {
  /** How long the songs may overlap. Styles that don't overlap use it to tell how long they can take. */
  seconds: number;
  /** For skipping by hand: over in less than a second. */
  quick?: boolean;
  /** Between two beats of the ending song, as heard. */
  beatMs?: number;
  /** For "beat": how fast the next song starts, and how long it waits for the beat. */
  tempo?: number;
  waitMs?: number;
  /** For "sweep": takes away the highs instead of the lows. */
  highs?: boolean;
}

/** The slowest that browsers play. */
const STOPPED = 0.0625;
/** How long a song takes to get back to its own speed. */
const EASE_BACK_MS = 4000;
const FADE_STEPS = 16;

/** Where a curve is at a moment. */
export function valueAt(curve: Curve, ms: number): number {
  const next = curve.findIndex(([at]) => at > ms);
  if (next === 0) return curve[0][1];
  if (next < 0) return curve[curve.length - 1][1];
  const [[fromMs, from], [toMs, to]] = [curve[next - 1], curve[next]];
  return from + ((to - from) * (ms - fromMs)) / (toMs - fromMs);
}

/** How much of a song a speed curve plays until `ms`, in milliseconds at the normal speed. */
export function songPlayed(rate: Curve | undefined, ms: number): number {
  if (!rate) return ms;
  const stops = [0, ...rate.map(([at]) => at).filter((at) => at > 0 && at < ms), ms];
  return stops.slice(1).reduce((sum, to, i) => sum + ((valueAt(rate, stops[i]) + valueAt(rate, to)) / 2) * (to - stops[i]), 0);
}

/** Both volumes of a crossfade that starts at `at`. */
function fade(ms: number, at = 0): { ending: Curve; starting: Curve } {
  const steps = Array.from({ length: FADE_STEPS + 1 }, (_, i) => i / FADE_STEPS);
  return {
    ending: steps.map((part) => [at + part * ms, crossfadeVolumes(part).ending]),
    starting: steps.map((part) => [at + part * ms, crossfadeVolumes(part).starting]),
  };
}

/**
 * Songs that don't overlap change where a crossfade would be at its middle. That leaves out the last seconds,
 * which are often so quiet that nobody would hear what happens to them.
 */
const leftOut = (seconds: number) => Math.min(3000, (seconds * 1000) / 2);

/** The last song plays its very end while the next one starts. */
export const gaplessPlan = (ms: number): TransitionPlan => ({ style: "smooth", ms, startsAt: 0, leadMs: 0, ending: {}, starting: {}, gapless: true });

const MAKERS: Record<PlayedStyle, (options: PlanOptions) => Omit<TransitionPlan, "style">> = {
  smooth({ seconds, quick }) {
    const ms = quick ? 450 : seconds * 1000;
    const { ending, starting } = fade(ms);
    return { ms, startsAt: 0, leadMs: ms, ending: { volume: ending }, starting: { volume: starting } };
  },

  sweep({ seconds, quick, highs }) {
    const ms = quick ? 750 : seconds * 1000;
    const at = (part: number) => part * ms;
    return {
      ms,
      startsAt: 0,
      leadMs: ms,
      ending: {
        volume: [[0, 1], [at(0.55), 0.9], [at(0.85), 0.35], [ms, 0]],
        ...(highs
          ? { lowPass: [[0, OPEN_LOW_PASS], [at(0.15), 9000], [at(0.85), 200], [ms, 160]] }
          : { highPass: [[0, OPEN_HIGH_PASS], [at(0.15), 80], [at(0.85), 3200], [ms, 4000]] }),
      },
      starting: {
        volume: [[0, 0], [at(0.3), 0.6], [at(0.65), 1]],
        // Opposite parts, so the songs leave room for each other
        ...(highs
          ? { highPass: [[0, 3500], [at(0.2), 2500], [at(0.85), 60], [ms, OPEN_HIGH_PASS]] }
          : { lowPass: [[0, 220], [at(0.2), 350], [at(0.85), 9000], [ms, OPEN_LOW_PASS]] }),
      },
    };
  },

  echo({ seconds, quick, beatMs = 500 }) {
    const beat = quick ? Math.min(300, beatMs / 2) : beatMs;
    const cut = quick ? 150 : Math.min(beat * 2, seconds * 500);
    return {
      ms: quick ? 900 : cut + beat + 2200,
      startsAt: cut + beat,
      leadMs: cut + leftOut(seconds),
      ending: {
        echo: [[0, 0], [cut / 2, 0.65], [cut + 60, 0.65], [cut + 90, 0]],
        volume: [[0, 1], [cut, 1], [cut + 50, 0]],
      },
      starting: {},
      tail: true,
    };
  },

  tape({ seconds, quick }) {
    const stop = quick ? 480 : Math.min(2000, Math.max(900, seconds * 300));
    const rate: Curve = [[0, 1], [stop, STOPPED]];
    const startsAt = stop + (quick ? 60 : 200);
    return {
      ms: startsAt + 60,
      startsAt,
      leadMs: songPlayed(rate, stop) + leftOut(seconds),
      ending: { rate, volume: [[0, 1], [stop * 0.75, 0.85], [stop, 0]], lowPass: [[0, OPEN_LOW_PASS], [stop, 1800]] },
      starting: {},
      bends: true,
    };
  },

  vinyl({ seconds, quick }) {
    const stop = quick ? 260 : 480;
    // The hand slips once before the record stands still
    const rate: Curve = [[0, 1], [stop * 0.45, 0.35], [stop * 0.65, 0.6], [stop, STOPPED]];
    const spin = quick ? 200 : 420;
    const needle = stop * 0.8 + spin;
    const startsAt = needle + (quick ? 90 : 380);
    const crackle = quick ? 400 : 3000;
    return {
      ms: needle + crackle,
      startsAt,
      leadMs: songPlayed(rate, stop) + leftOut(seconds),
      ending: { rate, volume: [[0, 1], [stop * 0.65, 0.9], [stop, 0]] },
      starting: {},
      bends: true,
      noises: [{ kind: "backspin", at: stop * 0.8, ms: spin }, { kind: "needle", at: needle, ms: crackle }],
    };
  },

  beat({ seconds, beatMs = 500, tempo = 1, waitMs = 0 }) {
    // Whole bars sound more natural, when there's room for them
    const beats = Math.max(1, Math.floor((seconds * 1000) / beatMs));
    const blend = (beats >= 4 ? beats - (beats % 4) : beats) * beatMs;
    const { ending, starting } = fade(blend, waitMs);
    const middle = waitMs + blend / 2;
    return {
      ms: waitMs + blend + EASE_BACK_MS,
      startsAt: waitMs,
      leadMs: blend + beatMs,
      // Two kick drums at once sound muddy, so the bass changes over within a beat
      ending: { volume: ending, highPass: [[0, OPEN_HIGH_PASS], [middle, OPEN_HIGH_PASS], [middle + beatMs, 220]] },
      starting: {
        volume: starting,
        highPass: [[0, 220], [middle, 220], [middle + beatMs, OPEN_HIGH_PASS]],
        rate: [[0, tempo], [waitMs + blend, tempo], [waitMs + blend + EASE_BACK_MS, 1]],
      },
    };
  },

  static({ seconds, quick }) {
    const burst = quick ? 600 : 1400;
    const lost = burst * 0.45;
    const found = burst * 0.6;
    const clear = burst + (quick ? 200 : 700);
    return {
      ms: clear,
      startsAt: found,
      leadMs: lost + leftOut(seconds),
      ending: {
        volume: [[0, 1], [burst * 0.12, 0.6], [burst * 0.3, 0.45], [lost, 0]],
        highPass: [[0, OPEN_HIGH_PASS], [burst * 0.12, 500]],
        lowPass: [[0, OPEN_LOW_PASS], [burst * 0.12, 2600]],
      },
      // The next station is thin at first, then comes in clearly
      starting: {
        volume: [[0, 0], [found, 0], [burst, 0.85], [clear, 1]],
        highPass: [[0, 500], [burst, 500], [clear, OPEN_HIGH_PASS]],
        lowPass: [[0, 2600], [burst, 2600], [clear, OPEN_LOW_PASS]],
      },
      noises: [{ kind: "static", at: 0, ms: burst }],
    };
  },
};

export const makePlan = (style: PlayedStyle, options: PlanOptions): TransitionPlan => ({ style, ...MAKERS[style](options) });
