import { compareWeeks, shortLength, type WeekRecap, weekdayName, weekLabel } from "@/lib/foryou/weekRecap";
import type { Covers } from "@/lib/history/yearCards";
import { count } from "@/lib/history/yearReview";

export const WEEK_CARD_WIDTH = 1080;
export const WEEK_CARD_HEIGHT = 1350;

const EDGE = 88;
const INNER = WEEK_CARD_WIDTH - EDGE * 2;
const ACCENT = "#b9c8ff";
const SOFT = "rgba(255,255,255,0.82)";
/** The star from Glint's logo, 120 wide around 0,0. */
const STAR = "M0 -60C3 -14 14 -3 60 0C14 3 3 14 0 60C-3 14 -14 3 -60 0C-14 -3 -3 -14 0 -60Z";

type Ctx = CanvasRenderingContext2D;

/** Draws one line that shrinks a little, and is cut short when it still doesn't fit. */
function write(ctx: Ctx, value: string, x: number, y: number, size: number, options: { weight?: number; color?: string; width?: number; align?: CanvasTextAlign } = {}) {
  const { weight = 600, color = "#fff", width = INNER, align = "left" } = options;
  const setSize = (px: number) => (ctx.font = `${weight} ${px}px system-ui, "Segoe UI", Roboto, sans-serif`);
  // Isolated, so right-to-left names keep their own order
  const isolate = (s: string) => `\u2068${s}\u2069`;
  const wide = (s: string) => ctx.measureText(isolate(s)).width;
  let chars = Array.from(value.replace(/\s+/g, " ").trim()).slice(0, 120);
  let line = chars.join("");
  setSize(size);
  if (wide(line) > width) setSize(Math.max(size * 0.75, (size * width) / wide(line)));
  while (wide(line) > width && chars.length > 1) {
    chars = chars.slice(0, -1);
    line = `${chars.join("").trimEnd()}…`;
  }
  ctx.fillStyle = color;
  ctx.textAlign = align;
  ctx.fillText(isolate(line), x, y);
}

function star(ctx: Ctx, x: number, y: number, size: number, color: string) {
  ctx.save();
  ctx.translate(x, y);
  ctx.scale(size / 120, size / 120);
  ctx.fillStyle = color;
  ctx.fill(new Path2D(STAR));
  ctx.restore();
}

function cover(ctx: Ctx, image: HTMLImageElement | undefined, x: number, y: number, size: number) {
  ctx.save();
  ctx.beginPath();
  ctx.roundRect(x, y, size, size, 22);
  ctx.fillStyle = "rgba(255,255,255,0.14)";
  ctx.fill();
  ctx.clip();
  if (image) {
    // The middle square, since some covers are wide
    const side = Math.min(image.width, image.height);
    ctx.drawImage(image, (image.width - side) / 2, (image.height - side) / 2, side, side, x, y, size, size);
  }
  ctx.restore();
  if (!image) star(ctx, x + size / 2, y + size / 2, size / 2, ACCENT);
}

/** Draws the week as a picture, in the size of the year in review. */
export function drawWeekCard(canvas: HTMLCanvasElement, recap: WeekRecap, covers: Covers) {
  canvas.width = WEEK_CARD_WIDTH;
  canvas.height = WEEK_CARD_HEIGHT;
  const ctx = canvas.getContext("2d");
  if (!ctx) return;
  const fill = ctx.createLinearGradient(0, 0, WEEK_CARD_WIDTH * 0.5, WEEK_CARD_HEIGHT);
  fill.addColorStop(0, "#3a3fa8");
  fill.addColorStop(0.6, "#25195c");
  fill.addColorStop(1, "#110b2b");
  ctx.fillStyle = fill;
  ctx.fillRect(0, 0, WEEK_CARD_WIDTH, WEEK_CARD_HEIGHT);
  star(ctx, 960, 130, 540, "rgba(255,255,255,0.06)");

  write(ctx, weekLabel(recap.monday), EDGE, 136, 38, { color: ACCENT });
  write(ctx, "Your week in music", EDGE, 212, 66, { weight: 700 });
  write(ctx, shortLength(recap.totalMs), EDGE - 5, 412, 150, { weight: 800, color: ACCENT });
  write(ctx, [count(recap.plays, "play"), compareWeeks(recap)?.replace(/^./, (c) => c.toLowerCase())].filter(Boolean).join(", "), EDGE, 474, 36, { weight: 500, color: SOFT });

  const gap = 20;
  const width = (INNER - gap * 6) / 7;
  const bottom = 700;
  const most = Math.max(1, ...recap.byDay);
  recap.byDay.forEach((ms, i) => {
    const height = Math.max(10, (ms / most) * 170);
    ctx.fillStyle = ms === most ? ACCENT : "rgba(255,255,255,0.32)";
    ctx.beginPath();
    ctx.roundRect(EDGE + i * (width + gap), bottom - height, width, height, Math.min(14, height / 2));
    ctx.fill();
    write(ctx, weekdayName(i, "narrow"), EDGE + i * (width + gap) + width / 2, bottom + 44, 30, { weight: 500, color: SOFT, align: "center" });
  });

  const [song, second] = recap.topSongs;
  const { topArtist, newFind } = recap;
  const artOf = (art?: string) => (art ? covers.get(art) : undefined);
  const rows = [
    song && { label: "Top song", name: song.name, detail: [song.artist, count(song.plays, "play")].filter(Boolean).join(" · "), art: song.albumArt },
    topArtist && { label: "Top artist", name: topArtist.name, detail: count(topArtist.plays, "play"), art: recap.topSongs.find((s) => s.artist.toLowerCase().startsWith(topArtist.name.toLowerCase()))?.albumArt },
    newFind && { label: "New find", name: newFind.name, detail: newFind.artist, art: newFind.albumArt },
    !newFind && second && { label: "Second song", name: second.name, detail: [second.artist, count(second.plays, "play")].filter(Boolean).join(" · "), art: second.albumArt },
  ].filter((row) => !!row);
  rows.forEach((row, i) => {
    const y = 806 + i * 140 + (3 - rows.length) * 50;
    cover(ctx, artOf(row.art), EDGE, y, 116);
    const left = EDGE + 146;
    write(ctx, row.label, left, y + 28, 26, { color: ACCENT });
    write(ctx, row.name, left, y + 70, 42, { weight: 700, width: INNER - 146 });
    write(ctx, row.detail, left, y + 106, 28, { weight: 500, color: SOFT, width: INNER - 146 });
  });

  star(ctx, EDGE + 19, 1277, 46, ACCENT);
  write(ctx, "Glint", EDGE + 54, 1289, 36);
}
