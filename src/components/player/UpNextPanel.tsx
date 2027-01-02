import { Ban, Check, ListMusic, X } from "lucide-react";
import { ProgramNote } from "@/components/foryou/ProgramNote";
import { SteerDj } from "@/components/foryou/SteerDj";
import { ContinueQueue } from "@/components/library/ContinueQueue";
import { JamUpNext } from "@/components/jam/JamQueue";
import { PlayerPanel } from "@/components/player/PlayerPanel";
import { QueueActions } from "@/components/player/QueueActions";
import { QueueList } from "@/components/player/QueueList";
import { Button } from "@/components/ui/button";
import { canPlayLocal, isMainWindow } from "@/lib/runtime";
import { cn } from "@/lib/utils";
import type { SongRequest } from "@/lib/stream/requests";
import { isJamOn, useJamStore } from "@/store/jamStore";
import { useMessageStore } from "@/store/messageStore";
import { usePlayerStore } from "@/store/playerStore";
import { useStreamStore } from "@/store/streamStore";

/** The player hands over at most this many songs from the library, so a full list says nothing about the rest. */
const MOST_LISTED = 50;

function formatQueueSummary(count: number, totalMs: number, more: boolean): string {
  const songs = more ? `Next ${count} songs` : `${count} ${count === 1 ? "song" : "songs"}`;
  if (totalMs <= 0) return songs;
  const totalMin = Math.round(totalMs / 60_000);
  if (totalMin >= 60) {
    const hrs = Math.floor(totalMin / 60);
    const mins = totalMin % 60;
    return mins > 0 ? `${songs} · ${hrs} hr ${mins} min` : `${songs} · ${hrs} hr`;
  }
  return `${songs} · ${totalMin >= 1 ? `${totalMin} min` : "< 1 min"}`;
}

/** What plays next, above the player bar. */
export function UpNextPanel({ open, onClose }: { open: boolean; onClose: () => void }) {
  // While a Jam is on, its own queue says what's next
  const inJam = useJamStore(isJamOn);
  const own = usePlayerStore((s) => s.queue);
  const shared = useJamStore((s) => s.queue);
  const queue = inJam ? shared : own;
  const count = queue.length;
  const totalMs = queue.reduce((sum, item) => sum + (item.durationMs > 0 ? item.durationMs : 0), 0);
  const localActive = usePlayerStore((s) => s.localActive);
  const soloistConnected = usePlayerStore((s) => s.soloistStatus === "connected");
  const editable = (canPlayLocal() && localActive) || (isMainWindow() && soloistConnected);

  const requests = useStreamStore((s) => s.requests);
  const rules = useStreamStore((s) => s.rules);
  const accept = useStreamStore((s) => s.accept);
  const remove = useStreamStore((s) => s.remove);
  const setRules = useStreamStore((s) => s.setRules);
  const pendingRequests = requests.filter((r) => r.state === "asking");

  const handleAccept = async (r: SongRequest) => {
    const ok = await accept(r.id);
    if (!ok) {
      useMessageStore.getState().show(isJamOn(useJamStore.getState()) ? "Requests have to wait until you leave the Jam." : "Play something from Glint's library first.");
    }
  };

  const handleBlock = (r: SongRequest) => {
    const entry = r.track.artist ? `${r.track.title} ${r.track.artist}` : r.track.title;
    const lines = rules.blocked
      .split("\n")
      .map((line) => line.trim())
      .filter(Boolean);
    if (!lines.some((line) => line.toLowerCase() === entry.toLowerCase())) {
      setRules({ blocked: [...lines, entry].join("\n") });
    }
    remove(r.id);
    useMessageStore.getState().show(`Blocked “${r.track.title}” from song requests`);
  };

  return (
    <PlayerPanel label="Up next" open={open} onClose={onClose}>
      <div className="flex shrink-0 items-center justify-between gap-2 py-3 pl-5 pr-3">
        <div className="mr-auto min-w-0">
          <h2 className="text-base font-semibold leading-tight">Up next</h2>
          {count > 0 && (
            <p className="text-xs text-muted-foreground tabular-nums">
              {formatQueueSummary(count, totalMs, !inJam && localActive && count >= MOST_LISTED)}
            </p>
          )}
        </div>
        {!inJam && <QueueActions />}
        <Button aria-label="Close up next" variant="ghost" size="icon-sm" className="rounded-full" onClick={onClose}><X /></Button>
      </div>
      {!inJam && <SteerDj className="shrink-0 px-4 pb-3" />}
      {!inJam && <ProgramNote className="mx-4 mb-3 shrink-0" />}
      {/* The last songs can be scrolled out from under the Jam's bar */}
      <div className={cn("min-h-0 flex-1 overflow-y-auto px-4", inJam ? "pb-14" : "pb-4")}>
        {pendingRequests.length > 0 && (
          <section aria-label="Pending song requests" className="mb-3 rounded-2xl border border-primary/25 bg-primary/5 p-2.5">
            <div className="mb-2 flex items-center justify-between px-1">
              <span className="text-xs font-semibold text-primary">
                Song requests ({pendingRequests.length})
              </span>
              <span className="text-[11px] text-muted-foreground">Needs approval</span>
            </div>
            <ul className="space-y-1.5">
              {pendingRequests.map((r) => (
                <li
                  key={r.id}
                  className="flex items-center gap-2 rounded-xl border border-foreground/10 bg-background/60 px-2.5 py-1.5"
                >
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-xs font-medium">
                      {r.track.title}
                      <span className="font-normal text-muted-foreground"> · {r.track.artist}</span>
                    </p>
                    <p className="truncate text-[11px] text-muted-foreground">
                      Requested by {r.user}
                    </p>
                  </div>
                  <div className="flex shrink-0 items-center gap-0.5">
                    <Button
                      variant="ghost"
                      size="icon-sm"
                      className="h-7 w-7 rounded-full text-primary hover:bg-primary/15"
                      title={`Accept ${r.track.title}`}
                      aria-label={`Accept ${r.track.title}`}
                      onClick={() => void handleAccept(r)}
                    >
                      <Check className="h-3.5 w-3.5" />
                    </Button>
                    <Button
                      variant="ghost"
                      size="icon-sm"
                      className="h-7 w-7 rounded-full text-muted-foreground hover:text-foreground"
                      title={`Decline ${r.track.title}`}
                      aria-label={`Decline ${r.track.title}`}
                      onClick={() => remove(r.id)}
                    >
                      <X className="h-3.5 w-3.5" />
                    </Button>
                    <Button
                      variant="ghost"
                      size="icon-sm"
                      className="h-7 w-7 rounded-full text-muted-foreground hover:text-destructive"
                      title={`Block ${r.track.title}`}
                      aria-label={`Block ${r.track.title}`}
                      onClick={() => handleBlock(r)}
                    >
                      <Ban className="h-3.5 w-3.5" />
                    </Button>
                  </div>
                </li>
              ))}
            </ul>
          </section>
        )}
        {inJam ? (
          <JamUpNext />
        ) : count > 0 ? (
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
