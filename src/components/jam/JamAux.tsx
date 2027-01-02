import { Cable, Plus, Star } from "lucide-react";
import { AuxBow } from "@/components/jam/AuxBow";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { count } from "@/lib/history/yearReview";
import { auxTie } from "@/lib/jam/auxTie";
import { MOST_STARS } from "@/lib/jam/protocol";
import { whoIsNext } from "@/lib/jam/turns";
import { cn } from "@/lib/utils";
import { useJamStore } from "@/store/jamStore";

const ALL_STARS = Array.from({ length: MOST_STARS }, (_, i) => i + 1);

/** Gives the song 1 to 5 stars. They can be changed until it's over. */
function Stars({ song }: { song: number }) {
  const score = useJamStore((s) => s.score);
  const given = useJamStore((s) => (s.given?.song === song ? s.given.stars : 0));
  return (
    <div role="group" aria-label="Score this song" className="flex">
      {ALL_STARS.map((stars) => (
        <button
          key={stars}
          type="button"
          aria-label={stars === 1 ? "1 star" : `${stars} stars`}
          aria-pressed={given === stars}
          onClick={() => score(stars)}
          className="flex h-10 w-10 cursor-pointer items-center justify-center rounded-full hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          <Star className={cn("h-6 w-6", stars <= given ? "fill-primary text-primary" : "text-muted-foreground")} />
        </button>
      ))}
    </div>
  );
}

/** Someone without a song is passed over, so they're told in time. */
function NextUp({ by, onPick }: { by: number; onPick: (() => void) | null }) {
  const members = useJamStore((s) => s.members);
  const queue = useJamStore((s) => s.queue);
  const you = useJamStore((s) => s.you);
  const next = whoIsNext(members, queue, by);
  if (!next) return null;
  if (next.member.id !== you || next.ready) {
    return <p className="text-sm text-muted-foreground">Next: <b className="font-medium text-foreground">{next.member.id === you ? "you" : next.member.name}</b>{!next.ready && ", still choosing"}</p>;
  }
  return (
    <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-primary/40 px-3 py-2">
      <p role="status" className="text-sm font-medium">You're next. Pick a song before this one ends.</p>
      {onPick && <Button size="sm" onClick={onPick}><Plus /> Pick my song</Button>}
    </div>
  );
}

/** Who has the aux, a score for their song, and how everyone is doing. */
export function JamAux({ onPick }: { onPick: (() => void) | null }) {
  const aux = useJamStore((s) => s.aux);
  const song = useJamStore((s) => s.now?.song);
  const you = useJamStore((s) => s.you);
  const others = useJamStore((s) => s.members.filter((m) => m.here && m.id !== s.now?.song.by).length);
  if (!aux) return null;
  const mine = song?.by === you;
  const scored = aux.scored.length;
  const tie = auxTie(aux.board);
  return (
    <Card className="space-y-4 p-4 sm:p-5">
      <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
        <div className="min-w-0">
          <h2 className="flex items-center gap-2 font-semibold"><Cable aria-hidden className="h-4 w-4 shrink-0 text-primary" />{!song ? "Who takes the aux?" : mine ? "You have the aux" : `${song.byName} has the aux`}</h2>
          <p className="text-sm text-muted-foreground">
            {!song ? "Pick a song, and the others score it." : mine ? "The others are scoring your song. You'll see it when it's over." : "How's this song? The score is a secret until it's over."}
          </p>
        </div>
        {song && !mine && <Stars song={song.id} />}
      </div>
      {song && others > 0 && <p className="text-xs tabular-nums text-muted-foreground">{scored} of {Math.max(others, scored)} scored it</p>}
      {song && !song.duel && <NextUp by={song.by} onPick={onPick} />}
      {aux.last && <p role="status" className="rounded-xl bg-primary/10 px-3 py-2 text-sm">“{aux.last.title}” from {aux.last.byName} got <b className="tabular-nums">{aux.last.stars}</b> {aux.last.stars === 1 ? "star" : "stars"}.</p>}
      {aux.board.length > 0 && (
        <ol aria-label="Scores" className="space-y-1.5">
          {aux.board.map((person, i) => (
            <li key={person.id} className="flex items-center gap-3 text-sm">
              <span className="w-5 text-right font-semibold tabular-nums text-muted-foreground">{i + 1}</span>
              <span className="min-w-0 flex-1 truncate font-medium">{person.name}{person.id === you && <span className="text-xs font-normal text-muted-foreground"> you</span>}</span>
              <span className="text-xs tabular-nums text-muted-foreground">{count(person.songs, "song")}</span>
              <span className="flex w-12 items-center justify-end gap-1 font-semibold tabular-nums">{person.stars}<Star aria-label="stars" className="h-3.5 w-3.5 fill-primary text-primary" /></span>
            </li>
          ))}
        </ol>
      )}
      {tie && <AuxBow tie={tie} />}
    </Card>
  );
}
