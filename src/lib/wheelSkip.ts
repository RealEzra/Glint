/** A pause this long between wheel events starts a new turn. */
const TURN_GAP_MS = 200;
const MIN_SKIP_GAP_MS = 400;

/**
 * Turns wheel events into song skips. One trackpad swipe sends dozens of events, so everything
 * without a pause counts as a single turn.
 */
export function createWheelSkip() {
  let lastEvent = -Infinity;
  let lastSkip = -Infinity;
  return (deltaY: number, now: number): "next" | "previous" | null => {
    if (deltaY === 0) return null;
    const sameTurn = now - lastEvent < TURN_GAP_MS;
    lastEvent = now;
    if (sameTurn || now - lastSkip < MIN_SKIP_GAP_MS) return null;
    lastSkip = now;
    return deltaY > 0 ? "next" : "previous";
  };
}
