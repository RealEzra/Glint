import { formatHour } from "@/lib/history/types";
import {
  type CardId, count, dayName, monthName, streakWords, timeWords, type TopSong, yearLabel, type YearReview,
} from "@/lib/history/yearReview";

export const CARD_WIDTH = 1080;
export const CARD_HEIGHT = 1350;

const EDGE = 88;
const INNER = CARD_WIDTH - EDGE * 2;
const SOFT = "rgba(255,255,255,0.82)";
const FAINT = "rgba(255,255,255,0.16)";
/** The star from Glint's logo, 120 wide around 0,0. */
const STAR = "M0 -60C3 -14 14 -3 60 0C14 3 3 14 0 60C-3 14 -14 3 -60 0C-14 -3 -3 -14 0 -60Z";

const LOOKS: Record<CardId, { title: string; from: string; to: string; accent: string }> = {
  overview: { title: "Your year in music", from: "#0d6040", to: "#06140f", accent: "#7df0b4" },
  artists: { title: "Your top artists", from: "#9c3420", to: "#1c0a0e", accent: "#ffbda6" },
  songs: { title: "Your top songs", from: "#20519f", to: "#090f21", accent: "#a9d0ff" },
  habits: { title: "When you listened", from: "#75560d", to: "#171005", accent: "#ffd971" },
};

export type Covers = ReadonlyMap<string, HTMLImageElement>;

/** Loads the covers a canvas may use. Ones that are missing or that a website keeps private are left out. */
export async function loadCovers(songs: ReadonlyArray<Pick<TopSong, "albumArt">>): Promise<Covers> {
  const covers = new Map<string, HTMLImageElement>();
  await Promise.all(
    songs.map(({ albumArt }) => albumArt && new Promise<void>((resolve) => {
      const img = new Image();
      // Without this, one cover from a website would stop the card from being saved
      img.crossOrigin = "anonymous";
      img.onload = () => {
        if (img.width > 0 && img.height > 0) covers.set(albumArt, img);
        resolve();
      };
      img.onerror = () => resolve();
      img.src = albumArt;
    }))
  );
  return covers;
}

type Ctx = CanvasRenderingContext2D;

interface TextStyle {
  size: number;
  /** Long text shrinks to this size before it's cut short. */
  minSize?: number;
  weight?: number;
  color?: string;
  align?: "left" | "right" | "center";
  width?: number;
}

/** Draws one line that never runs past its width. */
function text(ctx: Ctx, value: string, x: number, y: number, style: TextStyle) {
  const { size, minSize = size, weight = 600, color = "#fff", align = "left", width = INNER } = style;
  const setSize = (px: number) => (ctx.font = `${weight} ${px}px system-ui, "Segoe UI", Roboto, sans-serif`);
  // Isolated, so right-to-left names and their "…" keep their own order
  const isolate = (s: string) => `\u2068${s}\u2069`;
  const fits = (s: string) => ctx.measureText(isolate(s)).width <= width;

  // Whole characters, so an emoji isn't cut in half
  const chars = Array.from(value.replace(/\s+/g, " ").trim()).slice(0, 300);
  let line = chars.join("");
  setSize(size);
  if (!fits(line) && minSize < size) setSize(Math.max(minSize, Math.floor((size * width) / ctx.measureText(isolate(line)).width)));
  if (!fits(line)) {
    let low = 0;
    let high = chars.length - 1;
    const cut = (n: number) => `${chars.slice(0, n).join("").replace(/[\s\u200d]+$/, "")}…`;
    while (low < high) {
      const middle = Math.ceil((low + high) / 2);
      if (fits(cut(middle))) low = middle;
      else high = middle - 1;
    }
    line = cut(low);
  }
  ctx.fillStyle = color;
  ctx.textAlign = align;
  ctx.fillText(isolate(line), x, y);
}

function box(ctx: Ctx, x: number, y: number, w: number, h: number, radius: number, color: string) {
  ctx.fillStyle = color;
  ctx.beginPath();
  ctx.roundRect(x, y, w, h, radius);
  ctx.fill();
}

export function star(ctx: Ctx, x: number, y: number, size: number, color: string) {
  ctx.save();
  ctx.translate(x, y);
  ctx.scale(size / 120, size / 120);
  ctx.fillStyle = color;
  ctx.fill(new Path2D(STAR));
  ctx.restore();
}

export function drawCard(canvas: HTMLCanvasElement, card: CardId, review: YearReview, covers: Covers) {
  canvas.width = CARD_WIDTH;
  canvas.height = CARD_HEIGHT;
  const ctx = canvas.getContext("2d");
  if (!ctx) return;
  const { title, from, to, accent } = LOOKS[card];

  const fill = ctx.createLinearGradient(0, 0, CARD_WIDTH * 0.45, CARD_HEIGHT);
  fill.addColorStop(0, from);
  fill.addColorStop(1, to);
  ctx.fillStyle = fill;
  ctx.fillRect(0, 0, CARD_WIDTH, CARD_HEIGHT);
  star(ctx, 960, 130, 540, "rgba(255,255,255,0.06)");

  text(ctx, yearLabel(review), EDGE, 136, { size: 38, color: accent });
  text(ctx, title, EDGE, 212, { size: 66, weight: 700 });
  star(ctx, EDGE + 19, 1257, 46, accent);
  text(ctx, "Glint", EDGE + 54, 1269, { size: 36 });

  if (card === "overview") drawOverview(ctx, review, accent);
  else if (card === "artists") drawArtists(ctx, review, accent);
  else if (card === "songs") drawSongs(ctx, review, accent, covers);
  else drawHabits(ctx, review, accent);
}

function drawOverview(ctx: Ctx, r: YearReview, accent: string) {
  const time = timeWords(r.totalMs);
  text(ctx, time.big, EDGE - 10, 580, { size: 300, minSize: 160, weight: 800, color: accent });
  text(ctx, time.rest, EDGE, 660, { size: 48, minSize: 36 });

  const facts: [number, string][] = [
    [r.plays, r.plays === 1 ? "play" : "plays"],
    [r.songs, r.songs === 1 ? "song" : "songs"],
    [r.artists, r.artists === 1 ? "artist" : "artists"],
    [r.days, r.days === 1 ? "day with music" : "days with music"],
  ];
  const gap = 24;
  const w = (INNER - gap) / 2;
  facts.forEach(([n, label], i) => {
    const x = EDGE + (i % 2) * (w + gap);
    const y = 748 + Math.floor(i / 2) * (196 + gap);
    box(ctx, x, y, w, 196, 32, "rgba(255,255,255,0.09)");
    text(ctx, n.toLocaleString(), x + 36, y + 100, { size: 76, minSize: 48, weight: 700, width: w - 72 });
    text(ctx, label, x + 36, y + 154, { size: 36, weight: 500, color: SOFT, width: w - 72 });
  });
}

function drawArtists(ctx: Ctx, r: YearReview, accent: string) {
  const [first, ...others] = r.topArtists;
  // Short lists sit in the middle instead of leaving the bottom empty
  const top = (4 - others.length) * 68;
  text(ctx, first.name, EDGE, top + 452, { size: 128, minSize: 72, weight: 800, color: accent });
  text(ctx, `${count(first.plays, "play")} · ${shortTime(first.ms)}`, EDGE, top + 524, { size: 42, weight: 500, color: SOFT });

  others.forEach((artist, i) => {
    const y = top + 672 + i * 136;
    text(ctx, String(i + 2), EDGE, y, { size: 44, weight: 700, color: accent });
    text(ctx, artist.name, EDGE + 76, y, { size: 46, width: INNER - 76 - 230 });
    text(ctx, count(artist.plays, "play"), CARD_WIDTH - EDGE, y, { size: 36, weight: 500, color: SOFT, align: "right", width: 215 });
    const full = INNER - 76;
    box(ctx, EDGE + 76, y + 30, full, 12, 6, FAINT);
    box(ctx, EDGE + 76, y + 30, Math.max(12, (full * artist.plays) / first.plays), 12, 6, accent);
  });
}

function drawSongs(ctx: Ctx, r: YearReview, accent: string, covers: Covers) {
  const size = 136;
  const top = 294 + (5 - r.topSongs.length) * 90;
  r.topSongs.forEach((song, i) => {
    const y = top + i * 180;
    const x = EDGE + 76;
    text(ctx, String(i + 1), EDGE, y + 84, { size: 48, weight: 700, color: accent });

    const cover = song.albumArt ? covers.get(song.albumArt) : undefined;
    box(ctx, x, y, size, size, 24, FAINT);
    if (cover) {
      // The middle square, since some covers are wide
      const side = Math.min(cover.width, cover.height);
      ctx.save();
      ctx.beginPath();
      ctx.roundRect(x, y, size, size, 24);
      ctx.clip();
      ctx.drawImage(cover, (cover.width - side) / 2, (cover.height - side) / 2, side, side, x, y, size, size);
      ctx.restore();
    } else {
      star(ctx, x + size / 2, y + size / 2, 72, accent);
    }

    const left = x + size + 34;
    const width = CARD_WIDTH - EDGE - left - 170;
    text(ctx, song.name, left, y + (song.artist ? 62 : 84), { size: 46, minSize: 40, weight: 700, width });
    text(ctx, song.artist ?? "", left, y + 112, { size: 36, weight: 500, color: SOFT, width });
    text(ctx, song.plays.toLocaleString(), CARD_WIDTH - EDGE, y + 66, { size: 52, minSize: 36, weight: 700, align: "right", width: 150 });
    text(ctx, song.plays === 1 ? "play" : "plays", CARD_WIDTH - EDGE, y + 110, { size: 32, weight: 500, color: SOFT, align: "right", width: 150 });
  });
}

function drawHabits(ctx: Ctx, r: YearReview, accent: string) {
  text(ctx, monthName(r.busiestMonth), EDGE, 410, { size: 128, minSize: 72, weight: 800, color: accent });
  text(ctx, `Your busiest month, with ${count(r.byMonth[r.busiestMonth], "play")}`, EDGE, 490, { size: 42, minSize: 32, weight: 500, color: SOFT });

  const gap = 18;
  const w = (INNER - gap * 11) / 12;
  const bottom = 802;
  const most = Math.max(1, r.byMonth[r.busiestMonth]);
  r.byMonth.forEach((plays, month) => {
    const x = EDGE + month * (w + gap);
    const h = plays === 0 ? 8 : Math.max(16, (plays / most) * 250);
    const best = month === r.busiestMonth;
    box(ctx, x, bottom - h, w, h, Math.min(12, h / 2), best ? accent : plays === 0 ? FAINT : "rgba(255,255,255,0.4)");
    text(ctx, monthName(month, "narrow"), x + w / 2, bottom + 46, { size: 32, weight: best ? 700 : 500, color: best ? accent : SOFT, align: "center", width: w + gap });
  });

  const facts: [string, string][] = [
    ["Favorite time", `Around ${formatHour(r.busiestHour)}`],
    ["Longest streak", streakWords(r.streak)],
  ];
  if (r.busiestDay) facts.unshift(["Busiest day", `${dayName(r.busiestDay.date)} · ${count(r.busiestDay.plays, "play")}`]);
  facts.forEach(([label, value], i) => {
    const y = 954 + i * 96;
    if (i > 0) box(ctx, EDGE, y - 62, INNER, 2, 0, FAINT);
    text(ctx, label, EDGE, y, { size: 38, weight: 500, color: SOFT, width: 300 });
    text(ctx, value, CARD_WIDTH - EDGE, y, { size: 42, minSize: 32, weight: 700, align: "right", width: INNER - 320 });
  });
}

function shortTime(ms: number): string {
  const { big, rest } = timeWords(ms);
  return `${big} ${rest.split(" ")[0]}`;
}

export interface RangeCardData {
  rangeLabel: string;
  totalMs: number;
  totalPlays: number;
  uniqueArtists: number;
  activeDays: number;
  streak: number;
  discoveryRate: number | null;
  topArtist: { name: string; plays: number; ms: number } | null;
  topSongs: Array<{ name: string; artist: string; albumArt?: string; plays: number }>;
}

/** Draws a 1080×1350 shareable listening snapshot card for any selected stats range. */
export function drawRangeCard(canvas: HTMLCanvasElement, data: RangeCardData, covers: Covers) {
  canvas.width = CARD_WIDTH;
  canvas.height = CARD_HEIGHT;
  const ctx = canvas.getContext("2d");
  if (!ctx) return;

  const accent = "#7df0b4";
  const fill = ctx.createLinearGradient(0, 0, CARD_WIDTH * 0.45, CARD_HEIGHT);
  fill.addColorStop(0, "#104c54");
  fill.addColorStop(0.55, "#0a2233");
  fill.addColorStop(1, "#060d18");
  ctx.fillStyle = fill;
  ctx.fillRect(0, 0, CARD_WIDTH, CARD_HEIGHT);
  star(ctx, 960, 130, 540, "rgba(255,255,255,0.06)");

  text(ctx, data.rangeLabel, EDGE, 132, { size: 38, color: accent });
  text(ctx, "Listening snapshot", EDGE, 204, { size: 64, weight: 700 });

  // Hero listening time
  const time = timeWords(data.totalMs);
  text(ctx, time.big, EDGE - 8, 412, { size: 210, minSize: 120, weight: 800, color: accent });
  text(ctx, time.rest, EDGE, 474, { size: 42, minSize: 32, color: SOFT });

  // 4 compact stat tiles
  const fourthLabel = data.discoveryRate !== null ? "new tracks" : "day streak";
  const fourthValue = data.discoveryRate !== null ? `${Math.round(data.discoveryRate * 100)}%` : String(data.streak);
  const tiles: [string, string][] = [
    [data.totalPlays.toLocaleString(), data.totalPlays === 1 ? "play" : "plays"],
    [data.uniqueArtists.toLocaleString(), data.uniqueArtists === 1 ? "artist" : "artists"],
    [data.activeDays.toLocaleString(), data.activeDays === 1 ? "active day" : "active days"],
    [fourthValue, fourthLabel],
  ];
  const gap = 20;
  const tileW = (INNER - gap * 3) / 4;
  tiles.forEach(([val, label], i) => {
    const x = EDGE + i * (tileW + gap);
    const y = 520;
    box(ctx, x, y, tileW, 148, 24, "rgba(255,255,255,0.09)");
    text(ctx, val, x + 22, y + 76, { size: 50, minSize: 32, weight: 700, width: tileW - 44 });
    text(ctx, label, x + 22, y + 118, { size: 26, minSize: 22, weight: 500, color: SOFT, width: tileW - 44 });
  });

  // Top artist callout
  if (data.topArtist) {
    box(ctx, EDGE, 704, INNER, 126, 28, "rgba(255,255,255,0.07)");
    text(ctx, "TOP ARTIST", EDGE + 30, 744, { size: 22, weight: 700, color: accent, width: INNER - 60 });
    text(ctx, data.topArtist.name, EDGE + 30, 800, { size: 44, minSize: 30, weight: 700, width: INNER - 280 });
    text(ctx, `${count(data.topArtist.plays, "play")} · ${shortTime(data.topArtist.ms)}`, CARD_WIDTH - EDGE - 30, 796, {
      size: 30,
      minSize: 24,
      weight: 500,
      color: SOFT,
      align: "right",
      width: 240,
    });
  }

  // Top 3 songs
  const songs = data.topSongs.slice(0, 3);
  if (songs.length > 0) {
    const startY = data.topArtist ? 876 : 728;
    text(ctx, "TOP SONGS", EDGE, startY, { size: 24, weight: 700, color: accent });
    const coverSize = 86;
    songs.forEach((song, i) => {
      const y = startY + 26 + i * 106;
      const x = EDGE + 48;
      text(ctx, String(i + 1), EDGE, y + 56, { size: 36, weight: 700, color: accent, width: 40 });
      const cover = song.albumArt ? covers.get(song.albumArt) : undefined;
      box(ctx, x, y, coverSize, coverSize, 16, FAINT);
      if (cover) {
        const side = Math.min(cover.width, cover.height);
        ctx.save();
        ctx.beginPath();
        ctx.roundRect(x, y, coverSize, coverSize, 16);
        ctx.clip();
        ctx.drawImage(cover, (cover.width - side) / 2, (cover.height - side) / 2, side, side, x, y, coverSize, coverSize);
        ctx.restore();
      } else {
        star(ctx, x + coverSize / 2, y + coverSize / 2, 46, accent);
      }
      const left = x + coverSize + 24;
      const width = CARD_WIDTH - EDGE - left - 140;
      text(ctx, song.name, left, y + 40, { size: 34, minSize: 26, weight: 700, width });
      text(ctx, song.artist || "", left, y + 74, { size: 26, minSize: 22, weight: 500, color: SOFT, width });
      text(ctx, `${song.plays}×`, CARD_WIDTH - EDGE, y + 56, { size: 36, weight: 700, color: accent, align: "right", width: 120 });
    });
  }

  // Footer branding
  star(ctx, EDGE + 19, 1257, 46, accent);
  text(ctx, "Glint", EDGE + 54, 1269, { size: 36 });
}
