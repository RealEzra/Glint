import { ListMusic, X } from "lucide-react";
import { ContinueQueue } from "@/components/library/ContinueQueue";
import { PlayerPanel } from "@/components/player/PlayerPanel";
import { QueueActions } from "@/components/player/QueueActions";
import { QueueList } from "@/components/player/QueueList";
import { Button } from "@/components/ui/button";
import { canPlayLocal, isMainWindow } from "@/lib/runtime";
import { usePlayerStore } from "@/store/playerStore";

/** What plays next, above the player bar. */
export function UpNextPanel({ open, onClose }: { open: boolean; onClose: () => void }) {
  const count = usePlayerStore((s) => s.queue.length);
  const localActive = usePlayerStore((s) => s.localActive);
  const soloistConnected = usePlayerStore((s) => s.soloistStatus === "connected");
  const editable = (canPlayLocal() && localActive) || (isMainWindow() && soloistConnected);
  return (
    <PlayerPanel label="Up next" open={open} onClose={onClose}>
      <div className="flex shrink-0 items-center justify-between gap-2 py-3 pl-5 pr-3">
        <h2 className="mr-auto text-base font-semibold">Up next</h2>
        <QueueActions />
        <Button aria-label="Close up next" variant="ghost" size="icon-sm" className="rounded-full" onClick={onClose}><X /></Button>
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto px-4 pb-4">
        {count > 0 ? (
          <QueueList editable={editable} />
        ) : (
          <div className="flex flex-col items-center gap-2 px-4 py-10 text-center text-sm text-muted-foreground">
            <ListMusic className="h-8 w-8 opacity-40" />
            <p>
              {localActive || soloistConnected
                ? "Nothing up next."
                : "Play music from your library to see what's next. For Spotify, connect Soloist in Settings."}
            </p>
            <ContinueQueue className="mt-2 w-full text-foreground" />
          </div>
        )}
      </div>
    </PlayerPanel>
  );
}
