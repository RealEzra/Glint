/** The TV and wall display view: its settings, when it dims, where things move to, and what a remote's keys do. */

export type TvLayout = "cover" | "lyrics" | "visualizer";

export interface TvPrefs {
  layout: TvLayout;
  /** Fewer frames and no moving background, for slow devices. */
  light: boolean;
  /** What to show after nothing has played for a while. */
  idle: "clock" | "sleep";
  /** Shows a code on every TV that lets guests add songs. Only the computer's own setting counts. */
  jukeboxQr?: boolean;
}

export const TV_DEFAULTS: TvPrefs = { layout: "cover", light: false, idle: "clock" };

export const TV_LAYOUTS: { id: TvLayout; label: string; desc: string }[] = [
  { id: "cover", label: "Cover", desc: "A big cover with the song and the current lyric line" },
  { id: "lyrics", label: "Lyrics", desc: "Lyrics you can read across the room" },
  { id: "visualizer", label: "Visualizer", desc: "A visualizer that fills the screen" },
];

const isLayout = (v: unknown): v is TvLayout => TV_LAYOUTS.some((l) => l.id === v);

export function readTvPrefs(saved: unknown): TvPrefs {
  const from = (typeof saved === "object" && saved !== null ? saved : {}) as Record<string, unknown>;
  return {
    layout: isLayout(from.layout) ? from.layout : TV_DEFAULTS.layout,
    light: from.light === true,
    idle: from.idle === "sleep" ? "sleep" : "clock",
    ...(from.jukeboxQr === true && { jukeboxQr: true }),
  };
}

/** What the address asks for, so a screen without a remote can be set up from the computer. */
export function tvParams(search: string): Partial<TvPrefs> {
  const params = new URLSearchParams(search);
  const [layout, light] = [params.get("layout"), params.get("light")];
  return {
    ...(isLayout(layout) && { layout }),
    ...(light !== null && { light: light === "1" }),
  };
}

/** The address with these settings in it. The usual ones are left out, since people type it on a remote. */
export function tvSearch({ layout, light }: Pick<TvPrefs, "layout" | "light">): string {
  return `?mode=tv${layout === TV_DEFAULTS.layout ? "" : `&layout=${layout}`}${light ? "&light=1" : ""}`;
}

/** Browsers on TVs and streaming sticks. They get this view without typing more than the address. */
export function isTvBrowser(userAgent: string): boolean {
  return /SmartTV|SMART-TV|Tizen.*\bTV\b|Web0S|WebOS\.TV|NetCast|GoogleTV|Google TV|Android TV|BRAVIA|CrKey|HbbTV|\bAFT[A-Z]/.test(userAgent);
}

const DIM_AFTER = 60_000;
const IDLE_AFTER = 10 * 60_000;
/** Between two songs, some players have none for a moment. */
const NO_SONG_AFTER = 5000;

/** `quietMs` is the time since the music stopped or someone pressed a button. */
export function tvStage({ hasTrack, isPlaying, quietMs }: { hasTrack: boolean; isPlaying: boolean; quietMs: number }): "on" | "dim" | "idle" {
  if (!hasTrack) return quietMs >= NO_SONG_AFTER ? "idle" : "on";
  if (isPlaying || quietMs < DIM_AFTER) return "on";
  return quietMs < IDLE_AFTER ? "dim" : "idle";
}

/** How often things move, so nothing burns into the screen. */
export const DRIFT_EVERY = 90_000;
/** The furthest from the middle, in percent of the screen. The margin around everything is wider than this. */
export const DRIFT_MAX = 1.6;

export function driftAt(step: number): { x: number; y: number } {
  return { x: DRIFT_MAX * Math.sin(step * 0.7), y: DRIFT_MAX * Math.cos(step * 0.43) };
}

/** Where the clock goes, from 0 to 1 across the free room. These steps spread evenly and don't repeat. */
export function clockSpot(step: number): { x: number; y: number } {
  return { x: (step * 0.6180339887) % 1, y: (step * 0.7548776662) % 1 };
}

export type TvKey = "left" | "right" | "up" | "down" | "ok" | "back" | "play" | "next" | "previous";

const KEYS: Record<string, TvKey> = {
  ArrowLeft: "left",
  ArrowRight: "right",
  ArrowUp: "up",
  ArrowDown: "down",
  Enter: "ok",
  Escape: "back",
  Backspace: "back",
  GoBack: "back",
  BrowserBack: "back",
  XF86Back: "back",
  " ": "play",
  MediaPlayPause: "play",
  MediaPlay: "play",
  MediaPause: "play",
  MediaTrackNext: "next",
  MediaTrackPrevious: "previous",
};
/** Some TVs only send a number: Back on LG and Samsung, then their play, pause and skip buttons. */
const KEY_CODES: Record<number, TvKey> = { 461: "back", 10009: "back", 415: "play", 19: "play", 10252: "play", 417: "next", 412: "previous" };

export const tvKey = (e: Pick<KeyboardEvent, "key" | "keyCode">): TvKey | null => KEYS[e.key] ?? KEY_CODES[e.keyCode] ?? null;

/** Splits a row of buttons that didn't fit next to each other into the lines people see. */
export function inLines<T>(row: T[], topOf: (item: T) => number): T[][] {
  const lines: T[][] = [];
  let last: number | null = null;
  for (const item of row) {
    const top = topOf(item);
    if (last === null || Math.abs(top - last) > 4) lines.push([]);
    lines[lines.length - 1].push(item);
    last = top;
  }
  return lines;
}

/** Where an arrow key goes in rows of buttons. Rows can have different lengths, so it keeps to about the same side. */
export function moveInRows(rows: number[], { row, col }: { row: number; col: number }, key: TvKey): { row: number; col: number } {
  if (key === "left") return { row, col: Math.max(0, col - 1) };
  if (key === "right") return { row, col: Math.min(rows[row] - 1, col + 1) };
  const next = key === "up" ? row - 1 : key === "down" ? row + 1 : row;
  if (next === row || next < 0 || next >= rows.length) return { row, col };
  const side = rows[row] > 1 ? col / (rows[row] - 1) : 0;
  return { row: next, col: Math.round(side * (rows[next] - 1)) };
}

/** The names of the app's own files in its page, which change with each version. */
export const appFiles = (html: string): string => [...html.matchAll(/\/assets\/index-[\w-]+\.js/g)].map((m) => m[0]).sort().join();
