/** Many songs at once for a Jam, such as a whole folder. */
import { compareText } from "@/lib/local/libraryIndex";
import type { LocalTrack } from "@/lib/local/types";
import { type JamEntry, MAX_QUEUE, MAX_QUEUE_EACH } from "./protocol";

/** How many more songs someone can add. `waiting` are on their way to the Jam. */
export function roomFor(queue: readonly Pick<JamEntry, "by">[], you: number | null, waiting = 0): number {
  const own = queue.filter((song) => song.by === you).length;
  return Math.max(0, Math.min(MAX_QUEUE - queue.length, MAX_QUEUE_EACH - own) - waiting);
}

/** What the button says that adds a whole album or playlist, so nobody is surprised afterwards. */
export function addLabel(songs: number, room: number): string {
  if (songs <= room) return songs === 1 ? "Add the song" : `Add all ${songs} songs`;
  return room === 1 ? `Add the first of ${songs} songs` : `Add the first ${room} of ${songs} songs`;
}

/** As a folder shows them, with "2" before "10". */
export const inFileOrder = (tracks: readonly LocalTrack[]): LocalTrack[] => [...tracks].sort((a, b) => compareText(a.path, b.path));

/** Ticks a song or takes the tick away. Where only one fits, another one takes its place. */
export function tick(ticked: ReadonlySet<string>, path: string, room: number): ReadonlySet<string> {
  const next = new Set(ticked);
  if (next.delete(path)) return next;
  if (room === 1) return new Set([path]);
  return next.size < room ? next.add(path) : ticked;
}

/** What to say about another export that has the same name. Null when it's the same length. */
export function lengthNote(ownMs: number, jamMs: number): string | null {
  const off = ownMs - jamMs;
  if (!(ownMs > 0) || Math.abs(off) <= 500) return null;
  const seconds = Math.round(Math.abs(off) / 100) / 10;
  return `Your copy is ${seconds} ${seconds === 1 ? "second" : "seconds"} ${off > 0 ? "longer" : "shorter"}, so it may be another version.`;
}
