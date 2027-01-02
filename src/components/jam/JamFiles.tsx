import { useMemo, useState } from "react";
import { Plus } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { roomFor, tick } from "@/lib/jam/pickMany";
import { toShared } from "@/lib/jam/player";
import { readSong } from "@/lib/jam/protocol";
import type { LocalTrack } from "@/lib/local/types";
import { cn, formatDuration } from "@/lib/utils";
import { useJamStore } from "@/store/jamStore";

const count = (n: number) => `${n} ${n === 1 ? "song" : "songs"}`;

/** Files and folders that someone picked or dropped during a Jam. Names of files can be private, so they see what the others will. */
export function JamFiles() {
  const chosen = useJamStore((s) => s.chosen);
  return chosen && <Files key={chosen[0].path} files={chosen} />;
}

function Files({ files }: { files: LocalTrack[] }) {
  const { choose, add } = useJamStore.getState();
  const aux = useJamStore((s) => s.aux !== null);
  const queue = useJamStore((s) => s.queue);
  const you = useJamStore((s) => s.you);
  const room = aux ? 1 : roomFor(queue, you);
  const songs = useMemo(() => files.map((track) => ({ track, song: readSong(toShared(track)) })), [files]);
  const good = songs.filter((s) => s.song).length;
  const [ticked, setTicked] = useState<ReadonlySet<string>>(() => new Set(aux ? [] : songs.filter((s) => s.song).slice(0, room).map((s) => s.track.path)));
  const picked = songs.filter((s) => ticked.has(s.track.path)).map((s) => s.track);
  const close = () => choose(null);
  const why = aux
    ? "Everyone picks one song for the aux."
    : room === 0
      ? "There's no room in the queue right now. Wait until some songs have played."
      : good > room
        ? `There's room for ${count(room)} right now.`
        : null;
  return (
    <Dialog open onOpenChange={(open) => !open && close()}>
      <DialogContent className="flex max-h-[min(40rem,calc(100dvh-2rem))] flex-col overflow-hidden">
        <DialogHeader>
          <DialogTitle>Add these to the Jam?</DialogTitle>
          <DialogDescription>Your friends see these names, and hear the songs they have in their own library. No files are sent.</DialogDescription>
        </DialogHeader>
        {why && <p role="status" className="text-sm">{why}</p>}
        <ul aria-label="Songs" className="-mx-2 min-h-0 flex-1 overflow-y-auto">
          {songs.map(({ track, song }) => {
            const on = ticked.has(track.path);
            const off = !song || (!on && ticked.size >= room && room !== 1);
            return (
              <li key={track.path}>
                <label className={cn("flex items-center gap-3 rounded-lg px-2 py-2", off ? "text-muted-foreground" : "cursor-pointer hover:bg-accent/50")}>
                  <input type="checkbox" className="h-4 w-4 shrink-0 accent-primary" checked={on} disabled={off || room === 0} onChange={() => setTicked(tick(ticked, track.path, room))} />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-sm font-medium">{track.title}</span>
                    <span className="block truncate text-xs text-muted-foreground">{song ? song.artist || "No artist" : "Songs in a Jam can be from 5 seconds to 6 hours long"}</span>
                  </span>
                  <span className="text-xs tabular-nums text-muted-foreground">{formatDuration(track.durationMs)}</span>
                </label>
              </li>
            );
          })}
        </ul>
        <div className="flex justify-end gap-2">
          <Button variant="outline" onClick={close}>Cancel</Button>
          <Button
            disabled={picked.length === 0 || room === 0}
            onClick={() => {
              close();
              add(picked);
            }}
          >
            <Plus /> Add {count(picked.length)}
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
