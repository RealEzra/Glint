export type Rgb = [number, number, number];
export type Colors = [Rgb, Rgb, Rgb];

const GREEN: Rgb = [29, 185, 84];

export function parseRgba(color: string): Rgb {
  const m = color.match(/(\d+)\s*,\s*(\d+)\s*,\s*(\d+)/);
  return m ? [Number(m[1]), Number(m[2]), Number(m[3])] : [...GREEN];
}

export function hexToRgb(hex: string): Rgb {
  const clean = hex.replace("#", "").trim();
  if (!/^[0-9a-f]{6}$/i.test(clean)) return [...GREEN];
  return [0, 2, 4].map((i) => parseInt(clean.slice(i, i + 2), 16)) as Rgb;
}

export function hslToRgb(h: number, s: number, l: number): Rgb {
  const hh = ((h % 360) + 360) % 360;
  const c = (1 - Math.abs(2 * l - 1)) * s;
  const x = c * (1 - Math.abs(((hh / 60) % 2) - 1));
  const m = l - c / 2;
  const [r, g, b] = [[c, x, 0], [x, c, 0], [0, c, x], [0, x, c], [x, 0, c], [c, 0, x]][Math.floor(hh / 60)];
  return [Math.round((r + m) * 255), Math.round((g + m) * 255), Math.round((b + m) * 255)];
}

/** Turns a color around the color wheel. */
export function turnHue(color: Rgb, degrees: number): Rgb {
  if (!degrees) return color;
  const [r, g, b] = color.map((v) => v / 255);
  const [max, min] = [Math.max(r, g, b), Math.min(r, g, b)];
  const range = max - min;
  if (!range) return color;
  const l = (max + min) / 2;
  const h = max === r ? (g - b) / range : max === g ? 2 + (b - r) / range : 4 + (r - g) / range;
  return hslToRgb(h * 60 + degrees, range / (1 - Math.abs(2 * l - 1)), l);
}

export function rgba([r, g, b]: Rgb, a: number): string {
  return `rgba(${Math.round(r)}, ${Math.round(g)}, ${Math.round(b)}, ${Math.max(0, Math.min(1, a)).toFixed(3)})`;
}

export function averageEnergy(levels: number[]): number {
  return levels.length ? levels.reduce((a, b) => a + b, 0) / levels.length : 0;
}
