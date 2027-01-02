import { ArtistGroups } from "@/lib/history/groups";
import { dayOf, startOfDay } from "@/lib/history/statsRange";
import { type ListeningRecord, playedMs } from "@/lib/history/types";
import type { TopArtist, TopSong } from "@/lib/history/yearReview";

export interface WeekRecap {
  /** The Monday it began, as a day number. */
  monday: number;
  totalMs: number;
  plays: number;
  songs: number;
  /** Listening on each day, Monday first. */
  byDay: number[];
  topSongs: TopSong[];
  topArtist: TopArtist | null;
  /** A song that was played for the first time that week, and more than once. */
  newFind: TopSong | null;
  /** Listening in the week before, or null when Glint wasn't used yet. */
  beforeMs: number | null;
}

/** Fewer plays than this don't make a week worth looking back at. */
const MIN_PLAYS = 5;
/** Before this, every song would look new. */
const KNOWN_DAYS = 14;
/** Home shows it from Monday to Thursday. */
const HOME_DAYS = 4;

/** Day 0 was a Thursday. */
export const mondayOf = (day: number) => day - ((((day + 3) % 7) + 7) % 7);

export const lastFullWeek = (today: number) => mondayOf(today) - 7;

/** Whether the week just ended, so Home shows its recap. */
export const isRecapTime = (today: number) => today - mondayOf(today) < HOME_DAYS;

const most = <T extends { plays: number; ms: number }>(items: Iterable<T>) => [...items].sort((a, b) => b.plays - a.plays || b.ms - a.ms);

/** Looks back at the week that began on a Monday, in the person's own time zone. Null when there's too little to tell. */
export function recapWeek(history: readonly ListeningRecord[], monday: number): WeekRecap | null {
  const from = startOfDay(monday);
  const to = startOfDay(monday + 7);
  const before = startOfDay(monday - 7);
  const songs = new Map<string, TopSong>();
  const artists = new Map<string, TopArtist>();
  const groups = new ArtistGroups(history);
  const heardBefore = new Set<string>();
  const byDay = [0, 0, 0, 0, 0, 0, 0];
  let oldest = Infinity;
  let totalMs = 0;
  let beforeMs = 0;
  let plays = 0;

  for (const play of history) {
    const { playedAt } = play;
    oldest = Math.min(oldest, playedAt);
    if (playedAt >= to) continue;
    const ms = playedMs(play);
    const key = `${play.name}\n${play.artist}`.toLowerCase();
    if (playedAt < from) {
      heardBefore.add(key);
      if (playedAt >= before) beforeMs += ms;
      continue;
    }
    plays++;
    totalMs += ms;
    byDay[dayOf(new Date(playedAt)) - monday] += ms;
    const song = songs.get(key);
    if (song) {
      song.plays++;
      song.ms += ms;
      song.albumArt ??= play.albumArt;
    } else songs.set(key, { name: play.name, artist: play.artist, albumArt: play.albumArt, plays: 1, ms });
    const group = groups.of(play.artist);
    if (group) {
      const artist = artists.get(group.key);
      if (artist) {
        artist.plays++;
        artist.ms += ms;
      } else artists.set(group.key, { name: group.name, plays: 1, ms });
    }
  }
  if (plays < MIN_PLAYS) return null;

  const knowsOld = oldest < startOfDay(monday - KNOWN_DAYS);
  const fresh = knowsOld ? most([...songs].filter(([key, s]) => s.plays >= 2 && !heardBefore.has(key)).map(([, s]) => s)) : [];
  return {
    monday, totalMs, plays, byDay,
    songs: songs.size,
    topSongs: most(songs.values()).slice(0, 5),
    topArtist: most(artists.values())[0] ?? null,
    newFind: fresh[0] ?? null,
    beforeMs: oldest < before + 86_400_000 ? beforeMs : null,
  };
}

/** The days it covers, such as "December 14 – 20". */
export function weekLabel(monday: number): string {
  const [from, to] = [new Date(startOfDay(monday)), new Date(startOfDay(monday + 6))];
  const month = (d: Date) => d.toLocaleDateString(undefined, { month: "long", day: "numeric" });
  // Not every webview can write ranges in the person's own language
  const format = new Intl.DateTimeFormat(undefined, { month: "long", day: "numeric" }) as Intl.DateTimeFormat & { formatRange?: (a: Date, b: Date) => string };
  return format.formatRange?.(from, to) ?? `${month(from)} – ${month(to)}`;
}

const minutes = (ms: number) => Math.round(ms / 60_000);

/** "2 h 10 min" */
export function shortLength(ms: number): string {
  const total = minutes(ms);
  if (total < 60) return `${total} min`;
  return total % 60 ? `${Math.floor(total / 60).toLocaleString()} h ${total % 60} min` : `${(total / 60).toLocaleString()} h`;
}

/** How the week compares with the one before. Null when that isn't known. */
export function compareWeeks({ totalMs, beforeMs }: WeekRecap): string | null {
  if (beforeMs === null) return null;
  if (beforeMs === 0) return "The week before was quiet";
  const apart = minutes(totalMs) - minutes(beforeMs);
  if (Math.abs(apart) < 10) return "About as much as the week before";
  return `${shortLength(Math.abs(apart) * 60_000)} ${apart > 0 ? "more" : "less"} than the week before`;
}

export const weekdayName = (index: number, style: "long" | "narrow" = "long") =>
  // The 5th of January 2026 was a Monday
  new Date(2026, 0, 5 + index).toLocaleDateString(undefined, { weekday: style });

/** Says what the card shows, for people who can't see the picture. */
export function describeRecap(r: WeekRecap): string {
  const best = r.byDay.indexOf(Math.max(...r.byDay));
  return [
    `${weekLabel(r.monday)}: ${shortLength(r.totalMs)} of music, ${r.plays} plays.`,
    compareWeeks(r) && `${compareWeeks(r)}.`,
    r.topSongs[0] && `Top song: ${r.topSongs[0].name}${r.topSongs[0].artist ? ` by ${r.topSongs[0].artist}` : ""}.`,
    r.topArtist && `Top artist: ${r.topArtist.name}.`,
    r.newFind && `New find: ${r.newFind.name}${r.newFind.artist ? ` by ${r.newFind.artist}` : ""}.`,
    `Most music on ${weekdayName(best)}.`,
  ].filter(Boolean).join(" ");
}
