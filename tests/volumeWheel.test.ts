import { expect, test } from "bun:test";
import { createVolumeWheel } from "../src/lib/volumeWheel";

test("a notch of the wheel is a small step, and up is louder", () => {
  const wheel = createVolumeWheel();
  expect(wheel({ deltaY: -100, deltaMode: 0 })).toBe(4);
  expect(wheel({ deltaY: 100, deltaMode: 0 })).toBe(-4);
  // Firefox counts lines
  expect(createVolumeWheel()({ deltaY: -3, deltaMode: 1 })).toBe(4);
});

test("small moves of a trackpad add up, and turning back starts over", () => {
  const wheel = createVolumeWheel();
  const total = Array.from({ length: 20 }, () => wheel({ deltaY: -5, deltaMode: 0 })).reduce((a, b) => a + b, 0);
  expect(total).toBe(4);
  wheel({ deltaY: -20, deltaMode: 0 });
  expect(wheel({ deltaY: 25, deltaMode: 0 })).toBe(-1);
});
