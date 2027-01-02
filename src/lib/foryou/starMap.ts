import { type DjSong, keyClash } from "@/lib/foryou/smartDj";

/** A song as a star: slow to fast from left to right, and calm to lively from bottom to top. */
export interface Star {
  song: DjSong;
  /** Both from 0 to 1. `y` goes up with the energy. */
  x: number;
  y: number;
}

export interface Point {
  x: number;
  y: number;
}

/** A line across the whole map has about this many songs. */
const SONGS_ACROSS = 18;
const FEWEST = 3;
export const MOST_ON_LINE = 30;
/** Songs further from the line than this weren't meant. */
const REACH = 0.2;
/** Songs with the same tempo would lie on top of each other. */
const SPREAD = 0.018;
/** Songs near a point are often about equally far away, and then the one whose key fits is better. */
const KEY_WEIGHT = 0.035;

/** Between -1 and 1, and always the same for the same text. */
function scatter(text: string, salt: number): number {
  let h = salt;
  for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 16777619);
  return (((h ^ (h >>> 15)) >>> 0) % 2001) / 1000 - 1;
}

/** Places every song with a known tempo. The slowest and fastest few don't squeeze the others together. */
export function starMap(songs: readonly DjSong[]): Star[] {
  const known = songs.filter((s) => s.bpm !== null && !s.track.missing);
  if (known.length === 0) return [];
  const tempos = known.map((s) => Math.log2(s.bpm!)).sort((a, b) => a - b);
  const at = (part: number) => tempos[Math.round(part * (tempos.length - 1))];
  const [slow, fast] = [at(0.02), at(0.98)];
  const width = Math.max(0.2, fast - slow);
  const inside = (v: number) => Math.max(0.03, Math.min(0.97, v));
  return known.map((song) => ({
    song,
    x: inside(0.05 + 0.9 * ((Math.log2(song.bpm!) - slow) / width) + scatter(song.track.path, 7) * SPREAD),
    y: inside(0.05 + 0.9 * song.energy + scatter(song.track.path, 99) * SPREAD),
  }));
}

/** `aspect` is how much wider than tall the map is drawn, so distances are what they look like. */
const apart = (a: Point, b: Point, aspect: number) => Math.hypot((a.x - b.x) * aspect, a.y - b.y);

export const lineLength = (line: readonly Point[], aspect: number) =>
  line.reduce((sum, p, i) => (i === 0 ? 0 : sum + apart(line[i - 1], p, aspect)), 0);

/** Points along a line, all equally far from each other. */
export function evenly(line: readonly Point[], count: number, aspect: number): Point[] {
  const total = lineLength(line, aspect);
  if (line.length < 2 || total === 0 || count < 2) return line.slice(0, 1);
  const points: Point[] = [];
  let walked = 0;
  let i = 1;
  for (let n = 0; n < count; n++) {
    const wanted = (total * n) / (count - 1);
    while (i < line.length - 1 && walked + apart(line[i - 1], line[i], aspect) < wanted) walked += apart(line[i - 1], line[i++], aspect);
    const step = apart(line[i - 1], line[i], aspect) || 1;
    const part = Math.max(0, Math.min(1, (wanted - walked) / step));
    points.push({ x: line[i - 1].x + (line[i].x - line[i - 1].x) * part, y: line[i - 1].y + (line[i].y - line[i - 1].y) * part });
  }
  return points;
}

/** The songs along a line, in its direction. Each song plays once, and an artist doesn't follow themselves if it can be helped. */
export function songsAlong(stars: readonly Star[], line: readonly Point[], aspect: number): Star[] {
  const count = Math.max(FEWEST, Math.min(MOST_ON_LINE, Math.round((lineLength(line, aspect) / aspect) * SONGS_ACROSS)));
  const used = new Set<string>();
  const picked: Star[] = [];
  for (const point of evenly(line, count, aspect)) {
    const last = picked[picked.length - 1]?.song;
    let best: Star | null = null;
    let bestScore = Infinity;
    for (const star of stars) {
      const distance = apart(star, point, aspect);
      if (distance > REACH || used.has(star.song.name)) continue;
      const score = distance + (last ? (star.song.artist === last.artist ? 0.08 : 0) + KEY_WEIGHT * keyClash(last.key, star.song.key) : 0);
      if (score < bestScore) [best, bestScore] = [star, score];
    }
    if (!best) continue;
    used.add(best.song.name);
    picked.push(best);
  }
  return picked;
}

/** The star under the pointer, or null. */
export function starAt(stars: readonly Star[], point: Point, aspect: number, reach = 0.03): Star | null {
  let best: Star | null = null;
  let nearest = reach;
  for (const star of stars) {
    const distance = apart(star, point, aspect);
    if (distance < nearest) [best, nearest] = [star, distance];
  }
  return best;
}

/** Lines for people who'd rather not draw one. */
export const ROUTES: { id: string; label: string; line: Point[] }[] = [
  { id: "up", label: "Calm to lively", line: [{ x: 0.2, y: 0.08 }, { x: 0.45, y: 0.4 }, { x: 0.8, y: 0.92 }] },
  { id: "down", label: "Lively to calm", line: [{ x: 0.8, y: 0.92 }, { x: 0.5, y: 0.5 }, { x: 0.2, y: 0.08 }] },
  { id: "hill", label: "Up and down again", line: [{ x: 0.15, y: 0.15 }, { x: 0.35, y: 0.6 }, { x: 0.5, y: 0.88 }, { x: 0.68, y: 0.6 }, { x: 0.85, y: 0.2 }] },
];
