/** Snow that settles on top of a cover. Everything is in pixels, with 0 at the cover's top edge. */

export const GROWS_MS = 15 * 60_000;

/** How much of the snow is there after a while. Quick at first, since most songs end long before it's done. */
export const snowGrown = (ms: number) => 1 - (1 - Math.max(0, Math.min(1, ms / GROWS_MS))) ** 2.6;

/** As high as it gets. */
export const snowDepth = (width: number) => Math.min(24, width * 0.066);

const smooth = (x: number) => {
  const t = Math.max(0, Math.min(1, x));
  return t * t * (3 - 2 * t);
};

/** A line through points without corners. */
function curve(points: [number, number][]): string {
  const at = (n: number) => n.toFixed(2);
  let path = `M${at(points[0][0])} ${at(points[0][1])}`;
  for (let i = 1; i < points.length - 1; i++) {
    const [x, y] = points[i];
    const next = points[i + 1];
    path += `Q${at(x)} ${at(y)} ${at((x + next[0]) / 2)} ${at((y + next[1]) / 2)}`;
  }
  const last = points[points.length - 1];
  return `${path}L${at(last[0])} ${at(last[1])}`;
}

export interface SnowShape {
  /** The outline from above, for the snow behind the cover's edge. */
  top: [number, number][];
  /** The snow behind the cover, which hides its lower part. */
  behind: string;
  /** What lies on the front of the edge. */
  lip: string;
  /** All of it in one piece, for when it slides off. */
  whole: string;
}

/** Soft mounds that get thin where the corners begin to bend, and follow them down. `roll` gives numbers from 0 to 1. */
export function snowShape(width: number, radius: number, roll: () => number): SnowShape {
  const depth = snowDepth(width);
  const r = Math.min(radius, width / 2);
  // Where a corner is steeper than this, snow doesn't stay
  const from = r * 0.22;
  const [a, b, c] = [roll(), roll(), roll()];
  const wave = (u: number, times: number, start: number) => Math.sin(Math.PI * 2 * (u * times + start));
  const corner = (x: number) => {
    const into = r - Math.min(x, width - x);
    return into <= 0 ? 0 : r - Math.sqrt(r * r - into * into);
  };
  const top: [number, number][] = [];
  const edge: [number, number][] = [];
  const lip: [number, number][] = [];
  const steps = 56;
  for (let i = 0; i <= steps; i++) {
    const u = i / steps;
    const x = from + u * (width - 2 * from);
    const taper = smooth(u / 0.16) * smooth((1 - u) / 0.16);
    const mound = 0.66 + 0.19 * wave(u, 1.3, a) + 0.1 * wave(u, 2.9, b) + 0.05 * wave(u, 6.1, c);
    top.push([x, corner(x) - depth * mound * taper]);
    edge.push([x, corner(x) + (1.2 + (0.9 + wave(u, 4.3, b)) * depth * 0.07) * taper]);
    // Starts above the thin line around the cover, which would show through the snow otherwise
    lip.push([x, corner(x) - Math.min(1.8, depth * mound) * taper]);
  }
  const back = curve([...edge].reverse()).replace("M", "L");
  const under = depth + r;
  return {
    top,
    behind: `${curve(top)}L${width - from} ${under}L${from} ${under}Z`,
    lip: `${curve(lip)}${back}Z`,
    whole: `${curve(top)}${back}Z`,
  };
}
