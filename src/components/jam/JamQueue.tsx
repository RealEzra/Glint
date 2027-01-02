import { ArrowDown, ArrowUp, MoreHorizontal, Play, Plus, X } from "lucide-react";
import { JamCover } from "@/components/jam/JamCover";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import type { JamEntry } from "@/lib/jam/protocol";
import { formatDuration } from "@/lib/utils";
import { hasControls, inTurn, isHost, useJamStore } from "@/store/jamStore";

function QueueRow({ song, index, count }: { song: JamEntry; index: number; count: number }) {
  const host = useJamStore(isHost);
  const controls = useJamStore(hasControls);
  const turns = useJamStore(inTurn);
  const mine = useJamStore((s) => s.you === song.by);
  const { send } = useJamStore.getState();
  const canMove = host && !turns && count > 1;
  const remove = () => send({ type: "remove", id: song.id });
  return (
    <li className="flex items-center gap-3 px-4 py-2 sm:px-5">
      <JamCover song={song} className="h-10 w-10 rounded-md" />
      <div className="min-w-0 flex-1">
        <p className="truncate text-sm font-medium">{song.title}</p>
        <p className="truncate text-xs text-muted-foreground">{song.artist && `${song.artist} · `}{mine ? "you" : song.byName}{song.duel && " · won a duel"}</p>
      </div>
      <span className="text-xs tabular-nums text-muted-foreground">{formatDuration(song.durationMs)}</span>
      {controls || canMove ? (
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button variant="ghost" size="icon-sm" className="-mr-1.5 rounded-full" aria-label={`Options for ${song.title}`}><MoreHorizontal /></Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end">
            {controls && <DropdownMenuItem onSelect={() => send({ type: "playNow", id: song.id })}><Play /> Play now</DropdownMenuItem>}
            {canMove && index > 0 && <DropdownMenuItem onSelect={() => send({ type: "move", id: song.id, to: index - 1 })}><ArrowUp /> Move up</DropdownMenuItem>}
            {canMove && index < count - 1 && <DropdownMenuItem onSelect={() => send({ type: "move", id: song.id, to: index + 1 })}><ArrowDown /> Move down</DropdownMenuItem>}
            {(host || mine) && <DropdownMenuItem onSelect={remove}><X /> Remove</DropdownMenuItem>}
          </DropdownMenuContent>
        </DropdownMenu>
      ) : (
        mine && <Button variant="ghost" size="icon-sm" className="-mr-1.5 rounded-full" aria-label={`Remove ${song.title}`} onClick={remove}><X /></Button>
      )}
    </li>
  );
}

export function JamQueue({ onAdd }: { onAdd: (() => void) | null }) {
  const queue = useJamStore((s) => s.queue);
  const turns = useJamStore((s) => s.settings.turns);
  const aux = useJamStore((s) => s.aux !== null);
  const picked = useJamStore((s) => s.queue.some((q) => q.by === s.you && !q.duel));
  return (
    <Card className="overflow-hidden pb-2">
      <div className="flex items-center justify-between gap-3 px-4 pb-2 pt-4 sm:px-5">
        <div className="min-w-0">
          <h2 className="font-semibold">Up next</h2>
          {aux && <p className="text-xs text-muted-foreground">One song each. Who picks next comes after the one whose song plays.</p>}
          {turns && <p className="text-xs text-muted-foreground">You take turns: one song from each person.</p>}
        </div>
        {onAdd && <Button variant="outline" size="sm" onClick={onAdd}><Plus /> {!aux ? "Add songs" : picked ? "Change my song" : "Pick my song"}</Button>}
      </div>
      {queue.length === 0 ? (
        <p className="px-4 pb-3 text-sm text-muted-foreground sm:px-5">{onAdd ? "No songs are waiting. Add one, and everyone hears it next." : "No songs are waiting. Only the host adds songs here."}</p>
      ) : (
        <ol>{queue.map((song, i) => <QueueRow key={song.id} song={song} index={i} count={queue.length} />)}</ol>
      )}
    </Card>
  );
}
