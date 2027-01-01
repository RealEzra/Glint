import { invoke } from "@tauri-apps/api/core";
import type { LocalQueue, QueueSnapshot } from "@/lib/local/localQueue";
import type { LocalTrack } from "@/lib/local/types";
import { isDemoMode } from "@/lib/runtime";

/** The queue from last time, for a "carry on" button. */
export interface QueueOffer {
  track: LocalTrack;
  /** How many songs come after it. */
  upcoming: number;
}

export type SavedQueue = QueueSnapshot<LocalTrack>;

const isTrack = (t: unknown): t is LocalTrack =>
  typeof t === "object" && t !== null && ["path", "title", "artist", "album"].every((k) => typeof (t as Record<string, unknown>)[k] === "string");

/** Where the songs that were passed over are once those marked null are gone. Undefined when there are none. */
function placesOf(passed: (boolean | null)[]): number[] | undefined {
  const places = passed.filter((p) => p !== null).flatMap((p, i) => (p ? [i] : []));
  return places.length > 0 ? places : undefined;
}

/** Checks a queue read from a file. Null when it can't be used. */
export function readSnapshot(value: unknown): SavedQueue | null {
  const v = value as Partial<SavedQueue> | null;
  if (!v || !Array.isArray(v.songs) || !v.songs.every(isTrack)) return null;
  const { songs } = v;
  const history = Array.isArray(v.history) ? v.history : [];
  const inList = (i: unknown): i is number => Number.isInteger(i) && (i as number) in songs;
  if (!inList(v.current)) return null;
  const skipped = new Set(Array.isArray(v.passed) ? v.passed : []);
  return {
    songs: songs.map((t) => ({ ...t, durationMs: Number(t.durationMs) || 0 })),
    history: history.filter(inList),
    unheard: Number.isInteger(v.unheard) ? history.slice(0, Math.max(0, v.unheard!)).filter(inList).length : 0,
    passed: placesOf(history.map((i, at) => (inList(i) ? skipped.has(at) : null))),
    current: v.current,
    upcoming: Array.isArray(v.upcoming) ? v.upcoming.filter(inList) : [],
    shuffle: v.shuffle === true,
    repeat: v.repeat === "context" || v.repeat === "track" ? v.repeat : "off",
  };
}

/** Swaps each song for its version in the library today, or leaves it out. Null when nothing is left to play. */
export function updateSnapshot(saved: SavedQueue, find: (song: LocalTrack) => LocalTrack | null): SavedQueue | null {
  const songs: LocalTrack[] = [];
  const places = saved.songs.map((song) => {
    const track = find(song);
    return track ? songs.push(track) - 1 : -1;
  });
  const move = (list: number[]) => list.map((i) => places[i]).filter((i) => i >= 0);
  const upcoming = move(saved.upcoming);
  // Without its current song, the queue carries on with the next one
  const current = places[saved.current] >= 0 ? places[saved.current] : upcoming.shift();
  if (current === undefined) return null;
  const unheard = move(saved.history.slice(0, saved.unheard ?? 0)).length;
  const skipped = new Set(saved.passed);
  const passed = placesOf(saved.history.map((i, at) => (places[i] >= 0 ? skipped.has(at) : null)));
  return { ...saved, songs, history: move(saved.history), unheard, passed, current, upcoming };
}

const POSITION_KEY = "glint_queue_position";
const SAVE_DELAY_MS = 500;
const POSITION_EVERY_MS = 5000;

/** Where a song was, as long as it's still the current one. */
export function readPosition(path: string): number {
  try {
    const saved = JSON.parse(localStorage.getItem(POSITION_KEY) ?? "null") as { path?: string; ms?: number } | null;
    return saved?.path === path && Number.isFinite(saved.ms) ? Math.max(0, saved.ms!) : 0;
  } catch {
    return 0;
  }
}

/** Only what the player needs, because a whole library can be in the queue. */
export const slim = ({ path, title, artist, album, albumArtist, durationMs, bpm, key }: LocalTrack): LocalTrack => ({
  path, title, artist, album, albumArtist, durationMs, bpm, key,
});

let writing: Promise<unknown> = Promise.resolve();

/** Keeps the desktop queue in a file, and the position in the song next to it. */
export class QueueSaver {
  private queue: LocalQueue<LocalTrack>;
  private saved = "";
  private timer: number | undefined;
  private position = { path: "", ms: 0 };
  private written = { path: "", ms: 0, at: 0 };

  constructor(queue: LocalQueue<LocalTrack>) {
    this.queue = queue;
    window.addEventListener("pagehide", () => this.flush());
  }

  /** Call this whenever something may have changed. It only saves what did. */
  note(positionMs: number, isPlaying: boolean) {
    const { current, revision, repeat } = this.queue;
    if (!current) return;
    const state = `${revision} ${repeat}`;
    if (state !== this.saved) {
      this.saved = state;
      this.timer ??= window.setTimeout(() => this.write(), SAVE_DELAY_MS);
    }
    this.position = { path: current.path, ms: Math.round(positionMs) };
    if (!isPlaying || current.path !== this.written.path || Date.now() - this.written.at > POSITION_EVERY_MS) this.writePosition();
  }

  /** Saves what's still waiting, before the queue is let go or Glint closes. */
  flush() {
    if (!this.queue.current) return;
    if (this.timer !== undefined) this.write();
    this.writePosition();
  }

  private writePosition() {
    const { path, ms } = this.position;
    if (path === this.written.path && ms === this.written.ms) return;
    this.written = { path, ms, at: Date.now() };
    try {
      localStorage.setItem(POSITION_KEY, JSON.stringify({ path, ms }));
    } catch {
      // A full storage only costs the place in the song
    }
  }

  private write() {
    window.clearTimeout(this.timer);
    this.timer = undefined;
    const snapshot = this.queue.snapshot();
    if (snapshot) writeQueue({ ...snapshot, songs: snapshot.songs.map(slim) });
  }
}

/** One at a time, so an older queue can't replace a newer one. */
function writeQueue(queue: SavedQueue | null) {
  if (isDemoMode()) return;
  writing = writing
    .then(() => invoke("save_queue", { queue }))
    .catch((e) => console.warn("Couldn't save the queue:", e));
}

export const forgetQueue = () => writeQueue(null);

/** The queue from last time, or null when there's none or it had played to its end. */
export async function loadQueue(): Promise<SavedQueue | null> {
  await writing;
  const saved = readSnapshot(await invoke("load_queue").catch(() => null));
  if (!saved) return null;
  const finished = saved.upcoming.length === 0 && saved.repeat === "off" && readPosition(saved.songs[saved.current].path) < 1000;
  return finished ? null : saved;
}
