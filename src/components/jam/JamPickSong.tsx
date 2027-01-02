import { Check, Plus } from "lucide-react";
import { LocalCover } from "@/components/library/LocalCover";
import { Button } from "@/components/ui/button";
import type { LocalTrack } from "@/lib/local/types";
import { formatDuration } from "@/lib/utils";

/** One song to add to the Jam. */
export function JamPickSong({ track, added, onAdd }: { track: LocalTrack; added: boolean; onAdd: () => void }) {
  return (
    <li className="flex items-center gap-3 rounded-lg px-2 py-1.5 hover:bg-accent/50">
      <LocalCover track={track} className="h-10 w-10 rounded-md" />
      <div className="min-w-0 flex-1">
        <p className="truncate text-sm font-medium">{track.title}</p>
        <p className="truncate text-xs text-muted-foreground">{track.artist}</p>
      </div>
      <span className="text-xs tabular-nums text-muted-foreground">{formatDuration(track.durationMs)}</span>
      <Button variant="ghost" size="icon-sm" className="rounded-full" aria-label={added ? `Add ${track.title} again` : `Add ${track.title}`} onClick={onAdd}>
        {added ? <Check className="text-primary" /> : <Plus />}
      </Button>
    </li>
  );
}
