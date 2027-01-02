import type { Box } from "@/lib/party/freeSky";

const DAY_MS = 86_400_000;
/** From one full moon to the next, on average. It can be half a day off, which nobody sees. */
const MONTH_MS = 29.530588 * DAY_MS;
const A_FULL_MOON = Date.UTC(2000, 0, 21, 4, 40);
/** A night counts from its middle, so that's three nights. */
const NEAR_MS = 1.5 * DAY_MS;

/** Whether it's night, and the moon is full or nearly. Without a place nobody knows when the sun sets, but by seven it's evening everywhere. */
export function isFullMoonNight(now: Date): boolean {
  const hour = now.getHours();
  if (hour >= 6 && hour < 19) return false;
  const midnight = new Date(now.getFullYear(), now.getMonth(), now.getDate() + (hour >= 19 ? 1 : 0)).getTime();
  const since = (((midnight - A_FULL_MOON) % MONTH_MS) + MONTH_MS) % MONTH_MS;
  return Math.min(since, MONTH_MS - since) <= NEAR_MS;
}

/** Where the moon is, in pixels from the upper left. `to` is where its way ends, which is the same place where there's no room to move. */
export interface MoonPlace {
  size: number;
  y: number;
  from: number;
  to: number;
}

const inside = (cards: readonly Box[], x: number, y: number) => cards.some((c) => x >= c.left && x <= c.right && y >= c.top && y <= c.bottom);

/** How much of a moon with its upper left corner here isn't behind a card, from 0 to 1. */
function seen(cards: readonly Box[], x: number, y: number, size: number): number {
  let [free, all] = [0, 0];
  for (let i = -3; i <= 3; i++) {
    for (let k = -3; k <= 3; k++) {
      if (Math.hypot(i, k) > 3.2) continue;
      all++;
      if (!inside(cards, x + size * (0.5 + i / 7), y + size * (0.5 + k / 7))) free++;
    }
  }
  return free / all;
}

const STEPS = 12;
const range = (from: number, to: number, steps = STEPS) => Array.from({ length: steps + 1 }, (_, i) => from + ((to - from) * i) / steps);

/** A big moon that crosses the sky behind the cards, or a small one in a gap between them. It never gets behind `texts`, which would be hard to read then. Null where there's no room. */
export function placeMoon(cards: readonly Box[], texts: readonly Box[], width: number, height: number): MoonPlace | null {
  const big = Math.min(width, height) * 0.34;
  const edge = Math.min(width, height) * 0.03;
  const across = range(edge, width - edge - big);
  const reads = (x: number, y: number) => texts.every((t) => x + big < t.left || x > t.right || y + big < t.top || y > t.bottom);
  const rows = range(edge, Math.max(edge, height * 0.5 - big / 2)).map((y) => {
    const along = across.map((x) => (reads(x, y) ? seen(cards, x, y, big) : 0));
    const start = along.findIndex((part) => part > 0.75);
    let end = start;
    while (start >= 0 && end < STEPS && reads(across[end + 1], y)) end++;
    return { y, start, end, shown: along.slice(start, end + 1).reduce((a, b) => a + b, 0) };
  }).filter((row) => row.start >= 0);
  if (rows.length > 0) {
    // The higher one, unless there's clearly more to see of it further down
    const { y, start, end } = rows.reduce((a, b) => (b.shown > a.shown + 0.5 ? b : a));
    return { size: big, y, from: across[start], to: across[end] };
  }
  const covers = [...cards, ...texts];
  for (const part of [0.24, 0.17, 0.12]) {
    const size = Math.min(width, height) * part;
    for (const y of range(edge * 0.5, height * 0.6, STEPS * 2)) {
      // The upper right is the quietest corner
      const x = range(edge, width - edge - size, STEPS * 3).reverse().find((at) => seen(covers, at, y, size) > 0.85);
      if (x !== undefined) return { size, y, from: x, to: x };
    }
  }
  return null;
}
