import { useDeferredValue, useMemo, useState } from "react";
import { Check, Music, Plus } from "lucide-react";
import { LocalCover } from "@/components/library/LocalCover";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { isSameSong } from "@/lib/jam/match";
import type { LocalTrack } from "@/lib/local/types";
import { buildSearchIndex, searchLibrary } from "@/lib/search";
import { formatDuration } from "@/lib/utils";
import { useJamStore } from "@/store/jamStore";
import { useLibraryStore } from "@/store/libraryStore";
import { usePlayerStore } from "@/store/playerStore";

const SHOWN = 40;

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

/** Stays open, because people often add a few songs in a row. With the aux, everyone picks only one. */
export function JamPicker({ onClose }: { onClose: () => void }) {
  const tracks = useLibraryStore((s) => s.tracks);
  const add = useJamStore((s) => s.add);
  const aux = useJamStore((s) => s.aux !== null);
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
    add([track]);
    if (aux) return onClose();
    setAdded((before) => new Set(before).add(track.path));
  };
  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="flex max-h-[min(40rem,calc(100dvh-2rem))] flex-col overflow-hidden">
        <DialogHeader>
          <DialogTitle>{aux ? "Pick your song" : "Add songs to the Jam"}</DialogTitle>
          <DialogDescription>Friends hear a song when they have a copy of it too.</DialogDescription>
        </DialogHeader>
        <PlayingNow />
        {tracks.length > 0 ? (
          <>
            <Input autoFocus value={typed} maxLength={200} placeholder="Search your library" aria-label="Search your library" className="shrink-0" onChange={(e) => setTyped(e.target.value)} />
            <ul className="-mx-2 min-h-0 flex-1 overflow-y-auto" aria-label={query.trim() ? "Found songs" : "Newest songs"}>
              {found.map((track) => (
                <li key={track.path} className="flex items-center gap-3 rounded-lg px-2 py-1.5 hover:bg-accent/50">
                  <LocalCover track={track} className="h-10 w-10 rounded-md" />
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm font-medium">{track.title}</p>
                    <p className="truncate text-xs text-muted-foreground">{track.artist}</p>
                  </div>
                  <span className="text-xs tabular-nums text-muted-foreground">{formatDuration(track.durationMs)}</span>
                  <Button variant="ghost" size="icon-sm" className="rounded-full" aria-label={added.has(track.path) ? `Add ${track.title} again` : `Add ${track.title}`} onClick={() => addOne(track)}>
                    {added.has(track.path) ? <Check className="text-primary" /> : <Plus />}
                  </Button>
                </li>
              ))}
              {found.length === 0 && <li className="px-2 py-6 text-center text-sm text-muted-foreground">No songs found</li>}
            </ul>
          </>
        ) : (
          <p className="text-sm text-muted-foreground">Your library in Glint is empty. Add a music folder there, or play a song in another app and add it here.</p>
        )}
      </DialogContent>
    </Dialog>
  );
}
