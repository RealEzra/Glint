/** What Glint found out by listening to songs. Kept on this device, never in the music files. */
import { albumLoudness, gainFor } from "@/lib/local/loudness";
import type { ReplayGain } from "@/lib/local/replayGain";
import type { LocalTrack } from "@/lib/local/types";

export interface Measured {
  bpm: number | null;
  /** How loud the song sounds. */
  lufs: number | null;
  /** How loud each part is, from 0 to 1, to draw the song. */
  bars: number[];
}

/** Without the picture, which only the playing song needs. */
interface Fact {
  path: string;
  /** Another length means the file is another recording now. */
  durationMs: number;
  bpm: number | null;
  lufs: number | null;
}

const DB_NAME = "glint_measured";
const FACTS = "facts";
const BARS = "bars";
/** Lengths come from different places, which round differently. */
const SAME_MS = 1500;

type Song = Pick<LocalTrack, "path" | "durationMs">;

const facts = new Map<string, Fact>();
/** Only here when the pictures can't be saved. */
const unsaved = new Map<string, number[]>();
let albums = new Map<string, number>();
let albumOf = new Map<string, string>();
let loading: Promise<void> | null = null;

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, 1);
    req.onupgradeneeded = () => {
      req.result.createObjectStore(FACTS, { keyPath: "path" });
      req.result.createObjectStore(BARS);
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

/** Runs one thing on the saved songs, or gives null when nothing can be saved here. */
async function withDb<T>(mode: IDBTransactionMode, work: (tx: IDBTransaction) => IDBRequest<T> | void): Promise<T | null> {
  try {
    const db = await openDb();
    try {
      return await new Promise((resolve, reject) => {
        const tx = db.transaction([FACTS, BARS], mode);
        const req = work(tx);
        tx.oncomplete = () => resolve(req ? req.result : null);
        tx.onerror = tx.onabort = () => reject(tx.error);
      });
    } finally {
      db.close();
    }
  } catch {
    return null;
  }
}

/** Has to be done before the library shows, so its songs have a tempo right away. */
export const loadMeasured = (): Promise<void> =>
  (loading ??= withDb("readonly", (tx) => tx.objectStore(FACTS).getAll() as IDBRequest<Fact[]>).then((saved) => saved?.forEach((fact) => facts.set(fact.path, fact))));

export function measuredOf(song: Song): Pick<Measured, "bpm" | "lufs"> | null {
  const fact = facts.get(song.path);
  return fact && (!song.durationMs || Math.abs(fact.durationMs - song.durationMs) <= SAME_MS) ? fact : null;
}

/** Null when the song wasn't measured yet. Empty when Glint couldn't read it. */
export async function barsOf(song: Song): Promise<number[] | null> {
  await loadMeasured();
  if (!measuredOf(song)) return null;
  const saved = unsaved.get(song.path) ?? (await withDb("readonly", (tx) => tx.objectStore(BARS).get(song.path) as IDBRequest<Uint8Array | undefined>));
  return saved ? Array.from(saved, (bar) => bar / 100) : null;
}

export async function saveMeasured({ path, durationMs }: Song, { bpm, lufs, bars }: Measured): Promise<void> {
  const fact: Fact = { path, durationMs, bpm, lufs };
  facts.set(path, fact);
  const small = bars.map((bar) => Math.round(bar * 100));
  unsaved.set(path, small);
  const saved = await withDb("readwrite", (tx) => {
    tx.objectStore(BARS).put(Uint8Array.from(small), path);
    return tx.objectStore(FACTS).put(fact);
  });
  if (saved !== null) unsaved.delete(path);
}

/** Lets go of songs that aren't in the library anymore. */
export async function keepOnly(tracks: Song[]): Promise<void> {
  const paths = new Set(tracks.map((t) => t.path));
  const gone = [...facts.keys()].filter((path) => !paths.has(path));
  if (gone.length === 0) return;
  gone.forEach((path) => facts.delete(path));
  await withDb("readwrite", (tx) => gone.forEach((path) => (tx.objectStore(FACTS).delete(path), tx.objectStore(BARS).delete(path))));
}

/** Gives songs the tempo that was measured, when their files don't say one. It also works out how loud whole albums are. */
export function withMeasured(tracks: LocalTrack[]): LocalTrack[] {
  albums = new Map();
  albumOf = new Map();
  if (facts.size === 0) return tracks;
  const songs = new Map<string, { lufs: number; durationMs: number }[]>();
  const all = tracks.map((track) => {
    const fact = measuredOf(track);
    if (!fact) return track;
    if (fact.lufs !== null && track.album) {
      const album = `${track.albumArtist || track.artist}\n${track.album}`.toLowerCase();
      albumOf.set(track.path, album);
      songs.set(album, [...(songs.get(album) ?? []), { lufs: fact.lufs, durationMs: track.durationMs || 1 }]);
    }
    return track.bpm || !fact.bpm ? track : { ...track, bpm: fact.bpm };
  });
  for (const [album, list] of songs) albums.set(album, albumLoudness(list));
  return all;
}

/** How much to turn a song up or down when its file doesn't say. */
export function measuredGain(track: LocalTrack): ReplayGain | null {
  const lufs = measuredOf(track)?.lufs;
  if (lufs == null) return null;
  const album = albums.get(albumOf.get(track.path) ?? "");
  return { song: gainFor(lufs), album: album === undefined ? null : gainFor(album) };
}

/** For tests. */
export function forgetMeasured() {
  facts.clear();
  unsaved.clear();
  loading = null;
}
