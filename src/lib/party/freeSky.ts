/** What the sky surprises need to know: how much of the Ambient player's background can be seen beside its cards. */

export interface Box {
  left: number;
  top: number;
  right: number;
  bottom: number;
}

const POINTS = 20;

/** The part of the window that no card covers, from 0 to 1. Cards may overlap, so points are counted instead of sizes. */
export function freeSky(cards: readonly Box[], width: number, height: number): number {
  let free = 0;
  for (let i = 0; i < POINTS; i++) {
    for (let k = 0; k < POINTS; k++) {
      const [x, y] = [((i + 0.5) * width) / POINTS, ((k + 0.5) * height) / POINTS];
      if (!cards.some((c) => x >= c.left && x <= c.right && y >= c.top && y <= c.bottom)) free++;
    }
  }
  return free / (POINTS * POINTS);
}

/** With less than this, something in the sky would only show as slivers at the edge. */
const ENOUGH = 1 / 3;

/** Whether the cards hide most of the sky now. What passes by then goes in front of them. */
export function isSkyHidden(): boolean {
  const cards = [...document.querySelectorAll(".ambient-shell .glass-panel")].map((card) => card.getBoundingClientRect());
  return freeSky(cards, window.innerWidth, window.innerHeight) < ENOUGH;
}
