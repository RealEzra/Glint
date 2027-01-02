import { firstSample, knowsLongAgo, unplayedAlbums } from "@/lib/foryou/crates";
import { findMemories, type MemoryKind } from "@/lib/foryou/memories";
import { seeded, shuffled } from "@/lib/foryou/random";
import type { DjSong } from "@/lib/foryou/smartDj";
import { dayOf, startOfDay } from "@/lib/history/statsRange";
import type { ListeningRecord } from "@/lib/history/types";
import { filedArtist } from "@/lib/local/libraryIndex";
import type { LocalTrack } from "@/lib/local/types";

/** An hour made from someone's own history: songs with a reason, which the player shows while they're on. */

export type RadioKind = MemoryKind | "week" | "lately" | "album" | "new" | "unheard" | "calm";

export interface RadioSong {
  kind: RadioKind;
  song: DjSong;
  title: string;
  text: string;
}

export type RadioIdeas = Map<RadioKind, RadioSong[]>;

const DAY_MS = 86_400_000;
const HOUR_MS = 3_600_000;
/** Lengths that streams and damaged files don't tell. */
const USUAL_MS = 210_000;
/** How much more than an hour the last songs may take. */
const OVER_MS = 90_000;
const SHORTEST_MS = HOUR_MS * 0.5;
const MAX_YEARS = 10;
/** The strongest of each kind, so that swapping has somewhere to go. */
const STRONGEST = 24;
/** Nobody comes up again within this many songs. */
const ARTIST_REST = 3;
/** Something known to open with, then old, new and forgotten in turns. Goes around again until the hour is full. */
const ORDER: readonly RadioKind[] = ["often", "week", "album", "lately", "years-ago", "rested", "new", "month", "unheard", "first", "night"];
/** These only look back, so at least a few of them make it more than a shuffled library. */
const LOOKS_BACK = new Set<RadioKind>(["often", "week", "lately", "years-ago", "rested", "month", "first", "night"]);
const CALM_SONGS = 2;

const times = (n: number) => (n === 1 ? "once" : n === 2 ? "twice" : `${n.toLocaleString()} times`);
const lengthOf = ({ track }: DjSong) => track.durationMs || USUAL_MS;
const weekDistance = (ms: number, then: number) => Math.abs(ms - then) <= 3.5 * DAY_MS;

/** Everything that could be said about the library's songs today. `find` gives the library's copy of a played song. */
export function radioIdeas(songs: readonly DjSong[], history: readonly ListeningRecord[], now: number, find: (play: Pick<ListeningRecord, "name" | "artist" | "durationMs">) => LocalTrack | null): RadioIdeas {
  const day = dayOf(new Date(now));
  const byPath = new Map(songs.map((s) => [s.track.path, s]));
  const copyOf = (play: Parameters<typeof find>[0]) => {
    const track = find(play);
    return (track && !track.missing && byPath.get(track.path)) || null;
  };
  const ideas: RadioIdeas = new Map();
  const add = (kind: RadioKind, list: RadioSong[]) => {
    const kept = [...(ideas.get(kind) ?? []), ...list.slice(0, STRONGEST)];
    if (kept.length > 0) ideas.set(kind, kept);
  };

  for (const memory of findMemories(history, day).flat()) {
    const song = copyOf(memory.song);
    if (song) add(memory.kind, [{ kind: memory.kind, song, title: memory.title, text: memory.text }]);
  }

  const countIn = (fits: (play: ListeningRecord) => boolean) => {
    const counts = new Map<DjSong, number>();
    for (const play of history) {
      const song = fits(play) ? copyOf(play) : null;
      if (song) counts.set(song, (counts.get(song) ?? 0) + 1);
    }
    return [...counts].sort((a, b) => b[1] - a[1]);
  };
  for (let years = 1; years <= MAX_YEARS; years++) {
    const then = new Date(startOfDay(day));
    then.setFullYear(then.getFullYear() - years);
    add("week", countIn((p) => weekDistance(p.playedAt, then.getTime() + DAY_MS / 2)).map(([song, plays]) => ({
      kind: "week", song,
      title: years === 1 ? "A year ago this week" : `${years} years ago this week`,
      text: `You played it ${times(plays)} that week.`,
    })));
  }
  add("lately", countIn((p) => p.playedAt > now - 14 * DAY_MS).filter(([, plays]) => plays >= 3).map(([song, plays]) => ({
    kind: "lately", song, title: "On repeat right now", text: `You played it ${times(plays)} in the last two weeks.`,
  })));

  if (knowsLongAgo(history, now)) {
    const tracks = songs.map((s) => s.track);
    add("album", unplayedAlbums(tracks, (t) => byPath.get(t.path)?.plays ?? 0, day).map((album) => ({
      kind: "album", song: byPath.get(album.tracks[firstSample(album)].path)!,
      title: "Never played until now", text: `“${album.title}” is in your library, and you haven't heard a song of it yet.`,
    })));
    const plays = new Map<string, number>();
    for (const s of songs) plays.set(s.artist, (plays.get(s.artist) ?? 0) + s.plays);
    add("unheard", songs
      .filter((s) => s.plays === 0 && s.artist && (plays.get(s.artist) ?? 0) >= 10)
      .sort((a, b) => plays.get(b.artist)! - plays.get(a.artist)! || (a.name < b.name ? -1 : 1))
      // One by each, or the favorite artist would have all of them
      .filter((s, i, all) => all.findIndex((o) => o.artist === s.artist) === i)
      .map((song) => ({
        kind: "unheard", song, title: "The one you missed", text: `You've played ${filedArtist(song.track)} ${times(plays.get(song.artist)!)}, but never this song.`,
      })));
  }
  add("new", songs
    .filter(({ track, plays }) => plays < 2 && (track.addedAt ?? 0) * 1000 > now - 45 * DAY_MS)
    .sort((a, b) => b.track.addedAt! - a.track.addedAt!)
    .map((song) => ({
      kind: "new", song, title: "New in your library",
      text: `Added on ${new Date(song.track.addedAt! * 1000).toLocaleDateString(undefined, { month: "long", day: "numeric" })}${song.plays === 0 ? ", and not played yet" : ""}.`,
    })));
  add("calm", songs
    .filter((s) => s.energyKnown && s.energy <= 0.3)
    .sort((a, b) => b.plays - a.plays || a.energy - b.energy)
    .map((song) => ({ kind: "calm", song, title: "Winding down", text: "One of the calmer songs you have." })));
  return ideas;
}

const isFree = (idea: RadioSong, around: readonly RadioSong[], all: readonly RadioSong[]) =>
  !all.some((o) => o.song.name === idea.song.name) && !around.some((o) => o.song.artist && o.song.artist === idea.song.artist);

/** About an hour. Null when the history has too little to say for it. */
export function planHour(ideas: RadioIdeas, seed: number): RadioSong[] | null {
  const random = seeded(seed);
  // The strongest come first more often, but not always
  const lists = new Map([...ideas].map(([kind, list]) => [kind, [...shuffled(list.slice(0, 8), random), ...shuffled(list.slice(8), random)]]));
  const end: RadioSong[] = [];
  for (const idea of lists.get("calm") ?? []) if (end.length < CALM_SONGS && isFree(idea, end, end)) end.push(idea);
  // The calmest is the last
  end.sort((a, b) => b.song.energy - a.song.energy);

  const hour: RadioSong[] = [];
  let left = HOUR_MS - end.reduce((sum, { song }) => sum + lengthOf(song), 0);
  for (let found = true; found && left > OVER_MS; ) {
    found = false;
    for (const kind of ORDER) {
      if (left <= OVER_MS) break;
      const idea = lists.get(kind)?.find((i) => lengthOf(i.song) <= left + OVER_MS && isFree(i, hour.slice(-ARTIST_REST), [...hour, ...end]));
      if (!idea) continue;
      found = true;
      hour.push(idea);
      left -= lengthOf(idea.song);
    }
  }
  const all = [...hour, ...end];
  const long = all.reduce((sum, { song }) => sum + lengthOf(song), 0);
  if (long < SHORTEST_MS || hour.filter((i) => LOOKS_BACK.has(i.kind)).length < 3) return null;
  return all.map((idea, i) => (idea.kind === "calm" && i === all.length - 1 ? { ...idea, title: "The last song", text: "A calm one, so the hour ends quietly." } : idea));
}

/** Another song for one place: of the same kind, or of any other when there's none left. Null when nothing else fits. */
export function swapRadioSong(hour: readonly RadioSong[], index: number, ideas: RadioIdeas, seed: number): RadioSong[] | null {
  const random = seeded(seed);
  const old = hour[index];
  const around = hour.slice(Math.max(0, index - ARTIST_REST), index + ARTIST_REST + 1).filter((i) => i !== old);
  const fits = (kind: RadioKind) => shuffled(ideas.get(kind) ?? [], random).find((i) => isFree(i, around, hour));
  // At the end it stays calm
  const next = fits(old.kind) ?? (old.kind === "calm" ? undefined : shuffled(ORDER, random).map(fits).find(Boolean));
  if (!next) return null;
  const last = old.kind === "calm" && index === hour.length - 1;
  return hour.map((i) => (i === old ? (last ? { ...next, title: old.title, text: old.text } : next) : i));
}

/** When each song begins, counted from the start. */
export function startTimes(hour: readonly RadioSong[]): number[] {
  let at = 0;
  return hour.map(({ song }) => {
    const from = at;
    at += lengthOf(song);
    return from;
  });
}
