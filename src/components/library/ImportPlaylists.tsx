import { useRef, useState } from "react";
import { FileDown } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { everyTrack } from "@/lib/local/hiddenCopies";
import { decodeM3u, M3uMatcher, parseM3u } from "@/lib/local/m3u";
import type { LocalTrack } from "@/lib/local/types";
import { isAndroidRuntime } from "@/lib/runtime";
import { useAppStore } from "@/store/appStore";
import { useMessageStore } from "@/store/messageStore";
import { useLibraryStore } from "@/store/libraryStore";

/** Anything this large isn't a playlist. */
const MAX_BYTES = 20_000_000;
/** More than anyone reads through. */
const MAX_LISTED = 200;

interface Outcome {
  /** Names of the playlists that were made. */
  made: string[];
  songs: number;
  /** What the files call the songs that aren't in the library. */
  missing: string[];
  /** Files with nothing in them. */
  empty: string[];
}

/** Makes playlists from M3U files. Opens the new playlist, or says what couldn't be found. */
export function ImportPlaylists() {
  const input = useRef<HTMLInputElement>(null);
  const [outcome, setOutcome] = useState<Outcome | null>(null);
  const createPlaylist = useLibraryStore((s) => s.createPlaylist);
  const navigate = useAppStore((s) => s.navigate);

  const read = async (files: File[]) => {
    const matcher = new M3uMatcher(everyTrack(useLibraryStore.getState()));
    const result: Outcome = { made: [], songs: 0, missing: [], empty: [] };
    let lastId = "";
    for (const file of files) {
      const { name, entries } = file.size > MAX_BYTES
        ? { name: file.name, entries: [] }
        : parseM3u(decodeM3u(new Uint8Array(await file.arrayBuffer())), file.name);
      const found = new Map<string, LocalTrack>();
      for (const entry of entries) {
        const track = matcher.find(entry);
        if (track) found.set(track.path, track);
        else result.missing.push(entry.label || entry.path);
      }
      if (entries.length === 0) result.empty.push(file.name);
      if (found.size === 0) continue;
      const id = createPlaylist(name, [...found.values()]);
      // The library says why
      if (!id) return;
      lastId = id;
      result.made.push(name);
      result.songs += found.size;
    }
    if (result.missing.length > 0 || result.empty.length > 0) setOutcome(result);
    else if (result.made.length === 1) navigate({ type: "library", page: { kind: "playlist", id: lastId } });
    else if (result.made.length > 1) useMessageStore.getState().show(`Added ${result.made.length} playlists with ${result.songs.toLocaleString()} songs.`);
  };

  return (
    <>
      <Button size="sm" variant="ghost" className="rounded-full" title="Add playlists from M3U files" onClick={() => input.current?.click()}><FileDown /> Import</Button>
      <input
        ref={input}
        type="file"
        multiple
        // Android hides playlists from some file apps when this is set
        accept={isAndroidRuntime() ? undefined : ".m3u,.m3u8"}
        className="hidden"
        aria-label="Playlist files"
        onChange={(e) => {
          const files = [...(e.target.files ?? [])];
          e.target.value = ""; // so the same file can be chosen again
          if (files.length === 0) return;
          read(files).catch(() => useLibraryStore.setState({ error: "Glint couldn't read that file." }));
        }}
      />
      {outcome && <OutcomeDialog outcome={outcome} onClose={() => setOutcome(null)} />}
    </>
  );
}

function OutcomeDialog({ outcome: { made, songs, missing, empty }, onClose }: { outcome: Outcome; onClose: () => void }) {
  const count = (n: number) => `${n.toLocaleString()} ${n === 1 ? "song" : "songs"}`;
  const added = made.length === 1 ? `Added “${made[0]}” with ${count(songs)}.` : `Added ${made.length} playlists with ${count(songs)}.`;
  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="flex max-h-[80vh] flex-col">
        <DialogHeader>
          <DialogTitle>{made.length === 0 ? "No playlist was added" : missing.length > 0 ? "Some songs weren't found" : "Playlists added"}</DialogTitle>
          <DialogDescription>
            {made.length > 0 && `${added} `}
            {missing.length > 0 &&
              `${missing.length === 1 ? "This song isn't" : `These ${count(missing.length)} aren't`} in your library. ${
                isAndroidRuntime() ? `Copy the ${missing.length === 1 ? "file" : "files"} to this phone` : `Add ${missing.length === 1 ? "its" : "their"} folder`
              }, then import the playlist again.`}
          </DialogDescription>
        </DialogHeader>
        {empty.length > 0 && <p className="break-words text-sm">No songs are listed in {empty.join(", ")}.</p>}
        {missing.length > 0 && (
          <ul className="min-h-0 space-y-1 overflow-y-auto rounded-xl border p-3 text-xs text-muted-foreground">
            {missing.slice(0, MAX_LISTED).map((name, i) => <li key={i} className="break-words">{name}</li>)}
            {missing.length > MAX_LISTED && <li>and {(missing.length - MAX_LISTED).toLocaleString()} more</li>}
          </ul>
        )}
        <div className="flex justify-end"><Button size="sm" onClick={onClose}>Done</Button></div>
      </DialogContent>
    </Dialog>
  );
}
