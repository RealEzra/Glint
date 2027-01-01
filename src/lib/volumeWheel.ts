/** One notch of a mouse wheel is about 100 pixels, so it changes the volume by 4%. */
const PIXELS_PER_PERCENT = 25;
const LINE_PIXELS = 100 / 3;

/**
 * Turns the scroll wheel into volume steps, up being louder. Trackpads send many tiny moves, which add up
 * until they make a whole percent.
 */
export function createVolumeWheel() {
  let rest = 0;
  return ({ deltaY, deltaMode }: Pick<WheelEvent, "deltaY" | "deltaMode">): number => {
    const pixels = deltaMode === 0 ? deltaY : deltaMode === 1 ? deltaY * LINE_PIXELS : Math.sign(deltaY) * 100;
    // Turning back should work right away
    if (Math.sign(pixels) !== Math.sign(rest)) rest = 0;
    rest += pixels;
    const steps = Math.trunc(rest / PIXELS_PER_PERCENT);
    rest -= steps * PIXELS_PER_PERCENT;
    return steps === 0 ? 0 : -steps;
  };
}
