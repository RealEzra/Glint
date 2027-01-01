import { fitText, type TextBox } from "@/lib/lyrics/lyricCard";
import type { TimelineItem } from "@/lib/lyrics/timeline";
import { sungWords } from "@/lib/lyrics/words";
import type { VideoSize } from "@/lib/video/encode";

/** Upright, for phones. */
export const VIDEO: VideoSize = { width: 1080, height: 1920, fps: 30 };

const INTRO_MS = 1100;
/** All of the lyrics stay lit for a moment at the end. */
const OUTRO_MS = 2000;
const SHORTEST_MS = 10_000;
const LONGEST_MS = 15_000;
/** Lines may be sung this much slower to fill the shortest video. The rest of the time they stay on screen. */
const SLOWEST = 1.4;

/** One character and when it's sung, in the video. */
interface SungLetter {
  char: string;
  startMs: number;
  endMs: number;
}

export interface VideoPlan {
  lengthMs: number;
  /** The characters of each line that aren't spaces. */
  lines: { text: string; letters: SungLetter[] }[];
}

/** Puts the chosen lines after each other, at their own pace as far as 10 to 15 seconds allow. */
export function planVideo(items: readonly TimelineItem[]): VideoPlan {
  const sung = items.reduce((sum, item) => sum + (item.endMs - item.timeMs), 0) || 1;
  const room = (total: number) => (total - INTRO_MS - OUTRO_MS) / sung;
  const pace = Math.min(room(LONGEST_MS), Math.max(1, Math.min(SLOWEST, room(SHORTEST_MS))));
  let at = INTRO_MS;
  const lines = items.map((item) => {
    const inVideo = (ms: number) => at + (ms - item.timeMs) * pace;
    const letters = sungWords(item).flatMap(({ text, startMs, endMs }) => {
      const chars = Array.from(text.replace(/\s+/g, ""));
      const step = (endMs - startMs) / chars.length;
      return chars.map((char, i) => ({ char, startMs: inVideo(startMs + i * step), endMs: inVideo(startMs + (i + 1) * step) }));
    });
    at += (item.endMs - item.timeMs) * pace;
    return { text: item.text, letters };
  });
  return { lengthMs: Math.min(LONGEST_MS, Math.max(SHORTEST_MS, at + OUTRO_MS)), lines };
}

export interface VideoLook {
  bg: [string, string];
  /** The light that moves behind the card. */
  glow: string;
}

export interface VideoSong {
  title: string;
  artist: string;
  cover: CanvasImageSource | null;
}

const CARD = { x: 72, y: 330, width: 936, height: 1230, radius: 56 };
const LEFT = 136;
const COVER = 176;
const LYRICS: TextBox = { top: 700, bottom: 1410, width: 1080 - LEFT * 2, largest: 76, smallest: 26, balanced: true };
const RIGHT_TO_LEFT = /[\u0590-\u08ff\ufb1d-\ufdff\ufe70-\ufefc]/;
const DIM = 0.3;

const font = (weight: number, size: number) => `${weight} ${size}px system-ui, sans-serif`;
const ease = (x: number) => 1 - (1 - Math.max(0, Math.min(1, x))) ** 3;

interface Row {
  text: string;
  y: number;
  width: number;
  toLeft: boolean;
  /** Where the light is when a character is sung, from the start of the row. */
  edges: { startMs: number; endMs: number; from: number; to: number }[];
}

function edgeAt(row: Row, atMs: number): number {
  let x = 0;
  for (const { startMs, endMs, from, to } of row.edges) {
    if (atMs < startMs) break;
    x = from + (to - from) * Math.min(1, (atMs - startMs) / Math.max(1, endMs - startMs));
  }
  return x;
}

/** Cuts a text that's too wide, with the font that's set. */
export function shorten(ctx: CanvasRenderingContext2D, text: string, width: number): string {
  if (ctx.measureText(text).width <= width) return text;
  const chars = Array.from(text);
  while (chars.length > 1 && ctx.measureText(`${chars.join("").trimEnd()}…`).width > width) chars.pop();
  return `${chars.join("").trimEnd()}…`;
}

/** Fine grain, which keeps dark gradients from turning into stripes when they're compressed. */
export function makeGrain(): HTMLCanvasElement {
  const tile = document.createElement("canvas");
  tile.width = tile.height = 256;
  const ctx = tile.getContext("2d")!;
  const pixels = ctx.createImageData(256, 256);
  for (let i = 0; i < pixels.data.length; i += 4) {
    pixels.data.fill(Math.random() * 255, i, i + 3);
    pixels.data[i + 3] = 9;
  }
  ctx.putImageData(pixels, 0, 0);
  return tile;
}

/** A tiny picture drawn larger step by step is a soft one, also where canvases can't blur. */
export function soften(cover: CanvasImageSource): HTMLCanvasElement {
  let from = cover;
  let last!: HTMLCanvasElement;
  for (const size of [64, 16, 6, 12, 24, 48, 96, 192]) {
    last = document.createElement("canvas");
    last.width = last.height = size;
    const ctx = last.getContext("2d")!;
    ctx.imageSmoothingQuality = "high";
    ctx.drawImage(from, 0, 0, size, size);
    from = last;
  }
  return last;
}

/** Gets everything ready that stays the same, and returns what draws the video at a moment. */
export function makePainter(ctx: CanvasRenderingContext2D, plan: VideoPlan, song: VideoSong, look: VideoLook): (atMs: number) => void {
  const { width: W, height: H } = VIDEO;
  const sized = (size: number) => (ctx.font = font(700, size));
  const { size, rows: fitted } = fitText(plan.lines.map((l) => l.text), (text, px) => (sized(px), ctx.measureText(text).width), LYRICS);

  sized(size);
  const taken = plan.lines.map(() => 0);
  const rows: Row[] = fitted.map(({ text, y, line }) => {
    const { letters } = plan.lines[line];
    const edges: Row["edges"] = [];
    let before = "";
    for (const char of Array.from(text)) {
      const from = ctx.measureText(before).width;
      before += char;
      const letter = char.trim() ? letters[taken[line]++] : undefined;
      if (letter) edges.push({ startMs: letter.startMs, endMs: letter.endMs, from, to: ctx.measureText(before).width });
    }
    return { text, y, width: ctx.measureText(text).width, toLeft: RIGHT_TO_LEFT.test(text), edges };
  });
  // Few lines go in the middle, so the card doesn't look empty
  const last = rows[rows.length - 1]?.y ?? LYRICS.top;
  const down = Math.max(0, (LYRICS.bottom - last) / 2 - size * 0.2);

  const grain = ctx.createPattern(makeGrain(), "repeat");
  const soft = song.cover && soften(song.cover);
  const textLeft = LEFT + (song.cover ? COVER + 36 : 0);
  ctx.font = font(700, 46);
  const title = shorten(ctx, song.title, W - LEFT - textLeft);
  ctx.font = font(500, 34);
  const artist = shorten(ctx, song.artist, W - LEFT - textLeft);

  const glow = (x: number, y: number, radius: number, alpha: number) => {
    const light = ctx.createRadialGradient(x, y, 0, x, y, radius);
    const part = (a: number) => look.glow + Math.round(a * 255).toString(16).padStart(2, "0");
    light.addColorStop(0, part(alpha));
    light.addColorStop(0.5, part(alpha * 0.4));
    light.addColorStop(1, part(0));
    ctx.fillStyle = light;
    ctx.fillRect(0, 0, W, H);
  };

  const paintRow = (row: Row, atMs: number, x: number, y: number) => {
    const edge = edgeAt(row, atMs);
    const feather = size * 0.7;
    // The light begins outside, so nothing is lit before its time, and ends outside, so everything is lit at the end
    const at = (edge / Math.max(1, row.width)) * (row.width + feather);
    const light = row.toLeft ? ctx.createLinearGradient(x + row.width - at + feather, 0, x + row.width - at, 0) : ctx.createLinearGradient(x + at - feather, 0, x + at, 0);
    light.addColorStop(0, "rgb(255 255 255)");
    light.addColorStop(1, `rgb(255 255 255 / ${DIM})`);
    ctx.fillStyle = light;
    ctx.fillText(row.text, x, y);
  };

  return (atMs) => {
    ctx.globalAlpha = 1;
    const back = ctx.createLinearGradient(0, 0, W, H);
    back.addColorStop(0, look.bg[0]);
    back.addColorStop(1, look.bg[1]);
    ctx.fillStyle = back;
    ctx.fillRect(0, 0, W, H);
    if (soft) {
      ctx.globalAlpha = 0.28;
      ctx.imageSmoothingQuality = "high";
      ctx.drawImage(soft, -W * 0.45, -H * 0.05, W * 1.9, H * 1.1);
      ctx.globalAlpha = 1;
    }
    const turn = (atMs / plan.lengthMs) * Math.PI * 2;
    glow(W * (0.2 + 0.16 * Math.sin(turn)), H * (0.2 + 0.05 * Math.cos(turn)), W * 1.05, 0.42);
    glow(W * (0.88 - 0.14 * Math.sin(turn + 1)), H * (0.84 - 0.06 * Math.cos(turn)), W * 0.95, 0.3);

    ctx.fillStyle = "rgb(255 255 255 / 0.08)";
    ctx.strokeStyle = "rgb(255 255 255 / 0.18)";
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.roundRect(CARD.x, CARD.y, CARD.width, CARD.height, CARD.radius);
    ctx.fill();
    ctx.stroke();

    const top = CARD.y + LEFT - CARD.x;
    if (song.cover) {
      ctx.save();
      ctx.beginPath();
      ctx.roundRect(LEFT, top, COVER, COVER, 30);
      ctx.clip();
      ctx.drawImage(song.cover, LEFT, top, COVER, COVER);
      ctx.restore();
    }
    ctx.fillStyle = "#ffffff";
    ctx.font = font(700, 46);
    ctx.fillText(title, textLeft, top + COVER / 2 - 8);
    ctx.fillStyle = "rgb(255 255 255 / 0.72)";
    ctx.font = font(500, 34);
    ctx.fillText(artist, textLeft, top + COVER / 2 + 44);

    sized(size);
    rows.forEach((row, i) => {
      // They come in one after another, before the first is sung. The first picture already has them, since apps show that one.
      const here = ease((atMs - i * 80) / 800);
      ctx.globalAlpha = 0.6 + here * 0.4;
      paintRow(row, atMs, LEFT, row.y + down + (1 - here) * 26);
    });
    ctx.globalAlpha = 1;

    ctx.fillStyle = "rgb(255 255 255 / 0.55)";
    ctx.font = font(600, 30);
    ctx.fillText("Glint", LEFT, CARD.y + CARD.height - 58);
    if (grain) {
      ctx.fillStyle = grain;
      ctx.fillRect(0, 0, W, H);
    }
  };
}
