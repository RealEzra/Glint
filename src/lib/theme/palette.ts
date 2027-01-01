/** Finds the colors of an album cover. The accent, the backdrop and the visualizers all use these, so they always match. */
export interface Oklch {
  l: number;
  c: number;
  h: number;
}

export interface CoverPalette {
  /** The strongest color as it is on the cover. */
  main: Oklch;
  /** Three colors that are far enough apart to tell from each other, made fit for glows. The first follows `main`. */
  colors: [Oklch, Oklch, Oklch];
  /** Black-and-white covers get silver light instead of a color that isn't there. */
  mono: boolean;
}

const linear = (v: number) => {
  const c = v / 255;
  return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
};
const gamma = (v: number) => Math.round(255 * Math.max(0, Math.min(1, v <= 0.0031308 ? v * 12.92 : 1.055 * v ** (1 / 2.4) - 0.055)));

export function rgbToOklch(r: number, g: number, b: number): Oklch {
  const [lr, lg, lb] = [linear(r), linear(g), linear(b)];
  const l = Math.cbrt(0.4122214708 * lr + 0.5363325363 * lg + 0.0514459929 * lb);
  const m = Math.cbrt(0.2119034982 * lr + 0.6806995451 * lg + 0.1073969566 * lb);
  const s = Math.cbrt(0.0883024619 * lr + 0.2817188376 * lg + 0.6299787005 * lb);
  const a = 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s;
  const bb = 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s;
  return {
    l: 0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s,
    c: Math.hypot(a, bb),
    h: ((Math.atan2(bb, a) * 180) / Math.PI + 360) % 360,
  };
}

export function oklchToRgb({ l, c, h }: Oklch): [number, number, number] {
  const a = c * Math.cos((h * Math.PI) / 180);
  const b = c * Math.sin((h * Math.PI) / 180);
  const L = (l + 0.3963377774 * a + 0.2158037573 * b) ** 3;
  const M = (l - 0.1055613458 * a - 0.0638541728 * b) ** 3;
  const S = (l - 0.0894841775 * a - 1.291485548 * b) ** 3;
  return [
    gamma(4.0767416621 * L - 3.3077115913 * M + 0.2309699292 * S),
    gamma(-1.2684380046 * L + 2.6097574011 * M - 0.3413193965 * S),
    gamma(-0.0041960863 * L - 0.7034186147 * M + 1.707614701 * S),
  ];
}

/** Screens can't show every strong color. They turn a deep orange red, so take some strength out instead. */
export function showable(color: Oklch): Oklch {
  const shown = { ...color };
  const drift = () => Math.abs(((rgbToOklch(...oklchToRgb(shown)).h - color.h + 540) % 360) - 180);
  while (shown.c > 0.05 && drift() > 4) shown.c -= 0.005;
  return shown;
}

const BUCKETS = 36;
/** Closer than this, two hues look like the same color in a blurred backdrop. */
const APART = 40;
/** How much of the strongest color another one needs, so a tiny logo doesn't tint the room. */
const ENOUGH = 0.05;
/** The part of the cover that has to have some color. */
const COLORFUL = 0.02;

const clamp = (v: number, min: number, max: number) => Math.max(min, Math.min(max, v));
const hueGap = (a: number, b: number) => Math.abs(((a - b + 540) % 360) - 180);
const turn = (h: number, by: number) => (h + by + 360) % 360;

/** Takes the pixels of a small copy of the cover, as RGBA. */
export function paletteFromPixels(data: ArrayLike<number>): CoverPalette {
  const buckets = Array.from({ length: BUCKETS }, () => ({ weight: 0, cos: 0, sin: 0, c: 0, l: 0 }));
  let light = 0;
  let count = 0;
  let colorful = 0;
  for (let i = 0; i < data.length; i += 4) {
    // Around a logo without a background there's nothing to see, and it reads as black
    if (data[i + 3] < 128) continue;
    const { l, c, h } = rgbToOklch(data[i], data[i + 1], data[i + 2]);
    light += l;
    count++;
    if (l < 0.14 || l > 0.94 || c < 0.03) continue;
    colorful++;
    const weight = (c * c + 0.002) * Math.max(0.2, 1 - Math.abs(l - 0.6) * 1.1);
    const bucket = buckets[Math.floor(h / (360 / BUCKETS)) % BUCKETS];
    bucket.weight += weight;
    bucket.cos += Math.cos((h * Math.PI) / 180) * weight;
    bucket.sin += Math.sin((h * Math.PI) / 180) * weight;
    bucket.c += c * weight;
    bucket.l += l * weight;
  }

  const average = count ? light / count : 0.6;
  if (!count || colorful / count < COLORFUL) {
    const silver = (l: number): Oklch => ({ l, c: 0.012, h: 260 });
    return { main: { l: average, c: 0.015, h: 260 }, colors: [silver(0.74), silver(0.56), silver(0.42)], mono: true };
  }

  const found = buckets
    .filter((b) => b.weight > 0)
    .sort((a, b) => b.weight - a.weight)
    .map((b) => ({ weight: b.weight, l: b.l / b.weight, c: b.c / b.weight, h: ((Math.atan2(b.sin, b.cos) * 180) / Math.PI + 360) % 360 }));
  const main = found[0];
  const chosen: Oklch[] = [main];
  for (const color of found) {
    if (chosen.length === 3) break;
    if (color.weight >= main.weight * ENOUGH && chosen.every((c) => hueGap(c.h, color.h) >= APART)) chosen.push(color);
  }
  // Covers with one color get neighbors of it, so the backdrop still has depth
  const spare: Oklch[] = [
    { l: main.l - 0.14, c: main.c * 0.9, h: turn(main.h, -24) },
    { l: main.l + 0.08, c: main.c * 0.8, h: turn(main.h, 24) },
  ];
  while (chosen.length < 3) chosen.push(spare[chosen.length - 1]);

  const glow = ({ l, c, h }: Oklch): Oklch => ({ l: clamp(l, 0.42, 0.76), c: clamp(c * 1.15, 0.05, 0.24), h });
  return {
    main: { l: main.l, c: main.c, h: Math.round(main.h * 10) / 10 },
    colors: [glow(chosen[0]), glow(chosen[1]), glow(chosen[2])],
    mono: false,
  };
}

const SIZE = 32;
const MAX_CACHED = 200;
const cache = new Map<string, Promise<CoverPalette | null>>();
const known = new Map<string, CoverPalette>();

/** The palette of a cover that was read before, without waiting. */
export const knownPalette = (url: string): CoverPalette | undefined => known.get(url);

/** Null when the cover can't be loaded or read. */
export function coverPalette(url: string): Promise<CoverPalette | null> {
  const cached = cache.get(url);
  if (cached) return cached;
  const reading = new Promise<CoverPalette | null>((resolve) => {
    const img = new Image();
    img.crossOrigin = "anonymous";
    img.onload = () => {
      try {
        const canvas = document.createElement("canvas");
        canvas.width = canvas.height = SIZE;
        const ctx = canvas.getContext("2d", { willReadFrequently: true });
        if (!ctx) return resolve(null);
        ctx.drawImage(img, 0, 0, SIZE, SIZE);
        resolve(paletteFromPixels(ctx.getImageData(0, 0, SIZE, SIZE).data));
      } catch {
        resolve(null);
      }
    };
    img.onerror = () => resolve(null);
    img.src = url;
  }).then((palette) => {
    // It may work the next time
    if (!palette) cache.delete(url);
    else {
      if (known.size >= MAX_CACHED) known.delete(known.keys().next().value!);
      known.set(url, palette);
    }
    return palette;
  });
  if (cache.size >= MAX_CACHED) cache.delete(cache.keys().next().value!);
  cache.set(url, reading);
  return reading;
}
