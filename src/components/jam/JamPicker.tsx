import { useDeferredValue, useMemo, useState } from "react";
import { Check, FolderOpen, Music, Plus } from "lucide-react";
import { JamPickMany, type PickKind } from "@/components/jam/JamPickMany";
import { JamPickSong } from "@/components/jam/JamPickSong";
import { Segmented } from "@/components/settings/controls";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { fitsTheme, themeText } from "@/lib/jam/duel";
import { isSameSong } from "@/lib/jam/match";
import { toShared } from "@/lib/jam/player";
import { type JamSong, readSong } from "@/lib/jam/protocol";
import { isFilePath } from "@/lib/local/folders";
import type { LocalTrack } from "@/lib/local/types";
import { buildSearchIndex, searchLibrary } from "@/lib/search";
import { isMainWindow } from "@/lib/runtime";
import { useJamStore } from "@/store/jamStore";
import { useLibraryStore } from "@/store/libraryStore";
import { useMessageStore } from "@/store/messageStore";
import { usePlayerStore } from "@/store/playerStore";

const SHOWN = 40;

const TABS: { id: "songs" | PickKind; label: string }[] = [
  { id: "songs", label: "Songs" },
  { id: "albums", label: "Albums" },
  { id: "folders", label: "Folders" },
  { id: "playlists", label: "Playlists" },
];

/** Something else that plays here, such as in another app, which the library can't offer. */
function PlayingNow() {
  const track = usePlayerStore((s) => s.track);
  const now = useJamStore((s) => s.now);
  const addPlaying = useJamStore((s) => s.addPlaying);
  const [added, setAdded] = useState<string | null>(null);
  if (!track?.durationMs || (now && isSameSong(track, now.song))) return null;
  const done = added === track.id;
  return (
    <div className="flex items-center gap-3 rounded-xl border p-3">
      <Music aria-hidden className="h-4 w-4 shrink-0 text-primary" />
      <p className="min-w-0 flex-1 truncate text-sm">You're playing “{track.title}”</p>
      <Button
        variant="outline"
        size="sm"
        disabled={done}
        onClick={() => {
          addPlaying();
          setAdded(track.id);
        }}
      >
        {done ? <><Check /> Added</> : <><Plus /> Add it</>}
      </Button>
    </div>
  );
}

/** Songs on this computer that don't have to be in the library. */
function FromComputer({ onChosen }: { onChosen: () => void }) {
  const [busy, setBusy] = useState(false);
  const pick = async (folder: boolean) => {
    setBusy(true);
    const error = await usePlayerStore.getState().pickLocalMedia(folder);
    setBusy(false);
    if (error) useMessageStore.getState().showError(error);
    else if (useJamStore.getState().chosen) onChosen();
  };
  return (
    <div className="flex flex-wrap items-center gap-2">
      <Button variant="outline" size="sm" disabled={busy} onClick={() => void pick(true)}><FolderOpen /> Choose a folder</Button>
      <Button variant="outline" size="sm" disabled={busy} onClick={() => void pick(false)}><Music /> Choose files</Button>
      <p className="text-xs text-muted-foreground">You can also drop them on Glint.</p>
    </div>
  );
}

interface DuelPick {
  theme: string;
  pick: (song: JamSong) => boolean;
}

/** Stays open, because people often add a few songs in a row. With the aux and in a duel, everyone picks only one. */
export function JamPicker({ onClose, duel }: { onClose: () => void; duel?: DuelPick }) {
  const all = useLibraryStore((s) => s.tracks);
  const theme = duel?.theme;
  // Songs that don't fit the theme aren't offered
  const tracks = useMemo(() => (theme === undefined ? all : all.filter((t) => fitsTheme(theme, t) && readSong(toShared(t)))), [all, theme]);
  const add = useJamStore((s) => s.add);
  const aux = useJamStore((s) => s.aux !== null);
  const [tab, setTab] = useState<(typeof TABS)[number]["id"]>("songs");
  // Everyone picks one song then
  const many = !duel && !aux;
  const hasFolders = useMemo(() => many && tracks.some((t) => isFilePath(t.path)), [many, tracks]);
  const kind = many && tab !== "songs" ? tab : null;
  const [typed, setTyped] = useState("");
  const query = useDeferredValue(typed);
  const [added, setAdded] = useState<ReadonlySet<string>>(new Set());
  const index = useMemo(() => buildSearchIndex(tracks), [tracks]);
  const found = useMemo(
    // Without a search, the newest songs
    () => query.trim()
      ? searchLibrary(index, query, { songs: SHOWN, groups: 0 }).songs
      : tracks.filter((t) => !t.missing).sort((a, b) => (b.addedAt ?? 0) - (a.addedAt ?? 0)).slice(0, SHOWN),
    [index, query, tracks]
  );
  const addOne = (track: LocalTrack) => {
    if (duel) return duel.pick(toShared(track)) ? onClose() : undefined;
    add([track]);
    if (aux) return onClose();
    setAdded((before) => new Set(before).add(track.path));
  };
  const addMany = (key: string, some: LocalTrack[]) => {
    add(some);
    setAdded((before) => new Set(before).add(key));
  };
  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="flex max-h-[min(40rem,calc(100dvh-2rem))] flex-col overflow-hidden">
        <DialogHeader>
          <DialogTitle>{duel || aux ? "Pick your song" : "Add songs to the Jam"}</DialogTitle>
          <DialogDescription>{duel ? `A song with ${themeText(duel.theme)}. Only songs that fit are here.` : "Friends hear a song when they have a copy of it too."}</DialogDescription>
        </DialogHeader>
        {!duel && <PlayingNow />}
        {!duel && isMainWindow() && <FromComputer onChosen={onClose} />}
        {tracks.length > 0 ? (
          <>
            {many && <Segmented label="What to add" options={TABS.filter((t) => t.id !== "folders" || hasFolders)} value={tab} onChange={setTab} />}
            <Input autoFocus value={typed} maxLength={200} placeholder="Search your library" aria-label="Search your library" className="shrink-0" onChange={(e) => setTyped(e.target.value)} />
            {kind ? <JamPickMany key={kind} kind={kind} tracks={tracks} query={query} added={added} onAdd={addMany} /> : <ul className="-mx-2 min-h-0 flex-1 overflow-y-auto" aria-label={query.trim() ? "Found songs" : "Newest songs"}>
              {found.map((track) => <JamPickSong key={track.path} track={track} added={added.has(track.path)} onAdd={() => addOne(track)} />)}
              {found.length === 0 && <li className="px-2 py-6 text-center text-sm text-muted-foreground">No songs found</li>}
            </ul>}
          </>
        ) : (
          <p className="text-sm text-muted-foreground">{duel && all.length > 0 ? "No song in your library fits. You can call the duel off." : "Your library in Glint is empty. Add a music folder there, or play a song in another app and add it here."}</p>
        )}
      </DialogContent>
    </Dialog>
  );
}
