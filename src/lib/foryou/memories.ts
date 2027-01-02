import { seeded, shuffled } from "@/lib/foryou/random";
import { ArtistGroups } from "@/lib/history/groups";
import { startOfDay } from "@/lib/history/statsRange";
import type { ListeningRecord } from "@/lib/history/types";
import { normalizeText } from "@/lib/local/libraryIndex";

export type MemoryKind = "years-ago" | "month" | "first" | "rested" | "often" | "night";

/** Something true about the listening history. */
export interface Memory {
  kind: MemoryKind;
  title: string;
  text: string;
  song: Pick<ListeningRecord, "trackId" | "name" | "artist" | "albumArt" | "durationMs">;
}

interface Song {
  song: ListeningRecord;
  plays: number;
  first: number;
  last: number;
  /** Plays between 10 in the evening and 5 in the morning. */
  night: number;
  byMonth: Map<number, number>;
  playedToday: boolean;
  /** Whether its first play came from a file, such as one from Spotify. */
  imported: boolean;
}

const DAY_MS = 86_400_000;
/** The strongest few of each kind take turns. The rest aren't put into words, since that's slow for thousands of songs. */
const STRONGEST = 12;
const MAX_YEARS = 10;

const monthOf = (d: Date) => d.getFullYear() * 12 + d.getMonth();
const monthText = (month: number, thisMonth: number) => {
  const date = new Date(Math.floor(month / 12), month % 12, 1);
  return date.toLocaleDateString(undefined, thisMonth - month < 12 ? { month: "long" } : { month: "long", year: "numeric" });
};
const dayText = (ms: number, year: number) => {
  const date = new Date(ms);
  return date.toLocaleDateString(undefined, { month: "long", day: "numeric", ...(date.getFullYear() !== year && { year: "numeric" }) });
};
const times = (n: number) => (n === 1 ? "once" : n === 2 ? "twice" : `${n.toLocaleString()} times`);
const songKey = (p: ListeningRecord) => `${normalizeText(p.name)}\n${normalizeText(p.artist)}`;

/** Everything the history has to tell on one day, by kind. Each kind has a few, and anniversaries come first. */
export function findMemories(history: readonly ListeningRecord[], today: number): Memory[][] {
  const midnight = startOfDay(today);
  const now = new Date(midnight);
  const thisYear = now.getFullYear();
  const thisMonth = monthOf(now);
  const songs = new Map<string, Song>();
  const names = new Map<string, string>();
  /** Songs played on this date in earlier years, by how many years ago. */
  const onThisDay = new Map<number, Map<string, number>>();
  let oldest = Infinity;

  for (const play of history) {
    if (!play.name || !Number.isFinite(play.playedAt)) continue;
    // The same few songs come up over and over, so their names are only cleaned up once
    let key = names.get(play.trackId);
    if (key === undefined) names.set(play.trackId, (key = songKey(play)));
    let entry = songs.get(key);
    if (!entry) songs.set(key, (entry = { song: play, plays: 0, first: Infinity, last: 0, night: 0, byMonth: new Map(), playedToday: false, imported: false }));
    if (play.playedAt >= midnight) {
      entry.playedToday = true;
      continue;
    }
    oldest = Math.min(oldest, play.playedAt);
    const date = new Date(play.playedAt);
    const year = date.getFullYear();
    const monthInYear = date.getMonth();
    const month = year * 12 + monthInYear;
    const hour = date.getHours();
    entry.plays++;
    if (play.playedAt < entry.first) [entry.first, entry.imported] = [play.playedAt, play.importId !== undefined];
    entry.last = Math.max(entry.last, play.playedAt);
    if (hour >= 22 || hour < 5) entry.night++;
    entry.byMonth.set(month, (entry.byMonth.get(month) ?? 0) + 1);
    if (play.albumArt && !entry.song.albumArt) entry.song = play;
    const years = thisYear - year;
    if (years >= 1 && years <= MAX_YEARS && monthInYear === now.getMonth() && date.getDate() === now.getDate()) {
      const day = onThisDay.get(years) ?? new Map<string, number>();
      day.set(key, (day.get(key) ?? 0) + 1);
      onThisDay.set(years, day);
    }
  }

  const random = seeded(today);
  const found: Memory[][] = [];
  const add = (kind: MemoryKind, list: { entry: Song; title: string; text: string }[]) => {
    // Each day looks different
    const kept = shuffled(list.slice(0, STRONGEST), random);
    found.push(kept.map(({ entry: { song }, title, text }) => ({
      kind, title, text,
      song: { trackId: song.trackId, name: song.name, artist: song.artist, albumArt: song.albumArt, durationMs: song.durationMs },
    })));
  };
  const all = [...songs.values()].filter((s) => s.plays > 0);

  const anniversaries = [...onThisDay].sort(([a], [b]) => a - b).flatMap(([years, day]) => {
    const [top] = [...day].sort((a, b) => b[1] - a[1]);
    return [{
      entry: songs.get(top[0])!,
      title: years === 1 ? "A year ago today" : `${years} years ago today`,
      text: `You played this ${top[1] === 1 ? "that day" : `${times(top[1])} that day`}.`,
    }];
  });
  add("years-ago", anniversaries);

  const months = new Map<number, { entry: Song; plays: number; tied?: boolean }>();
  for (const entry of all) {
    for (const [month, plays] of entry.byMonth) {
      if (month >= thisMonth - 1 || plays < 5) continue;
      const top = months.get(month);
      if (!top || plays > top.plays) months.set(month, { entry, plays });
      else if (plays === top.plays) top.tied = true;
    }
  }
  add("month", [...months].filter(([, m]) => !m.tied).slice(0, STRONGEST).map(([month, { entry, plays }]) => ({
    entry,
    title: `Your song of ${monthText(month, thisMonth)}`,
    text: `You played it ${times(plays)} that month, more than anything else.`,
  })));

  const groups = new ArtistGroups(history);
  const byArtist = new Map<string, { name: string; plays: number; first: Song }>();
  for (const entry of all) {
    const group = groups.of(entry.song.artist);
    if (!group || /^unknown artist$/i.test(group.name)) continue;
    const key = normalizeText(group.name);
    const artist = byArtist.get(key);
    if (!artist) byArtist.set(key, { name: group.name, plays: entry.plays, first: entry });
    else {
      artist.plays += entry.plays;
      if (entry.first < artist.first.first) artist.first = entry;
    }
  }
  add("first", [...byArtist.values()]
    // An artist from the very first days may be much older than the history
    .filter(({ plays, first }) => plays >= 10 && first.first > oldest + 14 * DAY_MS && first.first < midnight - 45 * DAY_MS)
    .sort((a, b) => b.plays - a.plays)
    .slice(0, STRONGEST)
    .map(({ name, plays, first }) => ({
      entry: first,
      title: `How ${name} began`,
      text: `This was the first song by them you played${first.imported ? "" : " in Glint"}, on ${dayText(first.first, thisYear)}. ${(plays - 1).toLocaleString()} more plays have followed.`,
    })));

  add("rested", all
    .filter((s) => s.plays >= 6 && s.last < midnight - 60 * DAY_MS)
    .sort((a, b) => b.plays - a.plays)
    .slice(0, STRONGEST)
    .map((entry) => {
      const months = Math.floor((midnight - entry.last) / DAY_MS / 30.5);
      const ago = months < 12 ? `${Math.max(1, months)} month${months > 1 ? "s" : ""}` : months < 24 ? "a year" : `${Math.floor(months / 12)} years`;
      return entry.playedToday
        ? { entry, title: "Welcome back", text: `Today you played this again, after more than ${ago}.` }
        : { entry, title: "Once a favorite", text: `You played this ${times(entry.plays)}, but not in the last ${ago.replace(/^(1|a) /, "")}.` };
    }));

  add("often", all
    .filter((s) => s.plays >= 10)
    .sort((a, b) => b.plays - a.plays)
    .slice(0, STRONGEST)
    .map((entry) => ({
      entry,
      title: "Never gets old",
      text: `You've played this ${times(entry.plays)} since ${dayText(entry.first, thisYear)}.`,
    })));

  add("night", all
    .filter((s) => s.night >= 6 && s.night / s.plays >= 0.7)
    .sort((a, b) => b.night - a.night)
    .slice(0, STRONGEST)
    .map((entry) => ({
      entry,
      title: "A song for the night",
      text: `${entry.night} of your ${entry.plays} plays were late at night.`,
    })));

  return found;
}

/**
 * A few memories for one day. They stay the same all day, because they only count plays from before it.
 * Returns fewer, or none, when the history has nothing to tell.
 */
export function memoriesFor(history: readonly ListeningRecord[], today: number, most = 4): Memory[] {
  const random = seeded(today + 1);
  // Anniversaries only come once a year, so they always go first
  const [first, ...others] = findMemories(history, today);
  const picked: Memory[] = [];
  const taken = new Set<string>();
  for (const list of [first, ...shuffled(others, random)]) {
    const memory = list.find((m) => !taken.has(m.song.artist));
    if (!memory || picked.length >= most) continue;
    taken.add(memory.song.artist);
    picked.push(memory);
  }
  return picked;
}
