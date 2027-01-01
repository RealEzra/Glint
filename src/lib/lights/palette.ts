export type LightColors = [string, string, string];

const BUCKETS = 24;

function hueOf(r: number, g: number, b: number): number {
  const max = Math.max(r, g, b);
  const range = max - Math.min(r, g, b);
  if (range === 0) return 0;
  const sixth = max === r ? (g - b) / range : max === g ? 2 + (b - r) / range : 4 + (r - g) / range;
  return (sixth * 60 + 360) % 360;
}

const apart = (a: number, b: number) => Math.abs(((a - b + 540) % 360) - 180);

/** A bright, clear version of a color. On a lamp, dark and grayish colors all look like dim white. */
function clear([r, g, b]: number[]): string {
  const max = Math.max(r, g, b, 1);
  const min = Math.min(r, g, b);
  const range = Math.max(1, max - min);
  // The weakest part goes down until the color is at least 70% saturated
  const floor = Math.min(min / max, 0.3);
  const hex = [r, g, b].map((v) => Math.round(255 * (floor + ((v - min) / range) * (1 - floor))));
  return `#${hex.map((v) => v.toString(16).padStart(2, "0")).join("")}`;
}

/** The same color, this many degrees further around the color wheel. */
function turned(hex: string, degrees: number): string {
  const rgb = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
  const [max, min] = [Math.max(...rgb), Math.min(...rgb)];
  const hue = hueOf(rgb[0], rgb[1], rgb[2]) + degrees;
  const parts = [0, 120, 240].map((at) => Math.round(min + (max - min) * Math.max(0, Math.min(1, 2 - apart(hue, at) / 60))));
  return `#${parts.map((v) => v.toString(16).padStart(2, "0")).join("")}`;
}

/** Warm to cool white, for black and white covers. */
export const WHITES: LightColors = ["#ffd9b0", "#fff0e0", "#dce8ff"];

/** Picks up to three different colors from a cover's pixels (RGBA), the strongest first. */
export function lightColors(pixels: ArrayLike<number>): LightColors {
  const buckets = Array.from({ length: BUCKETS }, () => ({ weight: 0, sum: [0, 0, 0] }));
  for (let i = 0; i < pixels.length; i += 4) {
    if (pixels[i + 3] < 128) continue;
    const rgb = [pixels[i], pixels[i + 1], pixels[i + 2]];
    const max = Math.max(...rgb);
    const range = max - Math.min(...rgb);
    if (max < 40 || range < 24 || range / max < 0.15) continue;
    const weight = (range / 255) * (max / 255);
    const bucket = buckets[Math.floor((hueOf(rgb[0], rgb[1], rgb[2]) / 360) * BUCKETS) % BUCKETS];
    bucket.weight += weight;
    rgb.forEach((v, c) => (bucket.sum[c] += v * weight));
  }
  const strong = buckets.filter((b) => b.weight > 0).sort((a, b) => b.weight - a.weight);
  if (strong.length === 0 || strong.reduce((sum, b) => sum + b.weight, 0) < pixels.length / 4 / 200) return WHITES;
  const picked: { hue: number; hex: string }[] = [];
  for (const { weight, sum } of strong) {
    if (picked.length === 3 || weight < strong[0].weight * 0.05) break;
    const hue = hueOf(sum[0], sum[1], sum[2]);
    if (picked.every((p) => apart(p.hue, hue) >= 30)) picked.push({ hue, hex: clear(sum.map((v) => v / weight)) });
  }
  const [a, b, c = a] = picked.map((p) => p.hex);
  // With a single color nothing would seem to move, so its neighbors join in
  return b ? [a, b, c] : [a, turned(a, 35), turned(a, -35)];
}

/** The colors of a cover, or null when it can't be read. */
export function coverLightColors(url: string): Promise<LightColors | null> {
  return new Promise((resolve) => {
    const img = new Image();
    img.crossOrigin = "anonymous";
    img.onload = () => {
      try {
        const size = 24;
        const canvas = document.createElement("canvas");
        canvas.width = canvas.height = size;
        const ctx = canvas.getContext("2d", { willReadFrequently: true });
        if (!ctx) return resolve(null);
        ctx.drawImage(img, 0, 0, size, size);
        resolve(lightColors(ctx.getImageData(0, 0, size, size).data));
      } catch {
        resolve(null);
      }
    };
    img.onerror = () => resolve(null);
    img.src = url;
  });
}
