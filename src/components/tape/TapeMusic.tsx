import { useState } from "react";
import { Cassette } from "@/components/tape/Cassette";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import type { Mixtape } from "@/lib/tape/mixtape";
import { type ChosenTape, forgetTapeMusic, keepTapeMusic, saveTapeWithMusic } from "@/lib/tape/tapeMusic";
import { useLibraryStore } from "@/store/libraryStore";
import { useMessageStore } from "@/store/messageStore";
import { useTapeStore } from "@/store/tapeStore";

const fail = (err: unknown) => useMessageStore.getState().showError((err as Error).message);
const songs = (count: number) => `${count} ${count === 1 ? "song" : "songs"}`;
const size = (bytes: number) => (bytes < 1e9 ? `${Math.max(1, Math.round(bytes / 1e6))} MB` : `${(bytes / 1e9).toFixed(1)} GB`);

/** Before the songs go into a file. `paths` has each song's file, or null for the ones that aren't on this computer. */
export function GiveWithMusic({ tape, name, paths, onClose }: { tape: Mixtape; name: string; paths: (string | null)[]; onClose: () => void }) {
  const here = paths.filter(Boolean).length;
  const give = async () => {
    const { show } = useMessageStore.getState();
    try {
      const left = await saveTapeWithMusic(name, tape, paths, () => show("Writing the mixtape and its songs…"));
      if (!left) return;
      if (left.length === 0) return show("Mixtape saved with its music. Whoever gets it opens the file with Glint on a computer.");
      const named = left.slice(0, 3).map((title) => `“${title}”`).join(", ");
      show(`Mixtape saved without ${named}${left.length > 3 ? ` and ${left.length - 3} more` : ""}. ${left.length === 1 ? "That song is" : "Those songs are"} protected or can't be read.`);
    } catch (err) {
      fail(err);
    }
  };
  return (
    <ConfirmDialog
      title="Save it with the music?"
      description={`${here < paths.length ? `${here} of ${songs(paths.length)} go` : paths.length === 1 ? "The song goes" : `All ${songs(paths.length)} go`} into one file that opens in Glint on a computer.${here < paths.length ? " The others aren't files on this computer, so only their names are in it." : ""}`}
      action="Save"
      onConfirm={() => void give()}
      onClose={onClose}
    >
      <p className="text-xs text-muted-foreground">Only give away music that you're allowed to share. Songs from a store can have your name or email address in them.</p>
    </ConfirmDialog>
  );
}

const PLACES = [
  { library: false, name: "Only on this tape", desc: "They stay out of your library, and go when you delete the tape." },
  { library: true, name: "Add to my library", desc: "They go into “Glint mixtapes” in your Music folder, and stay when you delete the tape." },
];

/** After choosing or opening a file with music in it. */
export function KeepWithMusic({ chosen, onKept, onClose }: { chosen: ChosenTape; onKept?: () => void; onClose: () => void }) {
  const [library, setLibrary] = useState(false);
  const { tape } = chosen;
  const keep = async () => {
    const { show } = useMessageStore.getState();
    try {
      show("Taking the songs out of the file…");
      const { tape: kept, files, folder, missing } = await keepTapeMusic(chosen, library);
      useTapeStore.getState().addFiles(library ? [] : files);
      try {
        useTapeStore.getState().save(kept);
      } catch (err) {
        if (!library) void forgetTapeMusic(kept.id, true).catch(() => {});
        throw err;
      }
      onKept?.();
      show(missing > 0 ? `Kept the mixtape, but ${songs(missing)} in the file can't be played` : `Kept the mixtape “${kept.label || "Untitled"}”`);
      if (folder) await useLibraryStore.getState().addFolder(folder);
    } catch (err) {
      fail(err);
    }
  };
  return (
    <ConfirmDialog
      title="Keep this mixtape?"
      description={`${tape.label ? `“${tape.label}”` : "It has no name"}, with ${songs(tape.sides.flat().length)}. ${chosen.songs === 1 ? "One is" : `${chosen.songs} are`} in the file, ${size(chosen.bytes)}.`}
      action="Keep it"
      onConfirm={() => void keep()}
      onClose={onClose}
    >
      <Cassette tape={tape} className="mx-auto w-full max-w-60" />
      {tape.note && <p className="text-center text-sm italic">“{tape.note}”</p>}
      <fieldset className="space-y-2">
        <legend className="mb-2 text-sm font-medium">Where should the songs go?</legend>
        {PLACES.map((place) => (
          <label key={place.name} className="flex cursor-pointer items-start gap-3 rounded-xl border p-3 has-checked:border-primary has-checked:bg-primary/10 has-focus-visible:ring-2 has-focus-visible:ring-ring">
            <input type="radio" name="tape-music" className="mt-1 accent-primary" checked={library === place.library} onChange={() => setLibrary(place.library)} />
            <span className="min-w-0">
              <span className="block text-sm font-medium">{place.name}</span>
              <span className="block text-xs text-muted-foreground">{place.desc}</span>
            </span>
          </label>
        ))}
      </fieldset>
    </ConfirmDialog>
  );
}
