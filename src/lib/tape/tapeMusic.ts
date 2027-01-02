/** Mixtapes with their music in one .glinttape file. Only on a computer: the app there writes and reads them. */
import { invoke, listen } from "@/lib/ipc";
import { isMainWindow } from "@/lib/runtime";
import { type Mixtape, readTapeFile, tapeFile, withFiles } from "@/lib/tape/mixtape";

export const canKeepTapeMusic = () => isMainWindow();

/** A file that someone chose or opened. Nothing of it is kept yet. */
export interface ChosenTape {
  tape: Mixtape;
  /** How many songs came with it. */
  songs: number;
  bytes: number;
}

type Answer = { tape: string; songs: number; bytes: number } | null;
const read = (answer: Answer): ChosenTape | null => answer && { ...answer, tape: readTapeFile(answer.tape, Date.now(), crypto.randomUUID()) };
/** The app's errors are plain text that can be shown. */
const run = <T>(command: string, args?: Record<string, unknown>) =>
  invoke<T>(command, args).catch((err: unknown) => {
    throw err instanceof Error ? err : new Error(String(err));
  });

export const pickTape = async () => read(await run<Answer>("pick_tape_file"));
/** The tape that someone opened from the desktop, once. */
export const takeOpenedTape = async () => (canKeepTapeMusic() ? read(await run<Answer>("take_tape_file")) : null);

/** Asks where to save it. Null when the person closed that window, or else the songs that can't be given away. `onWriting` is called after that. */
export async function saveTapeWithMusic(name: string, tape: Mixtape, paths: (string | null)[], onWriting: () => void): Promise<string[] | null> {
  const stop = await listen("glint-tape-saving", onWriting);
  try {
    const left = await run<number[] | null>("save_tape_with_music", { name, tape: tapeFile(tape), songs: paths });
    const songs = tape.sides.flat();
    return left && left.map((i) => songs[i].title);
  } finally {
    stop();
  }
}

/** Keeps the music of the chosen file. `missing` is how many of its songs can't be played. */
export async function keepTapeMusic({ tape, songs }: ChosenTape, library: boolean) {
  const { files, folder } = await run<{ files: (string | null)[]; folder: string | null }>("keep_tape_music", { id: tape.id, library });
  const kept = files.filter((f): f is string => f !== null);
  return { tape: withFiles(tape, files), files: kept, folder, missing: songs - kept.length };
}

export const listTapeMusic = () => (canKeepTapeMusic() ? run<string[]>("list_tape_music") : Promise.resolve([]));
/** The files go the next time Glint starts, so this can be taken back until then. */
export const forgetTapeMusic = (id: string, forget: boolean) => run<void>("forget_tape_music", { id, forget });
