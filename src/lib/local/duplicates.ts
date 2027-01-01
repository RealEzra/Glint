import { artistNames, songTitle } from "@/lib/jam/match";
import { compareText } from "@/lib/local/libraryIndex";
import type { LocalTrack } from "@/lib/local/types";

/** Copies from different places are a little longer or shorter. More than this is usually another version. */
const LENGTH_MS = 5000;
/** Without an artist there's only a title such as "Track 1", so the length has to say more. */
const UNKNOWN_LENGTH_MS = 1000;
/** Works this long before it lets the page draw. */
const WORK_MS = 12;

/** Files of the same recording, the largest first, since that's usually the best one. */
export interface SongCopies {
  key: string;
  copies: LocalTrack[];
}

/** Hiding a copy makes a new list of the same songs, and then nothing has to be worked out again. */
const titles = new WeakMap<LocalTrack, string>();
function titleOf(track: LocalTrack): string {
  let title = titles.get(track);
  if (title === undefined) titles.set(track, (title = songTitle(track.title)));
  return title;
}

interface Cluster {
  /** The length of its shortest song. 0 while no length is known. */
  from: number;
  tracks: LocalTrack[];
}

/** Splits songs with the same title into recordings. */
function sameRecording(songs: LocalTrack[]): LocalTrack[][] {
  const clusters: Cluster[] = [];
  const byArtist = new Map<string, Cluster[]>();
  // From short to long, and always in the same order, so the groups don't depend on how the library is sorted
  const sorted = [...songs].sort((a, b) => a.durationMs - b.durationMs || (a.path < b.path ? -1 : 1));
  for (const track of sorted) {
    const names = artistNames(track.artist);
    const slack = names.length > 0 ? LENGTH_MS : UNKNOWN_LENGTH_MS;
    if (names.length === 0) names.push("");
    let home: Cluster | undefined;
    for (const name of names) {
      home ??= byArtist.get(name)?.slice().reverse().find((c) => c.from <= 0 || track.durationMs - c.from <= slack);
    }
    if (!home) clusters.push((home = { from: track.durationMs, tracks: [] }));
    else if (home.from <= 0) home.from = track.durationMs;
    home.tracks.push(track);
    for (const name of names) {
      const theirs = byArtist.get(name);
      if (!theirs) byArtist.set(name, [home]);
      else if (!theirs.includes(home)) theirs.push(home);
    }
  }
  return clusters.map((c) => c.tracks);
}

/**
 * Songs that are in the library more than once, by title. Takes breaks, so a huge library doesn't freeze the page.
 * Null when `signal` stopped it.
 */
export async function findCopies(tracks: readonly LocalTrack[], signal?: AbortSignal): Promise<SongCopies[] | null> {
  let since = performance.now();
  const rest = async () => {
    if (performance.now() - since > WORK_MS) {
      await new Promise((then) => setTimeout(then));
      since = performance.now();
    }
    return !signal?.aborted;
  };

  const byTitle = new Map<string, LocalTrack[]>();
  for (let i = 0; i < tracks.length; i++) {
    if (i % 200 === 0 && !(await rest())) return null;
    const title = titleOf(tracks[i]);
    if (!title) continue;
    const same = byTitle.get(title);
    if (same) same.push(tracks[i]);
    else byTitle.set(title, [tracks[i]]);
  }

  const found: SongCopies[] = [];
  let i = 0;
  for (const songs of byTitle.values()) {
    if (++i % 200 === 0 && !(await rest())) return null;
    if (songs.length < 2) continue;
    for (const copies of sameRecording(songs)) {
      if (copies.length < 2) continue;
      const key = copies.reduce((first, t) => (t.path < first ? t.path : first), copies[0].path);
      found.push({ key, copies: copies.sort((a, b) => (b.size ?? 0) - (a.size ?? 0) || compareText(a.path, b.path)) });
    }
  }
  return found.sort((a, b) => compareText(a.copies[0].title, b.copies[0].title) || (a.key < b.key ? -1 : 1));
}

/** "D:\Music\Album\" and "Song.flac". */
export function splitPath(path: string): [folder: string, file: string] {
  const at = Math.max(path.lastIndexOf("/"), path.lastIndexOf("\\")) + 1;
  return [path.slice(0, at), path.slice(at)];
}
