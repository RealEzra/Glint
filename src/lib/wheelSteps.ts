/** A pause this long between wheel events starts a new turn. */
const REST_MS = 120;
/** The notches of a mouse wheel all have the same size, and it isn't small. */
const NOTCH_PX = 80;
const NOTCH_GAP_MS = 90;
/** A second push on a trackpad is clearly stronger than what was left of the first one. */
const PUSH_GAP_MS = 250;

/**
 * Turns wheel events into single steps: one for each notch of a mouse wheel, and one for a swipe on a trackpad, whose
 * run-out goes on for a while.
 */
export function createWheelSteps() {
  let lastEvent = -Infinity;
  let lastStep = -Infinity;
  let lastSize = 0;
  return (delta: number, now: number): -1 | 0 | 1 => {
    const size = Math.abs(delta);
    if (size === 0) return 0;
    const rested = now - lastEvent > REST_MS;
    const notch = size >= NOTCH_PX && size === lastSize && now - lastStep >= NOTCH_GAP_MS;
    const push = size > lastSize * 1.6 && size > 20 && now - lastStep > PUSH_GAP_MS;
    lastEvent = now;
    lastSize = size;
    if (!rested && !notch && !push) return 0;
    lastStep = now;
    return delta > 0 ? 1 : -1;
  };
}
