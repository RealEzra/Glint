import { type Oklch, oklchToRgb } from "@/lib/theme/palette";

/** Party mode's gradient. A color depends only on the place in the window and the time, so everything in it fits together. */

export const TURN_MS = 50_000;

/** Bright enough on dark surfaces, and dark enough on light ones, to read all around the color wheel. */
export const PARTY_COLORS = {
  dark: { accent: { l: 0.79, c: 0.145 }, ink: { l: 0.88, c: 0.1 }, wash: { l: 0.235, c: 0.08 }, onAccent: "oklch(0.13 0.02 280)" },
  light: { accent: { l: 0.46, c: 0.16 }, ink: { l: 0.36, c: 0.13 }, wash: { l: 0.945, c: 0.05 }, onAccent: "oklch(1 0 0)" },
} as const;

/** Colors for a layer that only gives its hue to what's below it. */
const TINT = { l: 0.7, c: 0.17 };

/** The hue in degrees at a place from 0 to 1 across and down the window, at a moment from 0 to 1 of a full turn. */
export function hueAt(x: number, y: number, turn: number): number {
  // The slow wave keeps it from looking like a ruler-straight stripe
  const wave = 16 * Math.sin(2 * Math.PI * (x * 0.8 + y * 0.6 - turn));
  return (((turn * 360 + x * 130 + y * 70 + wave) % 360) + 360) % 360;
}

export const turnAt = (now: number) => (now % TURN_MS) / TURN_MS;

/** Whole degrees, so a color is only written when it really changes. */
export const cssColor = ({ l, c }: Pick<Oklch, "l" | "c">, hue: number) => `oklch(${l} ${c} ${Math.round(hue) % 360})`;

export function hexColor({ l, c }: Pick<Oklch, "l" | "c">, hue: number): string {
  return `#${oklchToRgb({ l, c, h: hue }).map((v) => v.toString(16).padStart(2, "0")).join("")}`;
}

export interface Area {
  /** All from 0 to 1 of the window. */
  x: number;
  y: number;
  width: number;
  height: number;
}

const FILL_STOPS = 5;

/** The part of the gradient that lies behind something wide, such as the seek bar. */
export function fillFor(color: Pick<Oklch, "l" | "c">, area: Area, turn: number): string {
  const y = area.y + area.height / 2;
  const stops = Array.from({ length: FILL_STOPS }, (_, i) => cssColor(color, hueAt(area.x + (area.width * i) / (FILL_STOPS - 1), y, turn)));
  return `linear-gradient(90deg, ${stops.join(", ")})`;
}

const tables = new Map<string, Uint8ClampedArray>();

/** The RGB values of every whole degree. */
function wheel(kind: "dark" | "light" | "tint"): Uint8ClampedArray {
  let table = tables.get(kind);
  if (!table) {
    const { l, c } = kind === "tint" ? TINT : PARTY_COLORS[kind].wash;
    table = new Uint8ClampedArray(360 * 3);
    for (let h = 0; h < 360; h++) table.set(oklchToRgb({ l, c, h }), h * 3);
    tables.set(kind, table);
  }
  return table;
}

/** Fills a tiny picture (RGBA) with the gradient. The browser stretches it smoothly over the whole window. */
export function paintGradient(pixels: Uint8ClampedArray, columns: number, rows: number, area: Area, turn: number, kind: "dark" | "light" | "tint") {
  const colors = wheel(kind);
  for (let row = 0; row < rows; row++) {
    const y = area.y + (area.height * (row + 0.5)) / rows;
    for (let column = 0; column < columns; column++) {
      const from = (Math.round(hueAt(area.x + (area.width * (column + 0.5)) / columns, y, turn)) % 360) * 3;
      const to = (row * columns + column) * 4;
      pixels[to] = colors[from];
      pixels[to + 1] = colors[from + 1];
      pixels[to + 2] = colors[from + 2];
      pixels[to + 3] = 255;
    }
  }
}
