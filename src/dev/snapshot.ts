/** Everything that helps to find a bug, in one file. */
import { readInfo } from "@/dev/info";
import { measurePerformance } from "@/dev/performance";
import { namesToHide, withoutPersonal } from "@/dev/personal";
import { readState } from "@/dev/state";
import { devFacts } from "@/lib/dev/facts";
import { type Entry, recorder } from "@/lib/dev/record";
import { simulations } from "@/lib/dev/simulating";
import { saveFile } from "@/lib/saveFile";
import { useExtrasStore } from "@/store/extrasStore";
import { useJamStore } from "@/store/jamStore";
import { useLibraryStore } from "@/store/libraryStore";
import { usePlayerStore } from "@/store/playerStore";
import { useTapeStore } from "@/store/tapeStore";

/** Songs, people and lists that may be anywhere in the log. */
function knownNames(): string[] {
  const { track, queue, previousTracks, currentLyric, nextLyric, savedQueue } = usePlayerStore.getState();
  const { tracks, hiddenTracks, playlists, folders } = useLibraryStore.getState();
  const songs = [...(track ? [track] : []), ...queue, ...previousTracks, ...tracks, ...hiddenTracks, ...(savedQueue?.track ? [savedQueue.track] : [])];
  const { name, members, queue: jamQueue } = useJamStore.getState();
  const lyrics = (devFacts.lyrics as { title?: string } | undefined)?.title;
  const text = JSON.stringify(recorder.entries.map((e) => [e.text, e.details]));
  const names = function* () {
    yield* [currentLyric, nextLyric, name, lyrics];
    yield* folders;
    yield* members.map((m) => m.name);
    yield* playlists.map((p) => p.name);
    yield* useTapeStore.getState().tapes.map((t) => t.label);
    for (const t of [...songs, ...jamQueue]) yield* [t.title, t.artist, t.album];
    for (const p of useExtrasStore.getState().listeningHistory) yield* [p.name, p.artist, p.album];
  };
  // A library can have a hundred thousand names, and hardly any of them are in the log
  return namesToHide(names()).filter((n) => text.includes(n) || text.includes(JSON.stringify(n).slice(1, -1)) || n === track?.title || n === track?.artist);
}

const readable = ({ at, ...entry }: Entry) => ({ at: new Date(at).toISOString(), ...entry });

export async function makeSnapshot(keepPersonal: boolean): Promise<string> {
  // First, before taking it adds lines of its own
  const logs = recorder.entries.map(readable);
  const [info, performance] = await Promise.all([readInfo(), measurePerformance()]);
  const snapshot = {
    about: "A snapshot from Glint's dev tools",
    taken: new Date().toISOString(),
    personalDetails: keepPersonal ? "included" : "removed",
    simulating: simulations().map((s) => s.id),
    info, performance, state: readState(), logs,
  };
  const { about, taken, personalDetails, simulating, ...rest } = snapshot;
  return JSON.stringify(keepPersonal ? snapshot : { about, taken, personalDetails, simulating, ...(withoutPersonal(rest, knownNames()) as object) }, null, 2);
}

/** False when the person closed the window that asks where. */
export async function saveSnapshot({ keepPersonal }: { keepPersonal: boolean }): Promise<boolean> {
  return saveFile(`glint-snapshot-${new Date().toISOString().slice(0, 19).replace(/\D/g, "-")}.json`, await makeSnapshot(keepPersonal));
}
