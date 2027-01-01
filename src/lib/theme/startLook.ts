/** Remembers what the window looked like, so the next start begins with it. The script in index.html reads both keys. */

const ACCENT_KEY = "glint_last_accent";
const BACKGROUND_KEY = "glint_last_background";

export interface LastAccent {
  dark: boolean;
  hue: string;
  primary: string;
  text: string;
  hex: string;
}

function save(key: string, value: unknown) {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // The next start only looks plainer
  }
}

/** Only for colors from an album. A chosen accent is in the settings already. */
export const rememberAccent = (accent: LastAccent) => save(ACCENT_KEY, accent);

/** The album color the page started with, or null when it started with the chosen accent. */
export const startAccentHex = (): string | null => document.documentElement.dataset.lastAccent || null;

/** Turns any CSS color into #rrggbb. */
function toHex(color: string): string | null {
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = 1;
  const ctx = canvas.getContext("2d");
  if (!ctx) return null;
  ctx.fillStyle = color;
  ctx.fillRect(0, 0, 1, 1);
  const [r, g, b, a] = ctx.getImageData(0, 0, 1, 1).data;
  return a === 255 ? `#${[r, g, b].map((v) => v.toString(16).padStart(2, "0")).join("")}` : null;
}

/** Saves the page's background and returns it as #rrggbb. */
export function rememberBackground(dark: boolean): string | null {
  const color = toHex(getComputedStyle(document.body).backgroundColor);
  if (color) save(BACKGROUND_KEY, { dark, color });
  return color;
}
