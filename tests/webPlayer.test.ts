import { expect, test } from "bun:test";
import { followVolume, UNMUTE_VOLUME } from "../src/lib/companion/volume";
import { canHideButtons, isCarThingSize, isHandheld } from "../src/lib/runtime";

test("only the Car Thing can be without playback buttons, never a phone or tablet", () => {
  const optional = (w: number, h: number, ambient = false) =>
    canHideButtons({ ambient, portrait: h > w && w < 620, carThing: isCarThingSize(w, h) });
  expect(optional(800, 480)).toBe(true);
  expect(optional(800, 480, true)).toBe(false);
  for (const [w, h] of [[390, 844], [844, 390], [667, 320], [768, 1024], [1024, 768], [480, 800]]) expect(optional(w, h)).toBe(false);
});

test("a phone shows the computer's volume, and unmutes to it", () => {
  const start = { volumePercent: 80, volumeKnown: false, previousVolume: UNMUTE_VOLUME };
  expect(followVolume(start, undefined, 1000, 0)).toBeNull();
  expect(followVolume(start, 20, 1000, 0)).toEqual({ volumePercent: 20, volumeKnown: true, previousVolume: 20 });
  // Even when the guess was right
  expect(followVolume(start, 80, 1000, 0)).toMatchObject({ volumeKnown: true });
  // Muted before the phone looked, so nobody knows how loud it was
  expect({ ...start, ...followVolume(start, 0, 1000, 0) }.previousVolume).toBeLessThan(50);
  const known = { volumePercent: 20, volumeKnown: true, previousVolume: 20 };
  expect(followVolume(known, 20, 1000, 0)).toBeNull();
  expect(followVolume(known, 0, 1000, 0)).toEqual({ volumePercent: 0, volumeKnown: true });
  // Someone is moving the slider here, or was when this was asked
  expect(followVolume(known, 60, 1000, 1200)).toBeNull();
});

test("tablets keep the same player when they're turned", () => {
  const mac = "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Safari/605.1.15";
  expect(isHandheld(mac, 5)).toBe(true);
  expect(isHandheld(mac, 0)).toBe(false);
  expect(isHandheld("Mozilla/5.0 (Linux; Android 15; SM-X700) AppleWebKit/537.36 Chrome/130.0 Safari/537.36", 5)).toBe(true);
  // Windows laptops can have a touch screen too
  expect(isHandheld("Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/130.0 Safari/537.36", 10)).toBe(false);
});
