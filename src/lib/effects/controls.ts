import { type CutId, CUTS, filterCutoffs, HOLD_EFFECTS, type HoldEffect } from "@/lib/local/effects";

/** This close to the middle, the filter is off. */
const SNAP = 0.06;

const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value));

/** Where the filter ends up when a control points at `at`, from -1 to 1. */
export function snapFilter(at: number): number {
  return Math.abs(at) < SNAP ? 0 : Math.round(clamp(at, -1, 1) * 100) / 100;
}

/** One key press on the filter. It always stops in the middle on the way to the other side. */
export function stepFilter(filter: number, by: number): number {
  const to = Math.round(clamp(filter + by, -1, 1) * 100) / 100;
  if (filter && Math.sign(to) !== Math.sign(filter)) return 0;
  // Steps smaller than the snap would never leave the middle
  return Math.abs(to) < SNAP ? (filter ? 0 : Math.sign(by) * SNAP) : to;
}

const hertz = (value: number) => (value < 995 ? `${Math.round(value / 10) * 10} Hz` : `${(value / 1000).toFixed(1)} kHz`);

/** What the filter does right now, in words. */
export function filterText(filter: number): string {
  const { lowPass, highPass } = filterCutoffs(filter);
  if (Math.abs(filter) < 0.02) return "Off";
  return filter < 0 ? `Below ${hertz(lowPass)}` : `Above ${hertz(highPass)}`;
}

type Pressed = Pick<KeyboardEvent, "code" | "key" | "shiftKey">;

/** Which effect a number key holds. Goes by where the key is, because some keyboards need Shift to type numbers. */
export function holdKey({ code, key, shiftKey }: Pressed): HoldEffect | null {
  const at = /^(?:Digit|Numpad)([1-9])$/.exec(code);
  // Without Num Lock, those keys move around the page
  if (!at || shiftKey || (code.startsWith("Numpad") && !/^\d$/.test(key))) return null;
  return HOLD_EFFECTS[Number(at[1]) - 1]?.id ?? null;
}

/** Which part of the song a number key takes out. */
export function cutKey({ code, shiftKey }: Pressed): CutId | null {
  const at = /^Digit(\d)$/.exec(code)?.[1];
  return (!shiftKey && CUTS.find((cut) => cut.key === at)?.id) || null;
}

/** A–B loops have to be a bit longer than this. */
export const SHORTEST_LOOP_MS = 500;

/** The loop for "Last 10 seconds". Null right at the start of a song. */
export function lastSeconds(seconds: number, positionMs: number): { from: number; to: number } | null {
  const from = Math.max(0, positionMs - seconds * 1000);
  return positionMs - from > SHORTEST_LOOP_MS ? { from, to: positionMs } : null;
}

/** How long until a loop has to go back to its start, or null while the song isn't inside it. */
export function msUntilLoop(
  { progressMs, progressUpdatedAt, speed }: { progressMs: number; progressUpdatedAt: number; speed: number },
  loopB: number,
  now: number
): number | null {
  if (progressMs >= loopB || speed <= 0) return null;
  return Math.max(0, (loopB - progressMs) / speed - (now - progressUpdatedAt));
}

/** Whether the song just went from the end of a loop back to its start. */
export function loopedBack(beforeMs: number, nowMs: number, loopA: number, loopB: number): boolean {
  return beforeMs > loopB - 1100 && Math.abs(nowMs - loopA) < 400 && beforeMs - nowMs > (loopB - loopA) / 2;
}

export const CLIMB_FROM = 0.7;
const CLIMB_STEP = 0.05;

/** The next speed while practicing. It stops at normal speed. */
export function climbSpeed(speed: number): number {
  return speed >= 1 ? speed : Math.min(1, Math.round((speed + CLIMB_STEP) * 100) / 100);
}
