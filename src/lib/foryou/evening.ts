/** An evening drawn as a line: how lively it should be from now until bedtime. Songs follow it. */

/** Heights from 0 (calm) to 1 (lively), evenly spread over the evening. */
export type Curve = readonly number[];

/** Enough for three ups and downs, and few enough to reach each with the keyboard. */
export const POINTS = 13;
export const SHORTEST_MINUTES = 30;
const LONGEST_MINUTES = 12 * 60;
const DAY_MINUTES = 24 * 60;

const inRange = (v: number) => Math.min(1, Math.max(0, v));
const shape = (height: (part: number) => number): Curve => Array.from({ length: POINTS }, (_, i) => inRange(height(i / (POINTS - 1))));
const bump = (part: number, at: number, width: number) => Math.exp(-(((part - at) / width) ** 2));

export const SHAPES: { id: string; label: string; curve: Curve }[] = [
  { id: "evening", label: "Up, then to bed", curve: shape((p) => 0.28 + 0.62 * bump(p, 0.45, 0.24) - 0.2 * p) },
  { id: "late", label: "Late party", curve: shape((p) => 0.3 + 0.66 * bump(p, 0.75, 0.34) - (p > 0.95 ? 0.15 : 0)) },
  { id: "waves", label: "Waves", curve: shape((p) => 0.5 - 0.34 * Math.cos(p * Math.PI * 4) - 0.14 * p) },
  { id: "unwind", label: "Only down", curve: shape((p) => 0.72 - 0.66 * p) },
];

/** How steep the line is at a point: flat where it turns, so it never swings past its points. */
function slopeAt(curve: Curve, i: number): number {
  const before = curve[i] - curve[i - 1];
  const after = curve[i + 1] - curve[i];
  if (i === 0 || i === curve.length - 1) return i === 0 ? after : before;
  return before * after <= 0 ? 0 : (2 * before * after) / (before + after);
}

/** The height at a part of the evening. */
export function curveAt(curve: Curve, part: number): number {
  const at = inRange(part) * (curve.length - 1);
  const i = Math.min(curve.length - 2, Math.floor(at));
  const t = at - i;
  const [from, to] = [curve[i], curve[i + 1]];
  const rest = 1 - t;
  return inRange(from * rest * rest * (1 + 2 * t) + to * t * t * (1 + 2 * rest) + slopeAt(curve, i) * t * rest * rest - slopeAt(curve, i + 1) * t * t * rest);
}

export interface Touch {
  /** 0 is now, 1 is the end. */
  x: number;
  y: number;
}

/** Draws over part of the line. What's before `locked` has been played already. */
export function drawOver(curve: Curve, from: Touch, to: Touch, locked = 0): Curve {
  const near = 0.5 / (curve.length - 1);
  const [left, right] = from.x <= to.x ? [from, to] : [to, from];
  return curve.map((height, i) => {
    const x = i / (curve.length - 1);
    if (x < locked || x < left.x - near || x > right.x + near) return height;
    const along = right.x > left.x ? inRange((x - left.x) / (right.x - left.x)) : to === right ? 1 : 0;
    return inRange(left.y + (right.y - left.y) * along);
  });
}

/** The rest of the line, calmer or livelier. Null keeps to one height. */
export function bendRest(curve: Curve, part: number, by: number | null, height: number): Curve {
  return curve.map((h, i) => (i / (curve.length - 1) < part ? h : inRange(by === null ? height : h + by)));
}

/** Minutes until a time like "23:30". When that's nearly now, it's tomorrow's. */
export function minutesUntil(now: Date, time: string): number | null {
  const [, h, m] = time.match(/^(\d{1,2}):(\d{2})$/) ?? [];
  if (!h) return null;
  const minutes = (Number(h) * 60 + Number(m) - now.getHours() * 60 - now.getMinutes() + DAY_MINUTES) % DAY_MINUTES;
  return Math.min(LONGEST_MINUTES, minutes < SHORTEST_MINUTES ? minutes + DAY_MINUTES : minutes);
}

const two = (n: number) => String(n).padStart(2, "0");
/** The time some minutes from now, on a quarter of an hour. */
export function timeAfter(now: Date, minutes: number): string {
  const all = Math.round((now.getHours() * 60 + now.getMinutes() + minutes) / 15) * 15;
  return `${two(Math.floor(all / 60) % 24)}:${two(all % 60)}`;
}

/** The usual bedtime in the evening, and two hours from now at other times. */
export function firstBedtime(now: Date, usual: string | null): string {
  const left = minutesUntil(now, usual ?? "23:00");
  return left !== null && left >= 60 && left <= 7 * 60 ? usual ?? "23:00" : timeAfter(now, 120);
}

/** Full hours on the way, and where they are on the line. */
export function hoursOf(from: number, minutes: number): { at: number; part: number }[] {
  const first = new Date(from);
  first.setMinutes(60, 0, 0);
  const long = minutes * 60_000;
  const hours: { at: number; part: number }[] = [];
  const step = minutes > 300 ? 2 : 1;
  for (let at = first.getTime(); at < from + long; at += 3_600_000 * step) hours.push({ at, part: (at - from) / long });
  return hours;
}
