import { lineLength, type Point, type Star } from "@/lib/foryou/starMap";

/** Songs that someone drew a closed loop around on the Music map. They stay joined. */
export interface Constellation {
  name: string;
  /** In the order they are joined. */
  paths: string[];
  /** For one with the most played song inside. */
  has: "ears" | "tail" | null;
}

const KEY = "glint_constellations_v1";
const FEWEST = 4;
/** With more stars it's only a ring. */
const MOST = 10;
/** Older ones fade from the sky. */
const KEPT = 12;
/** Shorter than this is a dot, and the ends of a loop are no further apart than this part of it. */
const SHORTEST = 0.35;
const GAP = 0.16;
/** A line there and back again ends where it began too, but has nothing inside. A circle has 0.08. */
const ROUND = 0.02;

const area = (loop: readonly Point[], aspect: number) =>
  Math.abs(loop.reduce((sum, p, i) => { const q = loop[(i + 1) % loop.length]; return sum + (p.x * q.y - q.x * p.y) * aspect; }, 0)) / 2;

/** Whether a line ends where it began, with some sky inside. */
export function isLoop(line: readonly Point[], aspect: number): boolean {
  if (line.length < 8) return false;
  const length = lineLength(line, aspect);
  const gap = lineLength([line[line.length - 1], line[0]], aspect);
  return length >= SHORTEST && gap <= length * GAP && area(line, aspect) >= length * length * ROUND;
}

/** Whether a point is inside a loop. */
export function isInside({ x, y }: Point, loop: readonly Point[]): boolean {
  let inside = false;
  loop.forEach((a, i) => {
    const b = loop[(i + 1) % loop.length];
    if (a.y > y !== b.y > y && x < ((b.x - a.x) * (y - a.y)) / (b.y - a.y) + a.x) inside = !inside;
  });
  return inside;
}

const SMALL_WORDS = new Set("a an the and or of in on at to for from with by is it i i'm im my me you your we our be as but not no so this that what when where who feat ft remix version live remaster remastered edit mix".split(" "));

/** The words of a title that say something, without what's added about the version. */
function wordsOf(title: string): string[] {
  const name = title.replace(/\(.*?\)|\[.*?\]|\s[-–—]\s.*$/g, " ");
  return (name.match(/[\p{L}\p{M}][\p{L}\p{M}'’]*/gu) ?? []).filter((word) => word.length > 2 && !SMALL_WORDS.has(word.toLowerCase()));
}

const capital = (word: string) => word[0].toUpperCase() + word.slice(1).toLowerCase();

/** Like "The Velvet Harbor", from the first word of one title and the last word of another. */
export function constellationName(titles: readonly string[]): string {
  const words = titles.map(wordsOf).filter((list) => list.length > 0);
  for (let i = 0; i < words.length; i++) {
    for (let k = words.length - 1; k > i; k--) {
      const [first, last] = [capital(words[i][0]), capital(words[k][words[k].length - 1])];
      if (first !== last) return `The ${first} ${last}`;
    }
  }
  return words.length > 0 ? `The ${capital(words[0][0])}` : "The Quiet Ones";
}

/** What a loop makes of the stars it goes along, or null when that's too few. `all` is the whole sky. */
export function constellationOf(loop: readonly Point[], along: readonly Star[], all: readonly Star[]): Constellation | null {
  const count = Math.min(MOST, along.length);
  if (count < FEWEST) return null;
  const stars = Array.from({ length: count }, (_, i) => along[Math.floor((i * along.length) / count)]);
  const favorite = all.reduce<Star | null>((most, s) => (s.song.plays > (most?.song.plays ?? 0) ? s : most), null);
  // Around their middle, so the lines between them never cross
  const [x, y] = [stars.reduce((sum, s) => sum + s.x, 0) / count, stars.reduce((sum, s) => sum + s.y, 0) / count];
  stars.sort((a, b) => Math.atan2(a.y - y, a.x - x) - Math.atan2(b.y - y, b.x - x));
  const name = constellationName(stars.map((s) => s.song.track.title));
  return {
    name,
    paths: stars.map((s) => s.song.track.path),
    has: favorite && isInside(favorite, loop) ? (name.length % 2 === 0 ? "ears" : "tail") : null,
  };
}

/** Adds one, unless nearly the same stars are joined already. */
export function addConstellation(sky: readonly Constellation[], added: Constellation): Constellation[] {
  const has = new Set(added.paths);
  const known = sky.some((c) => c.name === added.name || c.paths.filter((p) => has.has(p)).length > Math.min(c.paths.length, has.size) * 0.6);
  return known ? [...sky] : [...sky, added].slice(-KEPT);
}

const isPoints = (c: unknown): c is Constellation => {
  const { name, paths } = (c ?? {}) as Partial<Constellation>;
  return typeof name === "string" && Array.isArray(paths) && paths.every((p) => typeof p === "string");
};

export function readConstellations(): Constellation[] {
  try {
    const saved: unknown = JSON.parse(localStorage.getItem(KEY) ?? "[]");
    return Array.isArray(saved) ? saved.filter(isPoints).map(({ name, paths, has }) => ({ name, paths, has: has === "ears" || has === "tail" ? has : null })).slice(-KEPT) : [];
  } catch {
    return [];
  }
}

export function saveConstellations(sky: readonly Constellation[]) {
  try {
    localStorage.setItem(KEY, JSON.stringify(sky));
  } catch {
    // Then it's gone when Glint closes
  }
}

type Spot = [x: number, y: number];

/** Two long ears on the highest star or a tail on the one furthest right, as lines between more stars. In pixels, down is more. */
export function extrasOf(has: Constellation["has"], stars: readonly Spot[], width: number): Spot[][] {
  if (!has || stars.length < 3) return [];
  const tall = Math.max(...stars.map(([, y]) => y)) - Math.min(...stars.map(([, y]) => y));
  const size = Math.max(34, Math.min(110, tall * 0.55));
  const from = (base: Spot, spots: Spot[], scale: number): Spot[] => [base, ...spots.map(([x, y]): Spot => [base[0] + x * scale, base[1] + y * scale])];
  if (has === "ears") {
    const top = stars.reduce((a, b) => (b[1] < a[1] ? b : a));
    // As long as there's room for them
    const scale = Math.min(size, Math.max(20, top[1] - 6));
    return [-1, 1].map((side) => from(top, [[side * 0.05, -0.5], [side * 0.2, -1], [side * 0.3, -0.52], [0, 0]], scale));
  }
  const end = (side: number) => stars.reduce((a, b) => (b[0] * side > a[0] * side ? b : a));
  const side = end(1)[0] + size * 0.75 > width ? -1 : 1;
  const base = end(side);
  const room = Math.min((base[1] - 6) / 0.62, ((side === 1 ? width - base[0] : base[0]) - 4) / 0.72);
  return [from(base, [[side * 0.3, 0.14], [side * 0.58, 0.02], [side * 0.72, -0.3], [side * 0.6, -0.62]], Math.min(size, Math.max(20, room)))];
}
