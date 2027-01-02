/** Everything that helps to find a bug, in one file. */
import { readInfo } from "@/dev/info";
import { namesIn } from "@/dev/findNames";
import { measurePerformance } from "@/dev/performance";
import { cleanEntry, namesToHide, withoutPersonal } from "@/dev/personal";
import { readState } from "@/dev/state";
import { devFacts } from "@/lib/dev/facts";
import { type Entry, recorder } from "@/lib/dev/record";
import { simulations } from "@/lib/dev/simulating";
import { saveFile } from "@/lib/saveFile";
import { useExtrasStore } from "@/store/extrasStore";
import { useJamStore } from "@/store/jamStore";
import { useLibraryStore } from "@/store/libraryStore";
import { usePlayerStore } from "@/store/playerStore";
import { useServerStore } from "@/store/serverStore";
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
  return [...new Set([...namesToHide([track?.title, track?.artist, serverHost()]), ...namesIn(text, namesToHide(names()))])].sort((a, b) => b.length - a.length);
}

/** Errors can name the music server without "https" in front. */
const serverHost = () => useServerStore.getState().server?.address.replace(/^\w+:\/\//, "").split(/[/:]/)[0];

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
  if (keepPersonal) return JSON.stringify(snapshot, null, 2);
  const { about, taken, personalDetails, simulating, logs: _, ...rest } = snapshot;
  const names = knownNames();
  return JSON.stringify({ about, taken, personalDetails, simulating, ...(withoutPersonal(rest, names) as object), logs: logs.map((e) => cleanEntry(e, names)) }, null, 2);
}

/** False when the person closed the window that asks where. */
export async function saveSnapshot({ keepPersonal }: { keepPersonal: boolean }): Promise<boolean> {
  return saveFile(`glint-snapshot-${new Date().toISOString().slice(0, 19).replace(/\D/g, "-")}.json`, await makeSnapshot(keepPersonal));
}
