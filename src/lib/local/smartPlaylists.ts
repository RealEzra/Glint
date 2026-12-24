import type { ListeningRecord } from "@/lib/history/types";
import { compareText, normalizeText } from "@/lib/local/libraryIndex";
import type { TrackFinder } from "@/lib/local/playlists";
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
  { id: "added", label: "Recently added" },
  { id: "year", label: "Newest release" },
  { id: "title", label: "Title" },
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
}

export const NO_RULES: SmartRules = {
  artist: "", genre: "", yearFrom: 0, yearTo: 0, favorites: false, played: "any", addedDays: 0, order: "title", limit: 50,
};

export const PRESETS: { name: string; rules: SmartRules }[] = [
  { name: "Most played", rules: { ...NO_RULES, order: "plays" } },
  { name: "Recently added", rules: { ...NO_RULES, addedDays: 30, order: "added", limit: 0 } },
  { name: "On repeat lately", rules: { ...NO_RULES, played: "in30", order: "plays", limit: 25 } },
  { name: "Not heard in a while", rules: { ...NO_RULES, played: "not180", order: "oldest" } },
  { name: "Never played", rules: { ...NO_RULES, played: "never", order: "added", limit: 0 } },
];

/** Reads saved rules. Anything this version doesn't know counts as no rule. */
export function readRules(saved: unknown): SmartRules | null {
  if (typeof saved !== "object" || !saved || Array.isArray(saved)) return null;
  const v = saved as Record<string, unknown>;
  const text = (x: unknown) => (typeof x === "string" ? x : "");
  const number = (x: unknown) => (typeof x === "number" && Number.isFinite(x) ? Math.max(0, Math.round(x)) : 0);
  return {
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
}

export interface PlayCount {
  plays: number;
  /** Milliseconds since 1970. */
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
    } else bySong.set(key, { plays: 1, last: play.playedAt, play });
  }
  const counts = new Map<string, PlayCount>();
  for (const { play, plays, last } of bySong.values()) {
    const path = finder.findSong(play.name, play.artist, play.durationMs)?.path;
    if (!path) continue;
    // Apps can round a song's length differently
    const known = counts.get(path);
    counts.set(path, { plays: plays + (known?.plays ?? 0), last: Math.max(last, known?.last ?? 0) });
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
const asWords = (text: string) => ` ${normalizeText(text).replace(/[^\p{L}\p{N}]+/gu, " ").trim()} `;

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
  now: number;
}

export function smartSongs(rules: SmartRules, { tracks, counts, isFavorite, now }: SmartInput): LocalTrack[] {
  const artist = anyOf(rules.artist);
  const genre = anyOf(rules.genre);
  const quietSince = now - Number(/^not(\d+)$/.exec(rules.played)?.[1] ?? 0) * DAY_MS;
  const wantsUnplayed = rules.played === "never" || rules.played.startsWith("not");
  const ranksPlays = rules.order === "plays" || rules.order === "lastPlayed";

  const matches = (t: LocalTrack) => {
    const last = counts.get(t.path)?.last ?? 0;
    if (wantsUnplayed ? last > (rules.played === "never" ? 0 : quietSince) : !last && (ranksPlays || rules.played !== "any")) return false;
    if (rules.favorites && !isFavorite(t.path)) return false;
    if (rules.addedDays && (t.addedAt ?? 0) * 1000 < now - rules.addedDays * DAY_MS) return false;
    if (rules.yearFrom && (t.year ?? 0) < rules.yearFrom) return false;
    if (rules.yearTo && (!t.year || t.year > rules.yearTo)) return false;
    return (!artist || artist(`${t.artist}, ${t.albumArtist ?? ""}`)) && (!genre || genre(t.genre ?? ""));
  };

  const plays = (t: LocalTrack) => counts.get(t.path)?.plays ?? 0;
  const last = (t: LocalTrack) => counts.get(t.path)?.last ?? 0;
  const orders: Record<SmartRules["order"], (a: LocalTrack, b: LocalTrack) => number> = {
    plays: (a, b) => plays(b) - plays(a) || last(b) - last(a),
    lastPlayed: (a, b) => last(b) - last(a),
    oldest: (a, b) => last(a) - last(b),
    added: (a, b) => (b.addedAt ?? 0) - (a.addedAt ?? 0),
    year: (a, b) => (b.year ?? 0) - (a.year ?? 0),
    title: () => 0,
  };
  const order = orders[rules.order];
  const sorted = tracks.filter(matches).sort((a, b) => order(a, b) || compareText(a.title, b.title) || compareText(a.artist, b.artist));
  return rules.limit ? sorted.slice(0, rules.limit) : sorted;
}
