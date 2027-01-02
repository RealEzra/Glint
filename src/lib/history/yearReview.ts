import { ArtistGroups } from "@/lib/history/groups";
import { type ListeningRecord, localDayKey, playedMs } from "@/lib/history/types";

export interface TopSong {
  name: string;
  artist: string;
  albumArt?: string;
  plays: number;
  ms: number;
}

export interface TopArtist {
  name: string;
  plays: number;
  ms: number;
}

export interface YearReview {
  year: number;
  /** True for the current year, which can still change. */
  soFar: boolean;
  totalMs: number;
  plays: number;
  songs: number;
  artists: number;
  days: number;
  topSongs: TopSong[];
  topArtists: TopArtist[];
  /** Plays in each month, January first. */
  byMonth: number[];
  busiestMonth: number;
  busiestHour: number;
  busiestDay: { date: Date; plays: number } | null;
  /** The most days in a row with a play. */
  streak: number;
}

export type CardId = "overview" | "artists" | "songs" | "habits";

const TOP = 5;

/** Years with plays in the person's own time zone, newest first. */
export function yearsPlayed(history: readonly ListeningRecord[]): number[] {
  const years = new Set<number>();
  for (const play of history) years.add(new Date(play.playedAt).getFullYear());
  return [...years].filter((y) => !Number.isNaN(y)).sort((a, b) => b - a);
}

const byPlays = (a: { plays: number; ms: number }, b: { plays: number; ms: number }) => b.plays - a.plays || b.ms - a.ms;

/** The place of the largest number. The first one wins a tie. */
const peak = (counts: number[]) => counts.indexOf(Math.max(...counts));

export function reviewYear(history: readonly ListeningRecord[], year: number, now = new Date()): YearReview {
  const from = new Date(year, 0, 1).getTime();
  const to = new Date(year + 1, 0, 1).getTime();
  const songs = new Map<string, TopSong>();
  const artists = new Map<string, TopArtist>();
  const groups = new ArtistGroups(history);
  const days = new Map<string, { date: Date; plays: number }>();
  const byMonth = new Array<number>(12).fill(0);
  const byHour = new Array<number>(24).fill(0);
  let totalMs = 0;
  let plays = 0;

  for (const play of history) {
    if (!(play.playedAt >= from && play.playedAt < to)) continue;
    const ms = playedMs(play);
    plays++;
    totalMs += ms;

    const song = songs.get(play.trackId);
    if (song) {
      song.plays++;
      song.ms += ms;
      song.albumArt ??= play.albumArt;
    } else {
      songs.set(play.trackId, { name: play.name, artist: play.artist, albumArt: play.albumArt, plays: 1, ms });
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

    const date = new Date(play.playedAt);
    byMonth[date.getMonth()]++;
    byHour[date.getHours()]++;
    const key = localDayKey(date);
    const day = days.get(key);
    if (day) day.plays++;
    else days.set(key, { date, plays: 1 });
  }

  const inOrder = [...days.values()].sort((a, b) => a.date.getTime() - b.date.getTime());
  let busiestDay: YearReview["busiestDay"] = null;
  let streak = 0;
  let run = 0;
  let last = NaN;
  for (const day of inOrder) {
    if (!busiestDay || day.plays > busiestDay.plays) busiestDay = day;
    // Counted in UTC, where every day is 24 hours long
    const number = Date.UTC(day.date.getFullYear(), day.date.getMonth(), day.date.getDate()) / 86_400_000;
    run = number === last + 1 ? run + 1 : 1;
    last = number;
    streak = Math.max(streak, run);
  }

  return {
    year,
    soFar: year === now.getFullYear(),
    totalMs,
    plays,
    songs: songs.size,
    artists: artists.size,
    days: days.size,
    topSongs: [...songs.values()].sort(byPlays).slice(0, TOP),
    topArtists: [...artists.values()].sort(byPlays).slice(0, TOP),
    byMonth,
    busiestMonth: peak(byMonth),
    busiestHour: peak(byHour),
    busiestDay,
    streak,
  };
}

/** The cards that have something to show. */
export function cardsFor(review: YearReview): CardId[] {
  if (review.plays === 0) return [];
  return review.topArtists.length > 0 ? ["overview", "artists", "songs", "habits"] : ["overview", "songs", "habits"];
}

export const count = (n: number, one: string, many = `${one}s`) => `${n.toLocaleString()} ${n === 1 ? one : many}`;

/** Listening time as a big number and the words under it. Rounded the same way as Stats. */
export function timeWords(ms: number): { big: string; rest: string } {
  const minutes = Math.round(ms / 60_000);
  if (minutes < 1) return { big: "<1", rest: "minute of music" };
  if (minutes < 60) return { big: String(minutes), rest: `${minutes === 1 ? "minute" : "minutes"} of music` };
  const hours = Math.floor(minutes / 60);
  const left = minutes % 60;
  return {
    big: hours.toLocaleString(),
    rest: `${hours === 1 ? "hour" : "hours"}${left > 0 ? ` and ${count(left, "minute")}` : ""} of music`,
  };
}

export const yearLabel = (r: YearReview) => (r.soFar ? `${r.year} so far` : String(r.year));

export const monthName = (month: number, style: "long" | "narrow" = "long") =>
  new Date(2026, month, 1).toLocaleDateString(undefined, { month: style });

export const dayName = (date: Date) => date.toLocaleDateString(undefined, { month: "long", day: "numeric" });

export const streakWords = (days: number) => (days === 1 ? "1 day" : `${days.toLocaleString()} days in a row`);

/** Says what a card shows, for people who can't see the picture. */
export function describeCard(card: CardId, r: YearReview, hour: (h: number) => string): string {
  const title = yearLabel(r);
  switch (card) {
    case "overview": {
      const time = timeWords(r.totalMs);
      return `${title}: ${time.big === "<1" ? "less than 1" : time.big} ${time.rest}, ${count(r.plays, "play")}, ${count(r.songs, "song")}, ${count(r.artists, "artist")}, music on ${count(r.days, "day")}.`;
    }
    case "artists":
      return `Top artists of ${title}: ${r.topArtists.map((a, i) => `${i + 1}. ${a.name}, ${count(a.plays, "play")}`).join("; ")}.`;
    case "songs":
      return `Top songs of ${title}: ${r.topSongs.map((s, i) => `${i + 1}. ${s.name}${s.artist ? ` by ${s.artist}` : ""}, ${count(s.plays, "play")}`).join("; ")}.`;
    case "habits":
      return `${title}: busiest month ${monthName(r.busiestMonth)}, ${count(r.byMonth[r.busiestMonth], "play")}. ${
        r.busiestDay ? `Busiest day ${dayName(r.busiestDay.date)}, ${count(r.busiestDay.plays, "play")}. ` : ""
      }Favorite time around ${hour(r.busiestHour)}. Longest streak ${streakWords(r.streak)}.`;
  }
}
