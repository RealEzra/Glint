import type { Moment } from "@/lib/foryou/moments";
import { fitText } from "@/lib/lyrics/lyricCard";
import { makeGrain, shorten, soften, VIDEO } from "@/lib/lyrics/lyricVideo";

/** Favorite moments as one upright video with sound. */

/** More don't get enough time each. */
export const MOST_IN_VIDEO = 8;
/** What apps let people post, and what fits in memory. */
const LONGEST_MS = 45_000;
/** Each one fades in and out for this long. */
export const FADE_MS = 450;
export const BARS = 56;

export interface VideoPart {
  /** When it begins in the video. */
  atMs: number;
  /** From where in the song. */
  startMs: number;
  lengthMs: number;
}

/** Gives each moment its full length when they all fit. Otherwise the long ones are cut first. */
export function planMoments(moments: readonly Pick<Moment, "startMs" | "lengthMs">[]): { lengthMs: number; parts: VideoPart[] } {
  const chosen = moments.slice(0, MOST_IN_VIDEO);
  let room = LONGEST_MS;
  let waiting = chosen.length;
  let most = Infinity;
  for (const length of chosen.map((m) => m.lengthMs).sort((a, b) => a - b)) {
    if (length * waiting > room) {
      most = Math.floor(room / waiting);
      break;
    }
    room -= length;
    waiting--;
  }
  let atMs = 0;
  const parts = chosen.map(({ startMs, lengthMs }) => {
    const part = { atMs, startMs, lengthMs: Math.min(lengthMs, most) };
    atMs += part.lengthMs;
    return part;
  });
  return { lengthMs: atMs, parts };
}

/** Which moment is on, and how visible it is from 0 to 1. The very first picture is whole, since apps show that one. */
export function partAt(parts: readonly VideoPart[], atMs: number): { index: number; intoMs: number; alpha: number } {
  let index = 0;
  while (index + 1 < parts.length && parts[index + 1].atMs <= atMs) index++;
  const part = parts[index];
  const intoMs = Math.max(0, Math.min(part.lengthMs, atMs - part.atMs));
  const comes = index === 0 ? 1 : intoMs / FADE_MS;
  const goes = index === parts.length - 1 ? 1 : (part.lengthMs - intoMs) / FADE_MS;
  return { index, intoMs, alpha: Math.max(0, Math.min(1, comes, goes)) };
}

/** Copies a part of a song into the video's sound, with a fade on both sides so nothing clicks. */
export function addSound(into: readonly Float32Array[], song: readonly Float32Array[], part: VideoPart, rate: number): void {
  const from = Math.round((part.startMs / 1000) * rate);
  const to = Math.round((part.atMs / 1000) * rate);
  const length = Math.round((part.lengthMs / 1000) * rate);
  const fade = Math.max(1, Math.min(length / 2, (FADE_MS / 1000) * rate));
  into.forEach((side, i) => {
    // Songs in mono are heard on both sides
    const source = song[i] ?? song[0];
    const end = Math.min(length, source.length - from, side.length - to);
    for (let n = 0; n < end; n++) side[to + n] = source[from + n] * Math.min(1, n / fade, (length - n) / fade);
  });
}

/** How loud each piece of a moment is, from 0 to 1 and compared with its loudest. */
export function soundBars(song: readonly Float32Array[], part: VideoPart, rate: number, count = BARS): number[] {
  const [side] = song;
  const from = (part.startMs / 1000) * rate;
  const step = ((part.lengthMs / 1000) * rate) / count;
  const loud = Array.from({ length: count }, (_, bar) => {
    let power = 0;
    let seen = 0;
    const end = Math.min(side.length, from + (bar + 1) * step);
    for (let n = Math.round(from + bar * step); n < end; n += 8) {
      power += side[n] ** 2;
      seen++;
    }
    return seen > 0 ? Math.sqrt(power / seen) : 0;
  });
  const most = Math.max(...loud);
  return loud.map((v) => (most > 0 ? v / most : 0));
}

export interface MomentPicture {
  title: string;
  artist: string;
  note: string;
  cover: CanvasImageSource | null;
  /** From `soundBars`. Null before the sound is read, as in the preview. */
  bars: number[] | null;
}

const { width: W, height: H } = VIDEO;
const LEFT = 100;
const COVER = W - LEFT * 2;
const TOP = 300;
const WAVE = { y: 1640, height: 130 };
const font = (weight: number, size: number) => `${weight} ${size}px system-ui, sans-serif`;
/** What's seen while the sound isn't read. It only has to look like music. */
const SPARE_BARS = Array.from({ length: BARS }, (_, i) => 0.35 + 0.3 * Math.abs(Math.sin(i * 0.9)) + 0.3 * Math.abs(Math.sin(i * 0.37)));

/** Gets everything ready that stays the same, and returns what draws the video at a moment. */
export function makeMomentsPainter(ctx: CanvasRenderingContext2D, parts: readonly VideoPart[], pictures: readonly MomentPicture[]): (atMs: number) => void {
  const grain = ctx.createPattern(makeGrain(), "repeat");
  const scenes = pictures.map((picture) => {
    ctx.font = font(700, 64);
    const title = shorten(ctx, picture.title, COVER);
    ctx.font = font(500, 42);
    const artist = shorten(ctx, picture.artist, COVER);
    const measure = (text: string, size: number) => ((ctx.font = font(500, size)), ctx.measureText(text).width);
    const note = picture.note ? fitText([`“${picture.note}”`], measure, { top: 1430, bottom: 1560, width: COVER, largest: 42, smallest: 24, balanced: true }) : null;
    return { ...picture, title, artist, note, soft: picture.cover && soften(picture.cover), bars: picture.bars ?? SPARE_BARS };
  });

  return (atMs) => {
    const { index, intoMs, alpha } = partAt(parts, atMs);
    const scene = scenes[index];
    const done = intoMs / parts[index].lengthMs;
    ctx.globalAlpha = 1;
    ctx.fillStyle = "#0c0a10";
    ctx.fillRect(0, 0, W, H);

    ctx.globalAlpha = alpha;
    if (scene.soft) {
      const zoom = 1 + done * 0.06;
      ctx.imageSmoothingQuality = "high";
      ctx.drawImage(scene.soft, W / 2 - W * 0.95 * zoom, H / 2 - H * 0.55 * zoom, W * 1.9 * zoom, H * 1.1 * zoom);
    } else {
      const back = ctx.createLinearGradient(0, 0, W, H);
      back.addColorStop(0, "#5b2a6e");
      back.addColorStop(1, "#1b1033");
      ctx.fillStyle = back;
      ctx.fillRect(0, 0, W, H);
    }
    // White text has to be readable on any cover
    const shade = ctx.createLinearGradient(0, 0, 0, H);
    shade.addColorStop(0, "rgb(0 0 0 / 0.3)");
    shade.addColorStop(0.55, "rgb(0 0 0 / 0.38)");
    shade.addColorStop(1, "rgb(0 0 0 / 0.68)");
    ctx.fillStyle = shade;
    ctx.fillRect(0, 0, W, H);

    // The cover beats a little with the music
    const loud = scene.bars[Math.min(BARS - 1, Math.floor(done * BARS))];
    const size = COVER * (0.975 + 0.025 * loud);
    const x = (W - size) / 2;
    const y = TOP + (COVER - size) / 2;
    ctx.save();
    ctx.beginPath();
    ctx.roundRect(x, y, size, size, 48);
    ctx.clip();
    if (scene.cover) ctx.drawImage(scene.cover, x, y, size, size);
    else {
      ctx.fillStyle = "rgb(255 255 255 / 0.12)";
      ctx.fillRect(x, y, size, size);
      ctx.fillStyle = "rgb(255 255 255 / 0.6)";
      ctx.font = font(600, 300);
      ctx.textAlign = "center";
      ctx.fillText("♪", W / 2, y + size / 2 + 105);
    }
    ctx.restore();

    ctx.fillStyle = "#ffffff";
    ctx.font = font(700, 64);
    ctx.fillText(scene.title, LEFT, TOP + COVER + 104);
    ctx.fillStyle = "rgb(255 255 255 / 0.8)";
    ctx.font = font(500, 42);
    ctx.fillText(scene.artist, LEFT, TOP + COVER + 166);
    if (scene.note) {
      ctx.fillStyle = "rgb(255 255 255 / 0.92)";
      ctx.font = font(500, scene.note.size);
      for (const row of scene.note.rows) ctx.fillText(row.text, LEFT, row.y);
    }
    const step = COVER / BARS;
    scene.bars.forEach((bar, i) => {
      const height = Math.max(8, bar * WAVE.height);
      ctx.fillStyle = i / BARS <= done ? "#ffffff" : "rgb(255 255 255 / 0.32)";
      ctx.beginPath();
      ctx.roundRect(LEFT + i * step, WAVE.y - height / 2, step * 0.55, height, step * 0.27);
      ctx.fill();
    });

    // One strip for each moment, as in stories
    ctx.globalAlpha = 1;
    const gap = 12;
    const strip = (COVER - gap * (parts.length - 1)) / parts.length;
    if (parts.length > 1) parts.forEach((_, i) => {
      ctx.fillStyle = "rgb(255 255 255 / 0.3)";
      ctx.beginPath();
      ctx.roundRect(LEFT + i * (strip + gap), 190, strip, 8, 4);
      ctx.fill();
      const full = i < index ? 1 : i === index ? done : 0;
      if (full <= 0) return;
      ctx.fillStyle = "#ffffff";
      ctx.beginPath();
      ctx.roundRect(LEFT + i * (strip + gap), 190, Math.max(8, strip * full), 8, 4);
      ctx.fill();
    });
    ctx.fillStyle = "rgb(255 255 255 / 0.6)";
    ctx.font = font(600, 32);
    ctx.fillText("Glint", LEFT, 1800);
    if (grain) {
      ctx.fillStyle = grain;
      ctx.fillRect(0, 0, W, H);
    }
  };
}
