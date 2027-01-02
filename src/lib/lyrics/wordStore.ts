/** The words of songs, kept on this device so search can find a song by a line of it. */
import { create } from "zustand";
import { getDemoLibraryLyrics } from "@/lib/demo/demoLibrary";
import { canReadSongFiles, readSongLyrics } from "@/lib/local/songFile";
import type { LocalTrack } from "@/lib/local/types";
import { type SongWords, toSongWords, wordsKey } from "@/lib/lyrics/findWords";
import { readLocalLyrics } from "@/lib/lyrics/localLyrics";
import type { LyricsResult } from "@/lib/lyrics/lrclib";
import { isDemoMode } from "@/lib/runtime";
import { isServerPath } from "@/lib/server/serverSong";

const DB_NAME = "glint_words";
const WORDS = "words";
/** Files that were looked into already, and when. Most have no lyrics. */
const FILES = "files";
/** Files can get lyrics later. */
const LOOK_AGAIN_MS = 60 * 86_400_000;
const AT_ONCE = 3;
/** Search shows more songs after this many files, and they're saved together. */
const TELL_EVERY = 40;

const words = new Map<string, SongWords>();
const files = new Map<string, number>();
let loading: Promise<void> | null = null;
let reading = false;

/** Goes up when there are more words to search through. */
export const useWordStore = create<{ version: number; reading: boolean }>(() => ({ version: 0, reading: false }));
const tell = () => useWordStore.setState((s) => ({ version: s.version + 1 }));

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, 1);
    req.onupgradeneeded = () => {
      req.result.createObjectStore(WORDS, { keyPath: "key" });
      req.result.createObjectStore(FILES);
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

/** Without storage, the words are only found until Glint closes. */
async function withDb(mode: IDBTransactionMode, work: (tx: IDBTransaction) => void): Promise<void> {
  try {
    const db = await openDb();
    try {
      await new Promise<void>((resolve, reject) => {
        const tx = db.transaction([WORDS, FILES], mode);
        work(tx);
        tx.oncomplete = () => resolve();
        tx.onerror = tx.onabort = () => reject(tx.error);
      });
    } finally {
      db.close();
    }
  } catch {
    // Nothing is saved then
  }
}

/** Reads what was kept. Only search needs it, so it waits until someone searches. */
export const loadWords = (): Promise<void> =>
  (loading ??= withDb("readonly", (tx) => {
    const all = tx.objectStore(WORDS).getAll() as IDBRequest<SongWords[]>;
    all.onsuccess = () => all.result.forEach((song) => !words.has(song.key) && words.set(song.key, song));
    const seen = tx.objectStore(FILES).openCursor();
    seen.onsuccess = () => {
      const cursor = seen.result;
      if (!cursor) return;
      files.set(String(cursor.key), Number(cursor.value));
      cursor.continue();
    };
  }).then(tell));

export const allWords = (): Iterable<SongWords> => words.values();
/** The lines of one song, or null when its words aren't known. Call `loadWords` first. */
export const linesOf = (song: { title: string; artist: string }): readonly string[] | null => words.get(wordsKey(song))?.lines ?? null;
export async function countWords(): Promise<number> {
  await loadWords();
  return words.size;
}

/** Keeps the words of a song whose lyrics were just shown. Null forgets them, such as when someone hid them. */
export function rememberWords(song: { title: string; artist: string; durationMs: number }, lyrics: LyricsResult | null) {
  const key = wordsKey(song);
  const next = toSongWords(song, lyrics);
  const old = words.get(key);
  if (!next) {
    words.delete(key);
    void withDb("readwrite", (tx) => void tx.objectStore(WORDS).delete(key));
  } else {
    if (old && old.lines.length === next.lines.length && old.lines.every((l, i) => l === next.lines[i]) && Boolean(old.times) === Boolean(next.times)) return;
    words.set(key, next);
    void withDb("readwrite", (tx) => void tx.objectStore(WORDS).put(next));
  }
  tell();
}

/** Looks for lyrics inside music files that weren't looked at yet, a few at a time. Goes on where it stopped. */
export async function readLibraryWords(tracks: readonly LocalTrack[]): Promise<void> {
  if (reading || !canReadSongFiles()) return;
  reading = true;
  try {
    await loadWords();
    const now = Date.now();
    // A music server would get thousands of questions
    const todo = tracks.filter((t) => !t.missing && !isServerPath(t.path) && now - (files.get(t.path) ?? 0) > LOOK_AGAIN_MS);
    if (todo.length === 0) return;
    useWordStore.setState({ reading: true });
    for (let i = 0; i < todo.length; i += TELL_EVERY) {
      const some = todo.slice(i, i + TELL_EVERY);
      const found: SongWords[] = [];
      const seen: string[] = [];
      let next = 0;
      const work = async () => {
        while (next < some.length) {
          const track = some[next++];
          const lyrics = await (isDemoMode() ? Promise.resolve(getDemoLibraryLyrics(track.title, track.artist)) : readSongLyrics(track.path).then(readLocalLyrics)).catch(() => undefined);
          // A file that couldn't be read gets another try next time
          if (lyrics === undefined) continue;
          seen.push(track.path);
          const song = toSongWords(track, lyrics);
          // What someone saw or picked themselves is newer
          if (song && !words.has(song.key)) found.push(song);
        }
      };
      await Promise.all(Array.from({ length: AT_ONCE }, work));
      for (const song of found) words.set(song.key, song);
      for (const path of seen) files.set(path, now);
      await withDb("readwrite", (tx) => {
        for (const song of found) tx.objectStore(WORDS).put(song);
        for (const path of seen) tx.objectStore(FILES).put(now, path);
      });
      if (found.length > 0) tell();
    }
  } finally {
    reading = false;
    useWordStore.setState({ reading: false });
  }
}

export async function clearWords(): Promise<void> {
  await loadWords();
  words.clear();
  files.clear();
  await withDb("readwrite", (tx) => {
    tx.objectStore(WORDS).clear();
    tx.objectStore(FILES).clear();
  });
  tell();
}
