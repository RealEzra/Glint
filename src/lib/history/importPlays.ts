import { compact, mainArtist } from "@/lib/songName";
import type { SpotifyHistory, SpotifyPlay } from "@/lib/history/spotifyHistory";
import type { ListeningRecord } from "@/lib/history/types";
import type { LocalTrack } from "@/lib/local/types";

export interface ImportPlan {
  /** What would be added, oldest first. */
  plays: ListeningRecord[];
  /** Glint already had these. */
  known: number;
  /** From private sessions, and left out. */
  hidden: number;
}

/** Both ends of one play, as far as the clocks of two apps agree. */
const TIGHT_MS = 15_000;
/** A pause makes the end later than Glint can tell from how long it listened. */
const PAUSE_MS = 30 * 60_000;
/** Some work takes a while with 200,000 plays, so the app gets a turn in between. */
const SLICE = 4000;
const rest = () => new Promise((done) => setTimeout(done));

const titles = new Map<string, string>();
/** Songs repeat a lot, and comparing names is slow. */
function plain(name: string): string {
  let short = titles.get(name);
  if (short === undefined) titles.set(name, (short = compact(name)));
  return short;
}
const songKey = (name: string, artist: string) => `${plain(name)}|${plain(mainArtist(artist))}`;

/** The first one that ended at `time` or later. */
function firstFrom(plays: SpotifyPlay[], time: number): number {
  let low = 0;
  let high = plays.length;
  while (low < high) {
    const middle = (low + high) >> 1;
    if (plays[middle].endedAt < time) low = middle + 1;
    else high = middle;
  }
  return low;
}

const heardMs = (p: ListeningRecord) => p.listenedMs ?? p.durationMs;

/** The plays that Glint saw too, or that were imported before. Each of Glint's stands for one of Spotify's. */
async function findKnown(plays: SpotifyPlay[], history: readonly ListeningRecord[]): Promise<Set<SpotifyPlay>> {
  const byTitle = new Map<string, SpotifyPlay[]>();
  for (const [i, play] of plays.entries()) {
    if (i % SLICE === 0) await rest();
    const same = byTitle.get(plain(play.name));
    if (same) same.push(play);
    else byTitle.set(plain(play.name), [play]);
  }
  const known = new Set<SpotifyPlay>();
  // Songs from Glint's own library weren't played in Spotify
  const open = history.filter((p) => p.source !== "Local Files");
  const nearest = (ours: ListeningRecord, before: number, after: number): SpotifyPlay | null => {
    const same = byTitle.get(plain(ours.name));
    if (!same) return null;
    const end = ours.playedAt + heardMs(ours);
    let best: SpotifyPlay | null = null;
    for (let i = firstFrom(same, end - before); i < same.length && same[i].endedAt <= end + after; i++) {
      const play = same[i];
      if (known.has(play)) continue;
      const apart = Math.abs(play.endedAt - end);
      // Many songs are called "Intro". Spotify only names the album's artist, so at the very same moment the title is enough.
      if (apart > TIGHT_MS && songKey(play.name, play.artist) !== songKey(ours.name, ours.artist)) continue;
      if (!best || apart < Math.abs(best.endedAt - end)) best = play;
    }
    return best;
  };
  const unsure: ListeningRecord[] = [];
  for (const [i, ours] of open.entries()) {
    if (i % SLICE === 0) await rest();
    const match = nearest(ours, TIGHT_MS, TIGHT_MS);
    if (match) known.add(match);
    else unsure.push(ours);
  }
  for (const [i, ours] of unsure.entries()) {
    if (i % SLICE === 0) await rest();
    const match = nearest(ours, 2 * 60_000, PAUSE_MS);
    if (match) known.add(match);
  }
  // Spotify can split one play in two, for example when it moves to another speaker
  for (const [i, ours] of open.entries()) {
    if (i % SLICE === 0) await rest();
    const from = ours.playedAt - TIGHT_MS;
    const to = ours.playedAt + heardMs(ours) + TIGHT_MS;
    const same = byTitle.get(plain(ours.name)) ?? [];
    for (let j = firstFrom(same, from); j < same.length && same[j].endedAt <= to; j++) if (same[j].endedAt - same[j].listenedMs >= from) known.add(same[j]);
  }
  return known;
}

interface KnownSong {
  trackId: string;
  name: string;
  artist: string;
  durationMs: number;
}

/** Spotify doesn't say how long a song is. The length that whole plays agree on most is right. */
async function songLengths(plays: SpotifyPlay[]): Promise<Map<string, number>> {
  const counts = new Map<string, Map<number, number>>();
  for (const [i, { name, artist, listenedMs, whole }] of plays.entries()) {
    if (i % SLICE === 0) await rest();
    if (!whole) continue;
    const key = songKey(name, artist);
    const lengths = counts.get(key) ?? new Map<number, number>();
    counts.set(key, lengths.set(listenedMs, (lengths.get(listenedMs) ?? 0) + 1));
  }
  return new Map([...counts].map(([key, lengths]) => [key, [...lengths].sort((a, b) => b[1] - a[1] || b[0] - a[0])[0][0]]));
}

/** Works out what an import would add. Nothing is saved yet. */
export async function planImport(
  { plays }: SpotifyHistory,
  history: readonly ListeningRecord[],
  library: readonly LocalTrack[],
  { withHidden, importId }: { withHidden: boolean; importId: number }
): Promise<ImportPlan> {
  const known = await findKnown(plays, history);

  // The same song goes by the name Glint already has for it, so Stats doesn't list it twice
  const songs = new Map<string, KnownSong>();
  for (const [i, { trackId, name, artist, durationMs }] of history.entries()) {
    if (i % SLICE === 0) await rest();
    const key = songKey(name, artist);
    if (!songs.get(key)?.durationMs) songs.set(key, { trackId, name, artist, durationMs });
  }
  const lengths = await songLengths(plays);
  const inLibrary = new Map<string, number>();
  for (const [i, t] of library.entries()) {
    if (i % SLICE === 0) await rest();
    inLibrary.set(songKey(t.title, t.artist), t.durationMs);
  }

  const taken = new Set(history.map((p) => p.playedAt));
  const added: ListeningRecord[] = [];
  let hidden = 0;
  for (const [i, play] of plays.entries()) {
    if (i % SLICE === 0) await rest();
    if (known.has(play)) continue;
    if (play.hidden && !withHidden) {
      hidden++;
      continue;
    }
    const key = songKey(play.name, play.artist);
    const song = songs.get(key);
    const name = song?.name ?? play.name;
    const artist = song?.artist ?? play.artist;
    // The time is its key in the database
    let playedAt = play.endedAt - play.listenedMs;
    while (taken.has(playedAt)) playedAt++;
    taken.add(playedAt);
    added.push({
      trackId: song?.trackId ?? `${name.toLowerCase()}::${artist.toLowerCase()}`,
      name,
      artist,
      ...(play.album && { album: play.album }),
      source: "Spotify",
      durationMs: song?.durationMs || lengths.get(key) || inLibrary.get(key) || 0,
      listenedMs: play.listenedMs,
      playedAt,
      importId,
    });
  }
  titles.clear();
  added.sort((a, b) => a.playedAt - b.playedAt);
  return { plays: added, known: known.size, hidden };
}

/** How many plays each year has, oldest first. */
export function playsPerYear(plays: readonly ListeningRecord[]): { year: number; plays: number }[] {
  const years = new Map<number, number>();
  for (const { playedAt } of plays) {
    const year = new Date(playedAt).getFullYear();
    years.set(year, (years.get(year) ?? 0) + 1);
  }
  return [...years].map(([year, count]) => ({ year, plays: count })).sort((a, b) => a.year - b.year);
}

export interface PastImport {
  id: number;
  plays: number;
  first: number;
  last: number;
}

/** Every import that still has plays, newest first. */
export function pastImports(history: Iterable<ListeningRecord>): PastImport[] {
  const imports = new Map<number, PastImport>();
  for (const { importId, playedAt } of history) {
    if (!importId) continue;
    const found = imports.get(importId);
    if (!found) imports.set(importId, { id: importId, plays: 1, first: playedAt, last: playedAt });
    else {
      found.plays++;
      found.first = Math.min(found.first, playedAt);
      found.last = Math.max(found.last, playedAt);
    }
  }
  return [...imports.values()].sort((a, b) => b.id - a.id);
}
