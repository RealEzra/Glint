import { EyeOff, MoreHorizontal, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { appOf } from "@/lib/history/countedApps";
import type { ListeningRecord } from "@/lib/history/types";
import { useExtrasStore } from "@/store/extrasStore";
import { useMessageStore } from "@/store/messageStore";

/** What can be done with one play in Stats. */
export function PlayMenu({ play }: { play: ListeningRecord }) {
  const { removePlay, setAppCounts } = useExtrasStore.getState();
  const { show } = useMessageStore.getState();
  const app = appOf(play.source);
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button variant="ghost" size="icon-sm" className="-mr-1.5 h-7 w-7 shrink-0 rounded-full text-muted-foreground" aria-label={`More for ${play.name}`}>
          <MoreHorizontal className="h-3.5 w-3.5" />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end">
        <DropdownMenuItem onSelect={() => show(`Removed a play of “${play.name}”`, { undo: removePlay(play) })}>
          <Trash2 /> Remove this play
        </DropdownMenuItem>
        {app && (
          <DropdownMenuItem
            onSelect={() => {
              setAppCounts(app, false);
              show(`${app} doesn't count anymore`, { undo: () => setAppCounts(app, true) });
            }}
          >
            <EyeOff /> <span className="max-w-56 truncate">Don't count {app}</span>
          </DropdownMenuItem>
        )}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
