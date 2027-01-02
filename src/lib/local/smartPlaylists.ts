import type { ListeningRecord } from "@/lib/history/types";
import { compareText, normalizeText } from "@/lib/local/libraryIndex";
import type { TrackFinder } from "@/lib/local/playlists";
import { MOST_STARS } from "@/lib/local/ratings";
import type { LocalTrack } from "@/lib/local/types";

export const PLAYED = [
  { id: "any", label: "Any" },
  { id: "in7", label: "Played in the last 7 days" },
  { id: "in30", label: "Played in the last 30 days" },
  { id: "in365", label: "Played in the last year" },
  { id: "not30", label: "Not played for 30 days" },
  { id: "not180", label: "Not played for 6 months" },
  { id: "never", label: "Never played" },
] as const;

export const ADDED = [
  { id: 0, label: "Any time" },
  { id: 7, label: "In the last 7 days" },
  { id: 30, label: "In the last 30 days" },
  { id: 90, label: "In the last 3 months" },
  { id: 365, label: "In the last year" },
] as const;

export const ORDERS = [
  { id: "plays", label: "Most played" },
  { id: "lastPlayed", label: "Recently played" },
  { id: "oldest", label: "Longest since played" },
  { id: "stars", label: "Highest rated" },
  { id: "added", label: "Recently added" },
  { id: "year", label: "Newest release" },
  { id: "title", label: "Title" },
  { id: "random", label: "Random" },
] as const;

export const RATED = [
  { id: 0, label: "Any" },
  { id: 5, label: "5 stars" },
  { id: 4, label: "4 stars or more" },
  { id: 3, label: "3 stars or more" },
  { id: 2, label: "2 stars or more" },
  { id: 1, label: "Any stars" },
] as const;

export const LIMITS = [
  { id: 25, label: "25 songs" },
  { id: 50, label: "50 songs" },
  { id: 100, label: "100 songs" },
  { id: 250, label: "250 songs" },
  { id: 0, label: "All songs" },
] as const;

/** Which songs a smart playlist holds. Songs have to match every rule. */
export interface SmartRules {
  /** One or more, separated by commas. Empty for any. */
  artist: string;
  genre: string;
  /** 0 for any. */
  yearFrom: number;
  yearTo: number;
  favorites: boolean;
  played: (typeof PLAYED)[number]["id"];
  /** Days since the song was added. 0 for any time. */
  addedDays: number;
  order: (typeof ORDERS)[number]["id"];
  /** 0 for no limit. */
  limit: number;
  /** Optional BPM range. 0 or undefined for any. */
  bpmFrom?: number;
  bpmTo?: number;
  /** Optional duration range in seconds. 0 or undefined for any. */
  minSeconds?: number;
  maxSeconds?: number;
  /** Optional minimum play count. 0 or undefined for any. */
  minPlays?: number;
  /** At least this many stars. 0 or undefined for any. */
  minStars?: number;
  /** One or more genres to exclude, separated by commas. */
  excludeGenre?: string;
  /** One or more artists to exclude, separated by commas. */
  excludeArtist?: string;
}

export const NO_RULES: SmartRules = {
  artist: "", genre: "", yearFrom: 0, yearTo: 0, favorites: false, played: "any", addedDays: 0, order: "title", limit: 50,
};

export const PRESETS: { name: string; rules: SmartRules }[] = [
  { name: "Most played", rules: { ...NO_RULES, order: "plays" } },
  { name: "Recently added", rules: { ...NO_RULES, addedDays: 30, order: "added", limit: 0 } },
  { name: "On repeat lately", rules: { ...NO_RULES, played: "in30", order: "plays", limit: 25 } },
  { name: "Not heard in a while", rules: { ...NO_RULES, played: "not180", order: "oldest" } },
  { name: "Top rated", rules: { ...NO_RULES, minStars: 4, order: "stars", limit: 0 } },
  { name: "Never played", rules: { ...NO_RULES, played: "never", order: "added", limit: 0 } },
];

/** A name for a new smart playlist, such as "Rock, 1990–2005, most played". */
export function suggestName(rules: SmartRules): string {
  const preset = PRESETS.find(({ rules: p }) => p.played === rules.played && p.addedDays === rules.addedDays && p.order === rules.order);
  const which =
    preset?.name ??
    (rules.played !== "any"
      ? PLAYED.find((o) => o.id === rules.played)?.label
      : rules.addedDays
        ? `Added ${ADDED.find((o) => o.id === rules.addedDays)?.label.toLowerCase() ?? "lately"}`
        : rules.order !== "title" && rules.order !== "random"
          ? ORDERS.find((o) => o.id === rules.order)?.label
          : undefined);
  const { yearFrom, yearTo } = rules;
  const years = yearFrom && yearTo ? (yearFrom === yearTo ? `${yearFrom}` : `${yearFrom}–${yearTo}`) : yearFrom ? `since ${yearFrom}` : yearTo ? `until ${yearTo}` : "";
  const stars = !rules.minStars || preset?.name === "Top rated" ? "" : (RATED.find((o) => o.id === rules.minStars)?.label.toLowerCase() ?? "");
  const parts = [rules.artist.trim(), rules.genre.trim(), years, rules.favorites ? "favorites" : "", stars, which?.toLowerCase()].filter(Boolean).join(", ");
  const name = parts || (rules.order === "random" ? "random songs" : "all songs");
  return (name[0].toUpperCase() + name.slice(1)).slice(0, 100);
}

/** Reads saved rules. Anything this version doesn't know counts as no rule. */
export function readRules(saved: unknown): SmartRules | null {
  if (typeof saved !== "object" || !saved || Array.isArray(saved)) return null;
  const v = saved as Record<string, unknown>;
  const text = (x: unknown) => (typeof x === "string" ? x : "");
  const number = (x: unknown) => (typeof x === "number" && Number.isFinite(x) ? Math.max(0, Math.round(x)) : 0);
  const rules: SmartRules = {
    artist: text(v.artist),
    genre: text(v.genre),
    yearFrom: number(v.yearFrom),
    yearTo: number(v.yearTo),
    favorites: v.favorites === true,
    played: PLAYED.find((o) => o.id === v.played)?.id ?? NO_RULES.played,
    addedDays: number(v.addedDays),
    order: ORDERS.find((o) => o.id === v.order)?.id ?? NO_RULES.order,
    limit: number(v.limit),
  };
  const bpmFrom = number(v.bpmFrom);
  if (bpmFrom) rules.bpmFrom = bpmFrom;
  const bpmTo = number(v.bpmTo);
  if (bpmTo) rules.bpmTo = bpmTo;
  const minSeconds = number(v.minSeconds);
  if (minSeconds) rules.minSeconds = minSeconds;
  const maxSeconds = number(v.maxSeconds);
  if (maxSeconds) rules.maxSeconds = maxSeconds;
  const minPlays = number(v.minPlays);
  if (minPlays) rules.minPlays = minPlays;
  const minStars = Math.min(MOST_STARS, number(v.minStars));
  if (minStars) rules.minStars = minStars;
  const excludeGenre = text(v.excludeGenre);
  if (excludeGenre) rules.excludeGenre = excludeGenre;
  const excludeArtist = text(v.excludeArtist);
  if (excludeArtist) rules.excludeArtist = excludeArtist;
  return rules;
}

export interface PlayCount {
  plays: number;
  /** Milliseconds since 1970. */
  first: number;
  last: number;
}

/** How often each library song was played since a moment, by path. Plays from other apps count too. */
export function countPlays(history: ListeningRecord[], finder: TrackFinder, since = 0): Map<string, PlayCount> {
  // Finding a song is slow next to counting, so do it once per song
  const bySong = new Map<string, PlayCount & { play: ListeningRecord }>();
  for (const play of history) {
    if (play.playedAt < since) continue;
    const key = `${play.name}\n${play.artist}\n${play.durationMs}`;
    const song = bySong.get(key);
    if (song) {
      song.plays++;
      song.last = Math.max(song.last, play.playedAt);
      song.first = Math.min(song.first, play.playedAt);
    } else bySong.set(key, { plays: 1, first: play.playedAt, last: play.playedAt, play });
  }
  const counts = new Map<string, PlayCount>();
  for (const { play, plays, first, last } of bySong.values()) {
    const path = finder.findSong(play.name, play.artist, play.durationMs)?.path;
    if (!path) continue;
    // Apps can round a song's length differently
    const known = counts.get(path);
    counts.set(path, { plays: plays + (known?.plays ?? 0), first: Math.min(first, known?.first ?? Infinity), last: Math.max(last, known?.last ?? 0) });
  }
  return counts;
}

const DAY_MS = 86_400_000;

/** Where to start counting plays, so "last 30 days" ranks by the plays of those days. */
export function countsSince(rules: SmartRules, now: number): number {
  const days = /^in(\d+)$/.exec(rules.played)?.[1];
  return days ? now - Number(days) * DAY_MS : 0;
}

/** Whole words only, so "rap" doesn't find "Trap". */
const asWords = (text: string) => ` ${normalizeText(text).replace(/[^\p{L}\p{N}\p{M}]+/gu, " ").trim()} `;

function anyOf(query: string): ((text: string) => boolean) | null {
  const parts = query.split(",").filter((p) => p.trim());
  if (parts.length === 0) return null;
  return (text) => {
    const words = asWords(text);
    // Names such as "!!!" have no words
    return parts.some((p) => (asWords(p).trim() ? words.includes(asWords(p)) : text.includes(p.trim())));
  };
}

export interface SmartInput {
  tracks: LocalTrack[];
  /** Counted from `countsSince`. */
  counts: Map<string, PlayCount>;
  isFavorite: (path: string) => boolean;
  /** 0 without stars. */
  starsOf?: (path: string) => number;
  now: number;
  /** Optional BPM resolver when a track doesn't carry `track.bpm` directly (e.g. from `bpmCache`). */
  bpmLookup?: (track: LocalTrack) => number | undefined;
  /** Optional seed for `"random"` ordering so results stay stable across re-renders. */
  seed?: number;
}

/** Deterministic 32-bit hash for stable random ordering. */
export function hashOrder(text: string, seed: number): number {
  let h = (2166136261 ^ (seed >>> 0)) >>> 0;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 16777619) >>> 0;
  }
  h ^= h >>> 16;
  h = Math.imul(h, 0x85ebca6b) >>> 0;
  h ^= h >>> 13;
  h = Math.imul(h, 0xc2b2ae35) >>> 0;
  return (h ^ (h >>> 16)) >>> 0;
}

export function smartSongs(rules: SmartRules, { tracks, counts, isFavorite, starsOf = () => 0, now, bpmLookup, seed }: SmartInput): LocalTrack[] {
  const artist = anyOf(rules.artist);
  const genre = anyOf(rules.genre);
  const excludeArtist = rules.excludeArtist ? anyOf(rules.excludeArtist) : null;
  const excludeGenre = rules.excludeGenre ? anyOf(rules.excludeGenre) : null;
  const quietSince = now - Number(/^not(\d+)$/.exec(rules.played)?.[1] ?? 0) * DAY_MS;
  const wantsUnplayed = rules.played === "never" || rules.played.startsWith("not");
  const ranksPlays = rules.order === "plays" || rules.order === "lastPlayed";
  const checksBpm = Boolean((rules.bpmFrom && rules.bpmFrom > 0) || (rules.bpmTo && rules.bpmTo > 0));

  const matches = (t: LocalTrack) => {
    const count = counts.get(t.path);
    const last = count?.last ?? 0;
    const playCount = count?.plays ?? 0;
    if (wantsUnplayed ? last > (rules.played === "never" ? 0 : quietSince) : !last && (ranksPlays || rules.played !== "any")) return false;
    if (rules.minPlays && rules.minPlays > 0 && playCount < rules.minPlays) return false;
    if (rules.favorites && !isFavorite(t.path)) return false;
    // The highest rated are only songs that have stars
    if (starsOf(t.path) < (rules.minStars || (rules.order === "stars" ? 1 : 0))) return false;
    if (rules.addedDays && (t.addedAt ?? 0) * 1000 < now - rules.addedDays * DAY_MS) return false;
    if (rules.yearFrom && (t.year ?? 0) < rules.yearFrom) return false;
    if (rules.yearTo && (!t.year || t.year > rules.yearTo)) return false;
    if (checksBpm) {
      const bpm = t.bpm ?? bpmLookup?.(t);
      if (rules.bpmFrom && rules.bpmFrom > 0 && (!bpm || bpm < rules.bpmFrom)) return false;
      if (rules.bpmTo && rules.bpmTo > 0 && (!bpm || bpm > rules.bpmTo)) return false;
    }
    if (rules.minSeconds && rules.minSeconds > 0 && t.durationMs / 1000 < rules.minSeconds) return false;
    if (rules.maxSeconds && rules.maxSeconds > 0 && t.durationMs / 1000 > rules.maxSeconds) return false;
    const artistText = `${t.artist}, ${t.albumArtist ?? ""}`;
    if (artist && !artist(artistText)) return false;
    if (excludeArtist && excludeArtist(artistText)) return false;
    const genreText = t.genre ?? "";
    if (genre && !genre(genreText)) return false;
    if (excludeGenre && excludeGenre(genreText)) return false;
    return true;
  };

  const filtered = tracks.filter(matches);
  if (rules.order === "random") {
    const effectiveSeed = seed ?? Math.floor(now / DAY_MS);
    const keys = new Map<string, number>();
    for (const t of filtered) keys.set(t.path, hashOrder(t.path, effectiveSeed));
    filtered.sort((a, b) => (keys.get(a.path)! - keys.get(b.path)!) || compareText(a.title, b.title) || compareText(a.artist, b.artist));
    return rules.limit ? filtered.slice(0, rules.limit) : filtered;
  }

  const plays = (t: LocalTrack) => counts.get(t.path)?.plays ?? 0;
  const last = (t: LocalTrack) => counts.get(t.path)?.last ?? 0;
  const orders: Record<Exclude<SmartRules["order"], "random">, (a: LocalTrack, b: LocalTrack) => number> = {
    plays: (a, b) => plays(b) - plays(a) || last(b) - last(a),
    lastPlayed: (a, b) => last(b) - last(a),
    oldest: (a, b) => last(a) - last(b),
    stars: (a, b) => starsOf(b.path) - starsOf(a.path) || plays(b) - plays(a),
    added: (a, b) => (b.addedAt ?? 0) - (a.addedAt ?? 0),
    year: (a, b) => (b.year ?? 0) - (a.year ?? 0),
    title: () => 0,
  };
  const order = orders[rules.order];
  const sorted = filtered.sort((a, b) => order(a, b) || compareText(a.title, b.title) || compareText(a.artist, b.artist));
  return rules.limit ? sorted.slice(0, rules.limit) : sorted;
}
