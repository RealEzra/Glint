import { useState } from "react";
import { ArrowDown, ArrowUp, MoreHorizontal, Play, Plus, X } from "lucide-react";
import { JamPicker } from "@/components/jam/JamPicker";
import { JamCover } from "@/components/jam/JamCover";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import type { JamEntry } from "@/lib/jam/protocol";
import { formatDuration } from "@/lib/utils";
import { canAdd, hasControls, inTurn, helpsHost, useJamStore } from "@/store/jamStore";

function QueueRow({ song, index, count }: { song: JamEntry; index: number; count: number }) {
  const host = useJamStore(helpsHost);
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

/** How songs get into the queue, when it isn't just one after another. */
function useTurns(): string | null {
  const turns = useJamStore((s) => s.settings.turns);
  const aux = useJamStore((s) => s.aux !== null);
  return aux ? "One song each. Who picks next comes after the one whose song plays." : turns ? "You take turns: one song from each person." : null;
}

function AddButton({ onAdd }: { onAdd: () => void }) {
  const aux = useJamStore((s) => s.aux !== null);
  const picked = useJamStore((s) => s.queue.some((q) => q.by === s.you && !q.duel));
  return <Button variant="outline" size="sm" onClick={onAdd}><Plus /> {!aux ? "Add songs" : picked ? "Change my song" : "Pick my song"}</Button>;
}

const emptyText = (mayAdd: boolean) => (mayAdd ? "No songs are waiting. Add one, and everyone hears it next." : "No songs are waiting. Only the host adds songs here.");

/** The Jam's queue for other places that say what's up next. The player's own one waits while a Jam is on. */
export function JamUpNext() {
  const [adding, setAdding] = useState(false);
  const queue = useJamStore((s) => s.queue);
  const mayAdd = useJamStore(canAdd);
  const turns = useTurns();
  return (
    <section aria-label="Up next in the Jam">
      <div className="mb-2 flex items-center justify-between gap-3">
        <p className="min-w-0 text-xs text-muted-foreground">{turns ?? "Everyone in the Jam hears these."}</p>
        {mayAdd && <AddButton onAdd={() => setAdding(true)} />}
      </div>
      {queue.length === 0 ? (
        <p className="py-8 text-center text-sm text-muted-foreground">{emptyText(mayAdd)}</p>
      ) : (
        <ol className="-mx-4 sm:-mx-5">{queue.map((song, i) => <QueueRow key={song.id} song={song} index={i} count={queue.length} />)}</ol>
      )}
      {adding && mayAdd && <JamPicker onClose={() => setAdding(false)} />}
    </section>
  );
}

export function JamQueue({ onAdd }: { onAdd: (() => void) | null }) {
  const queue = useJamStore((s) => s.queue);
  const turns = useTurns();
  return (
    <Card className="overflow-hidden pb-2">
      <div className="flex items-center justify-between gap-3 px-4 pb-2 pt-4 sm:px-5">
        <div className="min-w-0">
          <h2 className="font-semibold">Up next</h2>
          {turns && <p className="text-xs text-muted-foreground">{turns}</p>}
        </div>
        {onAdd && <AddButton onAdd={onAdd} />}
      </div>
      {queue.length === 0 ? (
        <p className="px-4 pb-3 text-sm text-muted-foreground sm:px-5">{emptyText(onAdd !== null)}</p>
      ) : (
        <ol>{queue.map((song, i) => <QueueRow key={song.id} song={song} index={i} count={queue.length} />)}</ol>
      )}
    </Card>
  );
}
