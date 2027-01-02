import { AlbumGroups, ArtistGroups } from "@/lib/history/groups";
import { type ListeningRecord, playedMs } from "@/lib/history/types";

export type StatsRange = { kind: "7d" | "30d" | "year" | "all" } | { kind: "custom"; from: number; to: number };
export type StatsSort = "plays" | "ms";

export interface TrackMetadataLookup {
  album?: string;
  albumArtist?: string;
  genre?: string;
  year?: number;
  bpm?: number;
  key?: string;
}

export interface StatsOptions {
  /** Max items returned for topTracks, topArtists, and topAlbums. Defaults to 8. */
  limit?: number;
  /** Sort order for leaderboards. Defaults to "plays". */
  sortBy?: StatsSort;
  /** Max items returned in `recent`. Defaults to 10. */
  recentLimit?: number;
  /** Optional metadata fallback when a listening record lacks genre, year, bpm, or key. */
  trackLookup?: (record: ListeningRecord) => TrackMetadataLookup | undefined;
  /** The time now, for tests. */
  now?: Date;
}

const DAY_MS = 86_400_000;
const SESSION_GAP_MS = 30 * 60_000;

// Days are counted as whole numbers since 1970, taken from the person's own calendar.
// That way a day can last 23 or 25 hours without moving the ones around it.

export const dayOf = (date: Date): number => Date.UTC(date.getFullYear(), date.getMonth(), date.getDate()) / DAY_MS;

/** The moment a day begins in the person's own time zone. */
export function startOfDay(day: number): number {
  const d = new Date(day * DAY_MS);
  return new Date(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()).getTime();
}

/** For date fields, such as "2026-12-23". */
export const dayToText = (day: number) => new Date(day * DAY_MS).toISOString().slice(0, 10);

/** Null while a date is only half typed. */
export function textToDay(text: string): number | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(text)) return null;
  const day = Date.parse(`${text}T00:00:00Z`) / DAY_MS;
  return Number.isNaN(day) || day < 0 || dayToText(day) !== text ? null : day;
}

const formatDay = (day: number, options: Intl.DateTimeFormatOptions) =>
  new Date(day * DAY_MS).toLocaleDateString(undefined, { ...options, timeZone: "UTC" });

const yearOf = (day: number) => new Date(day * DAY_MS).getUTCFullYear();

/** The first and last day to count, both included. All time has no first day. */
export function rangeDays(range: StatsRange, today: number): { from: number | null; to: number } {
  switch (range.kind) {
    case "7d":
      return { from: today - 6, to: today };
    case "30d":
      return { from: today - 29, to: today };
    case "year":
      return { from: Date.UTC(yearOf(today), 0, 1) / DAY_MS, to: today };
    case "all":
      return { from: null, to: today };
    case "custom":
      return { from: Math.min(range.from, range.to), to: Math.max(range.from, range.to) };
  }
}

/** The immediately preceding range of equal length for bounded ranges (7d, 30d, custom). */
export function priorRange(range: StatsRange, today: number): { from: number; to: number } | null {
  if (range.kind === "all" || range.kind === "year") return null;
  const { from, to } = rangeDays(range, today);
  if (from === null) return null;
  const span = to - from + 1;
  return { from: from - span, to: from - 1 };
}

export function describeRange(range: StatsRange, today: number): string {
  if (range.kind === "7d") return "Last 7 days";
  if (range.kind === "30d") return "Last 30 days";
  if (range.kind === "year") return "This year";
  if (range.kind === "all") return "All time";
  const { from, to } = rangeDays(range, today);
  const style = { dateStyle: "medium" } as const;
  return from === to ? formatDay(to, style) : `${formatDay(from!, style)} – ${formatDay(to, style)}`;
}

/** Returns records that began inside the selected range, newest first. */
export function filterRecordsForRange(history: readonly ListeningRecord[], range: StatsRange, today: number): ListeningRecord[] {
  const { from, to } = rangeDays(range, today);
  const start = from === null ? -Infinity : startOfDay(from);
  const end = from === null ? Infinity : startOfDay(to + 1);
  const out: ListeningRecord[] = [];
  for (const play of history) {
    if (play.playedAt >= start && play.playedAt < end) out.push(play);
  }
  return out.sort((a, b) => b.playedAt - a.playedAt);
}

export type TrendUnit = "day" | "week" | "month" | "year";

export interface TrendTopTrack {
  name: string;
  artist: string;
  plays: number;
}

export interface TrendPoint {
  /** The first day it covers. */
  day: number;
  label: string;
  plays: number;
  minutes: number;
  topTrack: TrendTopTrack | null;
}

export interface MetricDelta {
  current: number;
  previous: number;
  diff: number;
  /** Percentage change vs previous period, or null when previous is 0. */
  percent: number | null;
}

export interface PeriodComparison {
  from: number;
  to: number;
  totalMs: MetricDelta;
  totalPlays: MetricDelta;
  uniqueArtists: MetricDelta;
}

export interface SessionStats {
  count: number;
  avgMs: number;
  longestMs: number;
  avgPlays: number;
  longestPlays: number;
}

export interface PeakWindow {
  /** 0 = Sunday .. 6 = Saturday */
  day: number;
  /** 0 .. 23 */
  hour: number;
  plays: number;
  ms: number;
}

export interface TopTrackStat {
  trackId: string;
  name: string;
  artist: string;
  album?: string;
  albumArt?: string;
  durationMs: number;
  plays: number;
  ms: number;
}

export interface TopArtistStat {
  name: string;
  plays: number;
  ms: number;
}

export interface TopAlbumStat {
  name: string;
  artist: string;
  albumArt?: string;
  plays: number;
  ms: number;
}

export interface DailyActivity {
  day: number;
  plays: number;
  minutes: number;
}

export interface TopGenreStat {
  genre: string;
  plays: number;
  ms: number;
  share: number;
}

export interface SourceBreakdownStat {
  source: string;
  plays: number;
  ms: number;
  share: number;
}

export interface DecadeStat {
  decade: string;
  plays: number;
  ms: number;
}

export interface BpmBucket {
  label: string;
  range: string;
  plays: number;
}

export interface BpmProfile {
  count: number;
  avgBpm: number;
  minBpm: number;
  maxBpm: number;
  buckets: BpmBucket[];
}

export interface KeyProfile {
  count: number;
  majorPct: number;
  minorPct: number;
  topKeys: Array<{ key: string; camelot: string | null; plays: number }>;
}

export interface NerdMetrics {
  albumListenerPct: number | null;
  top10ConcentrationPct: number;
  avgTrackDurationMs: number;
  lengthBuckets: Array<{ label: string; plays: number; share: number }>;
}

export interface TrackSummary {
  plays: number;
  totalMs: number;
  completionRate: number | null;
  firstPlayedAt: number | null;
  lastPlayedAt: number | null;
}

/** Splits a multi-genre tag on `;`, `/`, `,`, `|`, trims entries, and deduplicates case-insensitively. */
export function splitGenres(raw?: string): string[] {
  if (!raw) return [];
  const seen = new Set<string>();
  const out: string[] = [];
  for (const part of raw.split(/[;/,|]/)) {
    const trimmed = part.trim();
    if (!trimmed) continue;
    const key = trimmed.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(trimmed);
  }
  return out;
}

const NOTE_SEMITONE: Record<string, number> = {
  c: 0,
  "b#": 0,
  "c#": 1,
  db: 1,
  d: 2,
  "d#": 3,
  eb: 3,
  e: 4,
  fb: 4,
  f: 5,
  "e#": 5,
  "f#": 6,
  gb: 6,
  g: 7,
  "g#": 8,
  ab: 8,
  a: 9,
  "a#": 10,
  bb: 10,
  b: 11,
  cb: 11,
};

const MAJOR_CAMELOT = ["8B", "3B", "10B", "5B", "12B", "7B", "2B", "9B", "4B", "11B", "6B", "1B"] as const;
const MINOR_CAMELOT = ["5A", "12A", "7A", "2A", "9A", "4A", "11A", "6A", "1A", "8A", "3A", "10A"] as const;

/** Maps standard musical keys (e.g. "C minor", "Cm", "F# major", "A-flat", "Eb min", "Bb"), Open Key or Camelot codes to Camelot wheel + mode. */
export function keyToCamelot(key?: string): { camelot: string; mode: "major" | "minor" } | null {
  if (!key) return null;
  const cleaned = key.trim().replace(/♯|[\s-]*sharp\b/gi, "#").replace(/♭|[\s-]*flat\b/gi, "b");
  if (!cleaned) return null;

  const camelotMatch = cleaned.match(/^(1[0-2]|[1-9])([ab])$/i);
  if (camelotMatch) {
    const letter = camelotMatch[2].toUpperCase();
    return { camelot: `${camelotMatch[1]}${letter}`, mode: letter === "A" ? "minor" : "major" };
  }

  // Open Key, as Traktor writes it: 1m is A minor, and 1d is C major
  const openKey = cleaned.match(/^0?(1[0-2]|[1-9])([md])$/i);
  if (openKey) {
    const minor = openKey[2].toLowerCase() === "m";
    return { camelot: `${((Number(openKey[1]) + 6) % 12) + 1}${minor ? "A" : "B"}`, mode: minor ? "minor" : "major" };
  }

  const match = cleaned.match(/^([a-g])([#b]?)\s*(maj(?:or)?|min(?:or)?|m)?$/i);
  if (!match) return null;
  const noteKey = `${match[1].toLowerCase()}${match[2].toLowerCase()}`;
  const semitone = NOTE_SEMITONE[noteKey];
  if (semitone === undefined) return null;

  const suffix = match[3] ?? "";
  let mode: "major" | "minor" = "major";
  if (suffix) {
    const lower = suffix.toLowerCase();
    if (lower === "min" || lower === "minor") {
      mode = "minor";
    } else if (lower === "maj" || lower === "major") {
      mode = "major";
    } else if (suffix === "m") {
      mode = "minor";
    } else if (suffix === "M") {
      mode = "major";
    }
  }

  return {
    camelot: mode === "minor" ? MINOR_CAMELOT[semitone] : MAJOR_CAMELOT[semitone],
    mode,
  };
}

export interface ArtistSummary {
  artist: string;
  totalPlays: number;
  totalMs: number;
  totalMinutes: number;
  uniqueTracks: number;
  firstPlayedAt: number | null;
  lastPlayedAt: number | null;
  completionRate: number | null;
  topTracks: TopTrackStat[];
  byMonth: Array<{ month: string; label: string; plays: number; minutes: number }>;
  byDay: DailyActivity[];
}

/** Few enough points to tell apart on a phone. */
function unitFor(days: number): TrendUnit {
  if (days <= 31) return "day";
  if (days <= 26 * 7) return "week";
  return days <= 366 * 3 ? "month" : "year";
}

interface DayBucket {
  plays: number;
  ms: number;
  tracks: Map<string, number>;
}

function buildTrend(
  perDay: Map<number, DayBucket>,
  songs: Map<string, TopTrackStat>,
  from: number,
  to: number
) {
  const unit = unitFor(to - from + 1);
  const startOf = (day: number) => {
    if (unit === "day") return day;
    // Weeks end on the last day, so the newest one is always whole
    if (unit === "week") return Math.max(from, to - 6 - Math.floor((to - day) / 7) * 7);
    const d = new Date(day * DAY_MS);
    return Date.UTC(d.getUTCFullYear(), unit === "month" ? d.getUTCMonth() : 0, 1) / DAY_MS;
  };
  const label = (day: number) =>
    formatDay(day, unit === "year" ? { year: "numeric" } : unit === "month" ? { month: "short", year: "numeric" } : { month: "short", day: "numeric" });

  const points: Array<{ day: number; label: string; plays: number; ms: number; tracks: Map<string, number> }> = [];
  for (let day = from; day <= to; day++) {
    const start = startOf(day);
    let point = points[points.length - 1];
    if (point?.day !== start) {
      point = { day: start, label: label(start), plays: 0, ms: 0, tracks: new Map() };
      points.push(point);
    }
    const played = perDay.get(day);
    if (!played) continue;
    point.plays += played.plays;
    point.ms += played.ms;
    for (const [trackId, count] of played.tracks) {
      point.tracks.set(trackId, (point.tracks.get(trackId) ?? 0) + count);
    }
  }
  return {
    unit,
    trend: points.map(({ day, label: pointLabel, plays, ms, tracks }): TrendPoint => {
      let bestId: string | null = null;
      let bestCount = 0;
      for (const [id, count] of tracks) {
        if (count > bestCount) {
          bestCount = count;
          bestId = id;
        }
      }
      const meta = bestId ? songs.get(bestId) : undefined;
      return {
        day,
        label: pointLabel,
        plays,
        minutes: Math.round(ms / 60_000),
        topTrack: meta ? { name: meta.name, artist: meta.artist, plays: bestCount } : null,
      };
    }),
  };
}

const TOP = 8;
const RECENT = 10;
/** A new history still gets a chart with some room. */
const MIN_ALL_DAYS = 14;
const FIRST_CHART_DAY = Date.UTC(2000, 0, 1) / DAY_MS;

interface Counted {
  plays: number;
  ms: number;
}

function sortMost<T extends Counted>(items: Iterable<T>, limit: number, sortBy: StatsSort): T[] {
  const cmp =
    sortBy === "ms"
      ? (a: T, b: T) => b.ms - a.ms || b.plays - a.plays
      : (a: T, b: T) => b.plays - a.plays || b.ms - a.ms;
  return [...items].sort(cmp).slice(0, limit);
}

/** Days in a row up to today, or up to yesterday while nothing has played yet today. */
function currentStreak(played: (day: number) => boolean, today: number): number {
  let day = played(today) ? today : today - 1;
  let streak = 0;
  while (played(day--)) streak++;
  return streak;
}

function longestStreak(days: ReadonlyMap<number, unknown>): number {
  let longest = 0;
  for (const first of days.keys()) {
    if (days.has(first - 1)) continue;
    let streak = 1;
    while (days.has(first + streak)) streak++;
    longest = Math.max(longest, streak);
  }
  return longest;
}

function makeDelta(current: number, previous: number): MetricDelta {
  const diff = current - previous;
  const percent = previous > 0 ? Math.round((diff / previous) * 100) : null;
  return { current, previous, diff, percent };
}

/** Groups chronological plays separated by < 30 minutes into listening sessions, and measures album continuity. */
function computeSessionsAndAlbumContinuity(
  starts: number[],
  durations: number[],
  albums: (string | undefined)[]
): { sessions: SessionStats; albumListenerPct: number | null } {
  const n = starts.length;
  if (n === 0) {
    return {
      sessions: { count: 0, avgMs: 0, longestMs: 0, avgPlays: 0, longestPlays: 0 },
      albumListenerPct: null,
    };
  }

  // Detect already-sorted ascending or descending order to avoid sorting 200k items unnecessarily
  let ascending = true;
  let descending = true;
  for (let i = 1; i < n; i++) {
    if (starts[i] < starts[i - 1]) ascending = false;
    if (starts[i] > starts[i - 1]) descending = false;
    if (!ascending && !descending) break;
  }

  let order: number[] | null = null;
  if (!ascending && !descending) {
    order = Array.from({ length: n }, (_, i) => i).sort((a, b) => starts[a] - starts[b]);
  }

  const at = (i: number) => (ascending ? i : descending ? n - 1 - i : order![i]);

  let count = 1;
  const firstIdx = at(0);
  let sessionEnd = starts[firstIdx] + durations[firstIdx];
  let prevPlayEnd = sessionEnd;
  let prevAlbum = albums[firstIdx];
  let sessionMs = durations[firstIdx];
  let sessionPlays = 1;
  let totalSessionMs = 0;
  let longestMs = 0;
  let longestPlays = 0;

  let albumTransitions = 0;
  let sameAlbumTransitions = 0;

  for (let i = 1; i < n; i++) {
    const idx = at(i);
    const playStart = starts[idx];
    const playMs = durations[idx];
    const currAlbum = albums[idx];

    if (playStart - prevPlayEnd < SESSION_GAP_MS && prevAlbum && currAlbum) {
      albumTransitions++;
      if (prevAlbum === currAlbum) sameAlbumTransitions++;
    }
    prevPlayEnd = playStart + playMs;
    prevAlbum = currAlbum;

    if (playStart - sessionEnd < SESSION_GAP_MS) {
      sessionEnd = Math.max(sessionEnd, playStart + playMs);
      sessionMs += playMs;
      sessionPlays++;
    } else {
      totalSessionMs += sessionMs;
      if (sessionMs > longestMs) longestMs = sessionMs;
      if (sessionPlays > longestPlays) longestPlays = sessionPlays;
      count++;
      sessionEnd = playStart + playMs;
      sessionMs = playMs;
      sessionPlays = 1;
    }
  }
  totalSessionMs += sessionMs;
  if (sessionMs > longestMs) longestMs = sessionMs;
  if (sessionPlays > longestPlays) longestPlays = sessionPlays;

  return {
    sessions: {
      count,
      avgMs: Math.round(totalSessionMs / count),
      longestMs,
      avgPlays: Math.round((n / count) * 10) / 10,
      longestPlays,
    },
    albumListenerPct: albumTransitions >= 2 ? Math.round((sameAlbumTransitions / albumTransitions) * 100) : null,
  };
}

/** Everything Stats shows, from the plays that began in the range. */
const newest = (plays: ListeningRecord[], most: number) => plays.sort((a, b) => b.playedAt - a.playedAt).slice(0, most);

export function statsFor(history: readonly ListeningRecord[], range: StatsRange, today: number, options?: StatsOptions) {
  const limit = options?.limit ?? TOP;
  const sortBy: StatsSort = options?.sortBy ?? "plays";
  const recentLimit = options?.recentLimit ?? RECENT;
  const trackLookup = options?.trackLookup;

  const { from, to } = rangeDays(range, today);
  // All time also counts plays from when the clock was wrong
  const start = from === null ? -Infinity : startOfDay(from);
  const end = from === null ? Infinity : startOfDay(to + 1);

  const prior = priorRange(range, today);
  const priorStart = prior ? startOfDay(prior.from) : null;
  const now = options?.now ?? new Date();
  // Today isn't over, so the last day before the range only counts up to the same time
  const priorEnd = !prior ? null
    : to === today && dayOf(now) === today
      ? new Date(startOfDay(prior.to)).setHours(now.getHours(), now.getMinutes(), now.getSeconds(), now.getMilliseconds())
      : startOfDay(prior.to + 1);

  const songs = new Map<string, TopTrackStat>();
  const artists = new Map<string, TopArtistStat>();
  const groups = new ArtistGroups(history);
  const albumGroups = new AlbumGroups(groups);
  const perDay = new Map<number, DayBucket>();
  const byHour = new Array<number>(24).fill(0);
  const byWeekday = new Array<number>(7).fill(0);
  const dayHourMatrix = Array.from({ length: 7 }, () => new Array<number>(24).fill(0));
  const dayHourMsMatrix = Array.from({ length: 7 }, () => new Array<number>(24).fill(0));

  // Metadata & nerd analytics accumulators
  const genresMap = new Map<string, { genre: string; plays: number; ms: number }>();
  let genreTaggedPlays = 0;
  const sourcesMap = new Map<string, { source: string; plays: number; ms: number }>();
  let sourceTaggedPlays = 0;
  const decadesMap = new Map<number, { plays: number; ms: number }>();
  let yearSum = 0;
  let yearCount = 0;
  let bpmCount = 0;
  let bpmSum = 0;
  let bpmMin = Infinity;
  let bpmMax = -Infinity;
  let bpmChill = 0;
  let bpmGroove = 0;
  let bpmUpbeat = 0;
  let bpmHigh = 0;
  let keyCount = 0;
  let majorCount = 0;
  let minorCount = 0;
  const keysMap = new Map<string, { key: string; camelot: string | null; plays: number }>();
  let durationSum = 0;
  let durationCount = 0;
  let lenShort = 0;
  let lenStandard = 0;
  let lenLong = 0;

  // For discovery rate (tracks/artists heard strictly before `start`)
  const priorTrackIds = from !== null ? new Set<string>() : null;
  const priorArtistKeys = from !== null ? new Set<string>() : null;

  // For period-over-period comparison
  let priorPlays = 0;
  let priorMs = 0;
  const priorArtists = priorStart !== null ? new Set<string>() : null;

  // For sessions & album continuity
  const playStarts: number[] = [];
  const playDurations: number[] = [];
  const playAlbums: (string | undefined)[] = [];

  // For completion rate
  let completionSum = 0;
  let completionCount = 0;

  /** Days with music outside the range, since the current streak may have begun before it. */
  const otherDays = new Set<number>();

  let recent: ListeningRecord[] = [];
  let totalPlays = 0;
  let totalMs = 0;
  let firstDay = to;

  for (const play of history) {
    if (!(play.playedAt >= start && play.playedAt < end)) otherDays.add(dayOf(new Date(play.playedAt)));
    if (play.playedAt < start) {
      if (priorTrackIds) {
        priorTrackIds.add(play.trackId);
        const artist = groups.of(play.artist);
        if (artist) priorArtistKeys!.add(artist.key);
      }
      if (priorStart !== null && play.playedAt >= priorStart && play.playedAt < priorEnd!) {
        priorPlays++;
        priorMs += playedMs(play);
        const artist = groups.of(play.artist);
        if (artist) priorArtists!.add(artist.key);
      }
      continue;
    }
    if (!(play.playedAt < end)) continue;

    const ms = playedMs(play);
    const albumName = play.album?.trim();
    totalPlays++;
    totalMs += ms;
    playStarts.push(play.playedAt);
    playDurations.push(ms);
    playAlbums.push(albumName ? albumName.toLowerCase() : undefined);

    if (typeof play.listenedMs === "number" && play.listenedMs >= 0 && play.durationMs > 0) {
      completionSum += Math.min(1, play.listenedMs / play.durationMs);
      completionCount++;
    }

    if (play.durationMs > 0) {
      durationSum += play.durationMs;
      durationCount++;
      if (play.durationMs < 150_000) lenShort++;
      else if (play.durationMs < 300_000) lenStandard++;
      else lenLong++;
    }

    // Metadata resolution (record first, optional trackLookup fallback)
    const needsLookup =
      trackLookup !== undefined &&
      (!play.genre || play.year === undefined || play.bpm === undefined || !play.key || Boolean(albumName && !play.albumArtist));
    const fallback = needsLookup ? trackLookup!(play) : undefined;

    const rawGenre = play.genre || fallback?.genre;
    if (rawGenre) {
      const parts = splitGenres(rawGenre);
      if (parts.length > 0) {
        genreTaggedPlays++;
        for (const g of parts) {
          const gKey = g.toLowerCase();
          const existing = genresMap.get(gKey);
          if (existing) {
            existing.plays++;
            existing.ms += ms;
          } else {
            genresMap.set(gKey, { genre: g, plays: 1, ms });
          }
        }
      }
    }

    const rawSource = play.source?.trim();
    if (rawSource) {
      sourceTaggedPlays++;
      const sKey = rawSource.toLowerCase();
      const existing = sourcesMap.get(sKey);
      if (existing) {
        existing.plays++;
        existing.ms += ms;
      } else {
        sourcesMap.set(sKey, { source: rawSource, plays: 1, ms });
      }
    }

    const rawYear = play.year ?? fallback?.year;
    if (typeof rawYear === "number" && Number.isFinite(rawYear) && rawYear >= 1900 && rawYear <= 2100) {
      const y = Math.round(rawYear);
      yearSum += y;
      yearCount++;
      const dec = Math.floor(y / 10) * 10;
      const existing = decadesMap.get(dec);
      if (existing) {
        existing.plays++;
        existing.ms += ms;
      } else {
        decadesMap.set(dec, { plays: 1, ms });
      }
    }

    const rawBpm = play.bpm ?? fallback?.bpm;
    if (typeof rawBpm === "number" && Number.isFinite(rawBpm) && rawBpm > 0) {
      bpmCount++;
      bpmSum += rawBpm;
      if (rawBpm < bpmMin) bpmMin = rawBpm;
      if (rawBpm > bpmMax) bpmMax = rawBpm;
      if (rawBpm < 90) bpmChill++;
      else if (rawBpm < 115) bpmGroove++;
      else if (rawBpm < 135) bpmUpbeat++;
      else bpmHigh++;
    }

    const rawKey = (play.key || fallback?.key)?.trim();
    if (rawKey) {
      keyCount++;
      const parsed = keyToCamelot(rawKey);
      if (parsed) {
        if (parsed.mode === "major") majorCount++;
        else minorCount++;
      }
      const kId = parsed ? parsed.camelot : rawKey.toLowerCase();
      const existing = keysMap.get(kId);
      if (existing) {
        existing.plays++;
      } else {
        keysMap.set(kId, { key: rawKey, camelot: parsed?.camelot ?? null, plays: 1 });
      }
    }

    const song = songs.get(play.trackId);
    if (song) {
      song.plays++;
      song.ms += ms;
      song.albumArt ||= play.albumArt;
      song.album ||= play.album;
      if (!song.durationMs && play.durationMs > 0) song.durationMs = play.durationMs;
    } else {
      songs.set(play.trackId, {
        trackId: play.trackId,
        name: play.name,
        artist: play.artist,
        ...(albumName && { album: albumName }),
        albumArt: play.albumArt,
        durationMs: play.durationMs,
        plays: 1,
        ms,
      });
    }

    // Some apps don't say who is playing
    const group = groups.of(play.artist);
    if (group) {
      const artist = artists.get(group.key);
      if (artist) {
        artist.plays++;
        artist.ms += ms;
      } else {
        artists.set(group.key, { name: group.name, plays: 1, ms });
      }
    }
    // The same song can be on several albums
    const isSameAlbum = albumName !== undefined && fallback?.album?.trim().toLowerCase() === albumName.toLowerCase();
    albumGroups.add(play, play.albumArtist ?? (isSameAlbum ? fallback?.albumArtist : undefined), ms);

    const date = new Date(play.playedAt);
    const hour = date.getHours();
    const weekday = date.getDay();
    byHour[hour]++;
    byWeekday[weekday]++;
    dayHourMatrix[weekday][hour]++;
    dayHourMsMatrix[weekday][hour] += ms;

    const day = dayOf(date);
    // A computer with an empty clock battery is in 1970. Such a play counts, but the chart doesn't begin there.
    if (day >= FIRST_CHART_DAY) firstDay = Math.min(firstDay, day);
    const played = perDay.get(day);
    if (played) {
      played.plays++;
      played.ms += ms;
      played.tracks.set(play.trackId, (played.tracks.get(play.trackId) ?? 0) + 1);
    } else {
      const tracks = new Map<string, number>();
      tracks.set(play.trackId, 1);
      perDay.set(day, { plays: 1, ms, tracks });
    }

    // Sorting a long history just for these would be slow, so it's a few at a time
    recent.push(play);
    if (recent.length > recentLimit * 8 + 100) recent = newest(recent, recentLimit);
  }
  recent = newest(recent, recentLimit);
  const albums: TopAlbumStat[] = albumGroups.all();

  // Peak 7×24 listening window
  let peakWindow: PeakWindow | null = null;
  if (totalPlays > 0) {
    for (let d = 0; d < 7; d++) {
      for (let h = 0; h < 24; h++) {
        const plays = dayHourMatrix[d][h];
        const ms = dayHourMsMatrix[d][h];
        if (plays > 0 && (!peakWindow || plays > peakWindow.plays || (plays === peakWindow.plays && ms > peakWindow.ms))) {
          peakWindow = { day: d, hour: h, plays, ms };
        }
      }
    }
  }

  // Discovery rate (only meaningful when range has a start date and plays > 0)
  let discoveryRate: number | null = null;
  let artistDiscoveryRate: number | null = null;
  let newTracksCount = 0;
  let newArtistsCount = 0;
  if (priorTrackIds && totalPlays > 0) {
    let newTrackPlays = 0;
    for (const [trackId, stat] of songs) {
      if (!priorTrackIds.has(trackId)) {
        newTracksCount++;
        newTrackPlays += stat.plays;
      }
    }
    discoveryRate = newTrackPlays / totalPlays;

    let artistPlaysTotal = 0;
    let newArtistPlays = 0;
    for (const [key, artist] of artists) {
      artistPlaysTotal += artist.plays;
      if (!priorArtistKeys!.has(key)) {
        newArtistsCount++;
        newArtistPlays += artist.plays;
      }
    }
    artistDiscoveryRate = artistPlaysTotal > 0 ? newArtistPlays / artistPlaysTotal : null;
  }

  const comparison: PeriodComparison | null = prior
    ? {
        from: prior.from,
        to: prior.to,
        totalMs: makeDelta(totalMs, priorMs),
        totalPlays: makeDelta(totalPlays, priorPlays),
        uniqueArtists: makeDelta(artists.size, priorArtists!.size),
      }
    : null;

  const current = currentStreak((day) => perDay.has(day) || otherDays.has(day), today);
  const longest = longestStreak(perDay);
  const dailyAvgMinutes = perDay.size > 0 ? Math.round(totalMs / 60_000 / perDay.size) : 0;
  const completionRate = completionCount > 0 ? completionSum / completionCount : null;
  const { sessions, albumListenerPct } = computeSessionsAndAlbumContinuity(playStarts, playDurations, playAlbums);

  const topGenres: TopGenreStat[] = sortMost(genresMap.values(), 10, sortBy).map((g) => ({
    ...g,
    share: genreTaggedPlays > 0 ? g.plays / genreTaggedPlays : 0,
  }));

  const sourceBreakdown: SourceBreakdownStat[] = sortMost(sourcesMap.values(), 8, sortBy).map((s) => ({
    ...s,
    share: sourceTaggedPlays > 0 ? s.plays / sourceTaggedPlays : 0,
  }));

  const decades: DecadeStat[] = [...decadesMap.entries()]
    .sort((a, b) => a[0] - b[0])
    .map(([dec, data]) => ({ decade: `${dec}s`, plays: data.plays, ms: data.ms }));

  const avgReleaseYear: number | null = yearCount > 0 ? Math.round(yearSum / yearCount) : null;

  const bpmProfile: BpmProfile | null =
    bpmCount > 0
      ? {
          count: bpmCount,
          avgBpm: Math.round(bpmSum / bpmCount),
          minBpm: Math.round(bpmMin),
          maxBpm: Math.round(bpmMax),
          buckets: [
            { label: "Chill", range: "<90", plays: bpmChill },
            { label: "Groove", range: "90–115", plays: bpmGroove },
            { label: "Upbeat", range: "115–135", plays: bpmUpbeat },
            { label: "High energy", range: "135+", plays: bpmHigh },
          ],
        }
      : null;

  const modeTotal = majorCount + minorCount;
  const majorPct = modeTotal > 0 ? Math.round((majorCount / modeTotal) * 100) : 0;
  const minorPct = modeTotal > 0 ? 100 - majorPct : 0;
  const keyProfile: KeyProfile | null =
    keyCount > 0
      ? {
          count: keyCount,
          majorPct,
          minorPct,
          topKeys: [...keysMap.values()].sort((a, b) => b.plays - a.plays).slice(0, 6),
        }
      : null;

  let top10Plays = 0;
  if (totalPlays > 0) {
    const top10 = sortMost(songs.values(), 10, "plays");
    for (const t of top10) top10Plays += t.plays;
  }
  const nerdMetrics: NerdMetrics = {
    albumListenerPct,
    top10ConcentrationPct: totalPlays > 0 ? Math.round((top10Plays / totalPlays) * 100) : 0,
    avgTrackDurationMs: durationCount > 0 ? Math.round(durationSum / durationCount) : 0,
    lengthBuckets: [
      { label: "Short (<2:30)", plays: lenShort, share: durationCount > 0 ? lenShort / durationCount : 0 },
      { label: "Standard (2:30–5m)", plays: lenStandard, share: durationCount > 0 ? lenStandard / durationCount : 0 },
      { label: "Long (5m+)", plays: lenLong, share: durationCount > 0 ? lenLong / durationCount : 0 },
    ],
  };

  const calendarDays: DailyActivity[] = [...perDay.entries()]
    .sort((a, b) => a[0] - b[0])
    .map(([day, data]) => ({ day, plays: data.plays, minutes: Math.round(data.ms / 60_000) }));

  return {
    totalMs,
    totalMinutes: Math.round(totalMs / 60_000),
    totalPlays,
    uniqueTracks: songs.size,
    uniqueArtists: artists.size,
    uniqueAlbums: albums.length,
    activeDaysCount: perDay.size,
    dailyAvgMinutes,
    // A streak up to today says little about a week or a month that was picked
    streak: range.kind === "all" ? current : longest,
    currentStreak: current,
    longestStreak: longest,
    completionRate,
    discoveryRate,
    artistDiscoveryRate,
    newTracksCount,
    newArtistsCount,
    comparison,
    sessions,
    peakHour: byHour.indexOf(Math.max(...byHour)),
    peakWindow,
    topTracks: sortMost(songs.values(), limit, sortBy),
    topArtists: sortMost(artists.values(), limit, sortBy),
    topAlbums: sortMost(albums, limit, sortBy),
    topGenres,
    sourceBreakdown,
    decades,
    avgReleaseYear,
    bpmProfile,
    keyProfile,
    nerdMetrics,
    byHour,
    byWeekday,
    dayHourMatrix,
    dayHourMsMatrix,
    calendarDays,
    recent,
    ...buildTrend(perDay, songs, from ?? Math.min(firstDay, today - MIN_ALL_DAYS + 1), to),
  };
}

export type StatsSummary = ReturnType<typeof statsFor>;

/** Detailed summary for a single track across the supplied records. */
export function summarizeTrack(records: readonly ListeningRecord[], trackId: string): TrackSummary {
  let plays = 0;
  let totalMs = 0;
  let firstPlayedAt: number | null = null;
  let lastPlayedAt: number | null = null;
  let completionSum = 0;
  let completionCount = 0;

  for (const play of records) {
    if (play.trackId !== trackId) continue;
    plays++;
    totalMs += playedMs(play);
    if (firstPlayedAt === null || play.playedAt < firstPlayedAt) firstPlayedAt = play.playedAt;
    if (lastPlayedAt === null || play.playedAt > lastPlayedAt) lastPlayedAt = play.playedAt;
    if (typeof play.listenedMs === "number" && play.listenedMs >= 0 && play.durationMs > 0) {
      completionSum += Math.min(1, play.listenedMs / play.durationMs);
      completionCount++;
    }
  }

  return {
    plays,
    totalMs,
    completionRate: completionCount > 0 ? completionSum / completionCount : null,
    firstPlayedAt,
    lastPlayedAt,
  };
}

/** Detailed breakdown for a single artist across the supplied records. */
export function summarizeArtist(records: readonly ListeningRecord[], artistKey: string): ArtistSummary {
  const groups = new ArtistGroups(records);
  const needle = groups.of(artistKey)?.key;
  let canonicalName = artistKey.trim();
  let totalPlays = 0;
  let totalMs = 0;
  let firstPlayedAt: number | null = null;
  let lastPlayedAt: number | null = null;
  let completionSum = 0;
  let completionCount = 0;

  const tracks = new Map<string, TopTrackStat>();
  const months = new Map<string, { year: number; month: number; plays: number; ms: number }>();
  const days = new Map<number, { plays: number; ms: number }>();

  for (const play of records) {
    const group = groups.of(play.artist);
    if (!group || group.key !== needle) continue;
    if (totalPlays === 0) canonicalName = group.name;

    const ms = playedMs(play);
    totalPlays++;
    totalMs += ms;
    if (firstPlayedAt === null || play.playedAt < firstPlayedAt) firstPlayedAt = play.playedAt;
    if (lastPlayedAt === null || play.playedAt > lastPlayedAt) lastPlayedAt = play.playedAt;

    if (typeof play.listenedMs === "number" && play.listenedMs >= 0 && play.durationMs > 0) {
      completionSum += Math.min(1, play.listenedMs / play.durationMs);
      completionCount++;
    }

    const existing = tracks.get(play.trackId);
    if (existing) {
      existing.plays++;
      existing.ms += ms;
      existing.albumArt ||= play.albumArt;
      existing.album ||= play.album;
    } else {
      tracks.set(play.trackId, {
        trackId: play.trackId,
        name: play.name,
        artist: play.artist,
        ...(play.album?.trim() && { album: play.album.trim() }),
        albumArt: play.albumArt,
        durationMs: play.durationMs,
        plays: 1,
        ms,
      });
    }

    const date = new Date(play.playedAt);
    const y = date.getFullYear();
    const m = date.getMonth();
    const monthKey = `${y}-${String(m + 1).padStart(2, "0")}`;
    const mb = months.get(monthKey);
    if (mb) {
      mb.plays++;
      mb.ms += ms;
    } else {
      months.set(monthKey, { year: y, month: m, plays: 1, ms });
    }

    const day = dayOf(date);
    const db = days.get(day);
    if (db) {
      db.plays++;
      db.ms += ms;
    } else {
      days.set(day, { plays: 1, ms });
    }
  }

  const byMonth = [...months.entries()]
    .sort((a, b) => a[0].localeCompare(b[0]))
    .map(([month, data]) => ({
      month,
      label: new Date(data.year, data.month, 1).toLocaleDateString(undefined, { month: "short", year: "2-digit" }),
      plays: data.plays,
      minutes: Math.round(data.ms / 60_000),
    }));

  const byDay: DailyActivity[] = [...days.entries()]
    .sort((a, b) => a[0] - b[0])
    .map(([day, data]) => ({ day, plays: data.plays, minutes: Math.round(data.ms / 60_000) }));

  return {
    artist: canonicalName,
    totalPlays,
    totalMs,
    totalMinutes: Math.round(totalMs / 60_000),
    uniqueTracks: tracks.size,
    firstPlayedAt,
    lastPlayedAt,
    completionRate: completionCount > 0 ? completionSum / completionCount : null,
    topTracks: [...tracks.values()].sort((a, b) => b.plays - a.plays || b.ms - a.ms),
    byMonth,
    byDay,
  };
}
