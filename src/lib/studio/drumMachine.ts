/** A drum machine: bars of sixteenths that someone draws. Everything here counts in beats, so it follows any speed. */
import { type Drum, KIT } from "@/lib/studio/instrument";
import { BEATS_PER_BAR, type LoopEvent } from "@/lib/studio/loopStation";

export const MACHINE_STEPS = 16;
const STEPS_PER_BEAT = MACHINE_STEPS / BEATS_PER_BAR;
export const PATTERN_NAMES = ["A", "B", "C", "D"] as const;
/** As long as the longest loop. */
export const MOST_TURNS = 8;
/** How loud a step is: off, normal, or accented. */
const LOUD = [0, 0.7, 1] as const;
export type Hit = 0 | 1 | 2;

export type Pattern = Record<Drum, Hit[]>;
export interface Machine {
  patterns: Pattern[];
  /** The one that's shown. It repeats while there's no order. */
  shown: number;
  /** Which patterns take turns, a bar each. */
  order: number[];
  /** From straight to triplets, 0 to 1. */
  swing: number;
  muted: Drum[];
  /** From 0 to 1. */
  levels: Record<Drum, number>;
  /** Songs don't say where a bar begins, so someone can move it by whole beats: 0 to 3. */
  from: number;
}

const forKit = <T,>(make: (drum: Drum) => T) => Object.fromEntries(KIT.map(({ id }) => [id, make(id)])) as Record<Drum, T>;
export const emptyPattern = (): Pattern => forKit(() => new Array<Hit>(MACHINE_STEPS).fill(0));
/** "x" is a hit, and "X" a louder one. */
const draw = (rows: Partial<Record<Drum, string>>): Pattern => forKit((drum) => [...(rows[drum] ?? ".".repeat(MACHINE_STEPS))].map((s) => (s === "X" ? 2 : s === "x" ? 1 : 0)));

export const BEATS: { id: string; label: string; swing: number; pattern: Pattern }[] = [
  { id: "house", label: "House", swing: 0, pattern: draw({ kick: "X...X...X...X...", clap: "....X.......X...", hat: "x.x.x.x.x.x.x.xx", open: "..x...x...x...x." }) },
  { id: "hip-hop", label: "Hip-hop", swing: 0.5, pattern: draw({ kick: "X..x......Xx....", snare: "....X.......X...", hat: "x.x.x.x.x.x.x.x.", open: "..............x." }) },
  { id: "trap", label: "Trap", swing: 0, pattern: draw({ kick: "X......x..X.....", snare: "........X.......", hat: "x.x.xxx.x.x.xxxx", open: "......x.........", rim: "...........x...." }) },
  { id: "drum-and-bass", label: "Drum and bass", swing: 0, pattern: draw({ kick: "X.........X.....", snare: "....X..x.x..X..x", hat: "x.x.x.x.x.x.x.x." }) },
  { id: "techno", label: "Techno", swing: 0, pattern: draw({ kick: "X...X...X...X...", hat: "xxxxxxxxxxxxxxxx", open: "..X...X...X...X.", rim: "...x..x....x..x.", tom: "..............xx" }) },
  { id: "rock", label: "Rock", swing: 0, pattern: draw({ kick: "X......xX.x.....", snare: "....X.......X...", hat: "X.x.X.x.X.x.X.x." }) },
];

export const DEFAULT_MACHINE: Machine = {
  patterns: [BEATS[0].pattern, emptyPattern(), emptyPattern(), emptyPattern()],
  shown: 0, order: [], swing: 0, muted: [], levels: forKit(() => 0.8), from: 0,
};

const isPart = (v: unknown): v is number => typeof v === "number" && v >= 0 && v <= 1;
const isPlace = (v: unknown): v is number => [0, 1, 2, 3].includes(v as number);

/** Leaves out whatever makes no sense. Drums that a saved one doesn't know are silent. */
export function readMachine(saved: unknown): Machine {
  if (typeof saved !== "object" || saved === null) return DEFAULT_MACHINE;
  const { patterns, shown, order, swing, muted, levels, from } = saved as Record<string, unknown>;
  const pattern = (raw: unknown): Pattern => forKit((drum) => {
    const row = (raw as Partial<Pattern> | null)?.[drum];
    return Array.from({ length: MACHINE_STEPS }, (_, i): Hit => (Array.isArray(row) && (row[i] === 1 || row[i] === 2) ? row[i] : 0));
  });
  return {
    patterns: Array.isArray(patterns) ? PATTERN_NAMES.map((_, i) => pattern(patterns[i])) : DEFAULT_MACHINE.patterns,
    shown: isPlace(shown) ? shown : 0,
    order: Array.isArray(order) ? order.filter(isPlace).slice(0, MOST_TURNS) : [],
    swing: isPart(swing) ? swing : 0,
    muted: Array.isArray(muted) ? KIT.map((d) => d.id).filter((id) => muted.includes(id)) : [],
    levels: forKit((drum) => {
      const level = (levels as Record<string, unknown> | null | undefined)?.[drum];
      return isPart(level) ? level : DEFAULT_MACHINE.levels[drum];
    }),
    from: isPlace(from) ? from : 0,
  };
}

export const isEmpty = (pattern: Pattern) => KIT.every(({ id }) => pattern[id].every((hit) => hit === 0));
export const sameHits = (a: Pattern, b: Pattern) => KIT.every(({ id }) => a[id].every((hit, i) => hit === b[id][i]));

const wrap = (n: number, by: number) => ((n % by) + by) % by;
const turns = ({ order, shown }: Machine) => (order.length > 0 ? order : [shown]);

/** Where it is at a beat, when it began at `start`. */
export function placeAt(machine: Machine, start: number, beat: number): { pattern: number; step: number; turn: number } {
  return placeOf(machine, Math.floor((beat - start) * STEPS_PER_BEAT + 1e-6));
}

function placeOf(machine: Machine, step: number) {
  const moved = step - machine.from * STEPS_PER_BEAT;
  const all = turns(machine);
  const turn = wrap(Math.floor(moved / MACHINE_STEPS), all.length);
  return { pattern: all[turn], step: wrap(moved, MACHINE_STEPS), turn };
}

export interface MachineHit {
  drum: Drum;
  strength: number;
  /** In beats. */
  at: number;
}

/** What's hit from one beat until right before another one, when it began at `start`. */
export function hitsBetween(machine: Machine, start: number, from: number, to: number): MachineHit[] {
  const hits: MachineHit[] = [];
  const { patterns, muted, levels, swing } = machine;
  // A step that swings comes up to a step later than it's drawn
  for (let step = Math.max(0, Math.floor((from - start) * STEPS_PER_BEAT) - 1); start + step / STEPS_PER_BEAT < to - 1e-9; step++) {
    const at = start + step / STEPS_PER_BEAT + (step % 2 === 1 ? swing / (3 * STEPS_PER_BEAT) : 0);
    if (at < from - 1e-9 || at >= to - 1e-9) continue;
    const place = placeOf(machine, step);
    for (const { id } of KIT) {
      const strength = LOUD[patterns[place.pattern][id][place.step]] * levels[id];
      if (strength > 0 && !muted.includes(id)) hits.push({ drum: id, strength, at });
    }
  }
  return hits;
}

/** All of its turns as what a loop plays. The loop begins at the machine's own start. */
export function asLoop(machine: Machine): { beats: number; events: LoopEvent[] } {
  const beats = turns(machine).length * BEATS_PER_BAR;
  return { beats, events: hitsBetween(machine, 0, 0, beats).map(({ drum, strength, at }) => ({ sound: { drum, strength }, at, length: 0, exact: true })) };
}
