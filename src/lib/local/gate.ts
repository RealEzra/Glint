/** A bar of four beats in sixteenths. */
export const GATE_STEPS = 16;
export const STEPS_PER_BEAT = 4;

/** Lets the song through in a rhythm. */
export interface Gate {
  /** "pump" dips on every beat instead, as if a kick drum pushed the song down. */
  mode: "steps" | "pump";
  /** Which sixteenths of a bar are heard. */
  steps: boolean[];
  /** How much the others are turned down, from 0 to 1. */
  depth: number;
  /** Songs don't say where a bar begins, so someone can move it by whole beats: 0 to 3. */
  from: number;
}

const draw = (steps: string) => [...steps].map((s) => s === "x");

export const GATES: { id: string; label: string; steps: boolean[] }[] = [
  { id: "trance", label: "Trance", steps: draw("x.xxx.xxx.xxx.x.") },
  { id: "gallop", label: "Gallop", steps: draw("x.xxx.xxx.xxx.xx") },
  { id: "off-beat", label: "Off-beat", steps: draw("..xx..xx..xx..xx") },
  { id: "stops", label: "Stops", steps: draw("xxx.xxx.xxx.x.x.") },
];

export const DEFAULT_GATE: Gate = { mode: "steps", steps: GATES[0].steps, depth: 1, from: 0 };

/** Null for anything that isn't one. */
export function readGate(saved: unknown): Gate | null {
  if (typeof saved !== "object" || saved === null) return null;
  const { mode, steps, depth, from } = saved as Record<string, unknown>;
  if (!Array.isArray(steps) || steps.length !== GATE_STEPS) return null;
  return {
    mode: mode === "pump" ? "pump" : "steps",
    steps: steps.map((s) => s === true),
    depth: typeof depth === "number" && depth >= 0 && depth <= 1 ? depth : 1,
    from: [0, 1, 2, 3].includes(from as number) ? (from as number) : 0,
  };
}

const wrap = (value: number, period: number) => ((value % period) + period) % period;

/** The step of the bar at a place in the song, in seconds. Steps count on from one beat through the whole song. */
export const stepAt = (at: number, beatAt: number, beat: number) => Math.floor(((at - beatAt) / beat) * STEPS_PER_BEAT + 1e-6);

/** Where a step is in its bar, from 0 to 15. */
export const inBar = (step: number, from: number) => wrap(step - from * STEPS_PER_BEAT, GATE_STEPS);

export interface GateMove {
  /** In seconds of the song. */
  at: number;
  /** How much of the song is heard from then on. */
  level: number;
  /** It takes this long to get there. Longer is softer. In seconds of the song. */
  ease: number;
}

const EDGE = 0.0025;

/** What happens from one place of the song to another. A dip that began before it may still have to come back. */
export function gateMoves({ mode, steps, depth, from }: Gate, beatAt: number, beat: number, start: number, end: number): GateMove[] {
  const moves: GateMove[] = [];
  const each = beat / STEPS_PER_BEAT;
  for (let step = Math.ceil((start - beatAt) / each - 1e-6) - 1; beatAt + step * each < end; step++) {
    const at = beatAt + step * each;
    const place = inBar(step, from);
    if (mode === "steps") moves.push({ at, level: steps[place] ? 1 : 1 - depth, ease: EDGE });
    else if (place % STEPS_PER_BEAT === 0) moves.push({ at, level: 1 - depth, ease: EDGE }, { at: at + each * 0.6, level: 1, ease: each * 0.9 });
  }
  return moves.filter((move) => move.at >= start - each * 1e-6 && move.at < end);
}
