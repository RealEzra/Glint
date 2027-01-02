import { useEffect, useState } from "react";
import { Check, Dices, Swords } from "lucide-react";
import { JamCover } from "@/components/jam/JamCover";
import { JamPicker } from "@/components/jam/JamPicker";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { DUEL_PEOPLE, DUEL_THEMES, type DuelTheme, samePick, themeText } from "@/lib/jam/duel";
import type { JamDuel as Duel, JamSong } from "@/lib/jam/protocol";
import { cn, formatDuration } from "@/lib/utils";
import { hasControls, useJamStore } from "@/store/jamStore";

const anyOf = <T,>(list: readonly T[]): T => list[Math.floor(Math.random() * list.length)];

function TimeLeft({ until }: { until: number }) {
  const [left, setLeft] = useState(() => useJamStore.getState().timeLeft(until));
  useEffect(() => {
    const look = () => setLeft(useJamStore.getState().timeLeft(until));
    look();
    const timer = window.setInterval(look, 500);
    return () => window.clearInterval(timer);
  }, [until]);
  return <span role="timer" className="shrink-0 text-sm tabular-nums text-muted-foreground">{formatDuration(Math.ceil(left / 1000) * 1000)}</span>;
}

/** Two people and a theme. Both begin as a draw, since choosing is the slow part. */
function StartDialog({ onClose }: { onClose: () => void }) {
  const members = useJamStore((s) => s.members);
  const send = useJamStore((s) => s.send);
  const ready = members.filter((m) => m.here && m.duels);
  const draw = (): number[] => {
    const first = anyOf(ready);
    return first ? [first.id, anyOf(ready.filter((m) => m !== first))?.id] : [];
  };
  const [two, setTwo] = useState(draw);
  const [theme, setTheme] = useState<DuelTheme>(() => anyOf(DUEL_THEMES));
  // The one who was chosen longest ago makes room
  const choose = (id: number) => setTwo((now) => (now.includes(id) ? now : [now[1], id]));
  const chip = "h-9 cursor-pointer rounded-full border px-3 text-sm transition-colors hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring aria-pressed:border-primary aria-pressed:bg-primary/15";
  const there = two.every((id) => ready.some((m) => m.id === id));
  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="flex max-h-[min(40rem,calc(100dvh-2rem))] flex-col overflow-hidden">
        <DialogHeader>
          <DialogTitle>Start a song duel</DialogTitle>
          <DialogDescription>Both pick a song for the theme, and the others vote which one plays next.</DialogDescription>
        </DialogHeader>
        <div className="-mx-2 min-h-0 flex-1 space-y-4 overflow-y-auto px-2 py-1">
          <div role="group" aria-label="Who picks" className="flex flex-wrap gap-2">
            {ready.map((m) => <button key={m.id} type="button" aria-pressed={two.includes(m.id)} onClick={() => choose(m.id)} className={cn(chip, "max-w-full truncate")}>{m.name}</button>)}
          </div>
          <div role="group" aria-label="A song with" className="space-y-2">
            <p className="text-sm font-medium">A song with</p>
            <div className="flex flex-wrap gap-2">
              {DUEL_THEMES.map((id) => <button key={id} type="button" aria-pressed={theme === id} onClick={() => setTheme(id)} className={chip}>{themeText(id)}</button>)}
            </div>
          </div>
        </div>
        <div className="flex flex-wrap justify-end gap-2">
          <Button variant="outline" onClick={() => { setTwo(draw()); setTheme(anyOf(DUEL_THEMES)); }}><Dices /> Draw again</Button>
          <Button disabled={!there} onClick={() => send({ type: "duel", theme, by: [two[0], two[1]] }) && onClose()}><Swords /> Start</Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}

function Pick({ duel, side, song, name, vote, onVote }: { duel: Duel; side: 0 | 1; song: JamSong | null; name: string; vote: 0 | 1 | null; onVote: ((side: 0 | 1) => void) | null }) {
  const won = duel.result?.winners.includes(side);
  return (
    <li className={cn("flex min-w-0 items-center gap-3 rounded-xl border p-3 transition-opacity", won && "border-primary bg-primary/10", duel.result && !won && "opacity-60")}>
      {song && <JamCover song={song} className="h-12 w-12 rounded-lg" />}
      <div className="min-w-0 flex-1">
        <p className="truncate text-sm font-medium">{song ? song.title : "No song"}</p>
        <p className="truncate text-xs text-muted-foreground">{song ? `${song.artist && `${song.artist} · `}${name}` : `${name} didn't pick one in time`}</p>
      </div>
      {duel.result && song && <b aria-label={`${duel.result.votes[side]} votes`} className="text-lg tabular-nums">{duel.result.votes[side]}</b>}
      {onVote && <Button size="sm" variant={vote === side ? "default" : "outline"} aria-pressed={vote === side} onClick={() => onVote(side)}>{vote === side && <Check />} Vote</Button>}
    </li>
  );
}

function ending(duel: Duel, names: [string, string]): string {
  const { winners } = duel.result!;
  if (duel.songs && samePick(duel.songs)) return "They had the same idea, so there's nothing to vote on. It plays next.";
  if (winners.length === 2) return "It's a tie, so both songs play next.";
  const [side] = winners;
  return `${names[side]} ${names[side] === "You" ? "win" : "wins"}, and “${duel.songs?.[side]?.title}” plays next.`;
}

function Running({ duel }: { duel: Duel }) {
  const you = useJamStore((s) => s.you);
  const members = useJamStore((s) => s.members);
  const controls = useJamStore(hasControls);
  const send = useJamStore((s) => s.send);
  const [choosing, setChoosing] = useState(false);
  const vote = useJamStore((s) => (s.duelVote?.until === duel.until ? s.duelVote.side : null));
  const mine = you === duel.by[0] ? 0 : you === duel.by[1] ? 1 : null;
  const names = duel.by.map((id) => (id === you ? "You" : members.find((m) => m.id === id)?.name ?? "Someone")) as [string, string];
  const picking = duel.phase === "picking";
  const pick = (song: JamSong) => send({ type: "duelPick", song });
  useEffect(() => {
    if (!picking) setChoosing(false);
  }, [picking]);
  return (
    <Card className="space-y-4 p-4 sm:p-5">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <h2 className="flex items-center gap-2 font-semibold"><Swords aria-hidden className="h-4 w-4 shrink-0 text-primary" /><span className="min-w-0 break-words">{names[0]} against {names[1] === "You" ? "you" : names[1]}</span></h2>
          <p className="text-sm text-muted-foreground">A song with {themeText(duel.theme)}</p>
        </div>
        {duel.phase !== "over" && <TimeLeft until={duel.until} />}
      </div>
      {duel.songs ? (
        <ul className="grid gap-2 sm:grid-cols-2">
          {([0, 1] as const).map((side) => (
            <Pick
              key={side}
              duel={duel}
              side={side}
              song={duel.songs![side]}
              name={names[side]}
              vote={vote}
              onVote={duel.phase === "voting" && mine === null ? useJamStore.getState().voteDuel : null}
            />
          ))}
        </ul>
      ) : (
        <ul className="flex flex-wrap gap-x-4 gap-y-1 text-sm">
          {names.map((name, side) => (
            <li key={side} className="flex items-center gap-1.5 text-muted-foreground">
              <b className="font-medium text-foreground">{name}</b> {duel.picked[side] ? <><Check aria-hidden className="h-3.5 w-3.5 text-primary" /> ready</> : "still choosing"}
            </li>
          ))}
        </ul>
      )}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p role="status" className="text-sm">
          {duel.phase === "over" ? ending(duel, names)
            : picking ? (mine === null ? "You vote once both have picked." : duel.picked[mine] ? "Nobody sees your song until the other one is ready." : "Pick your song. Nobody sees it until both are ready.")
            : mine === null ? `Which one do you want to hear? ${duel.voted.length} voted.` : `The others are voting. ${duel.voted.length} voted.`}
        </p>
        <div className="flex gap-2">
          {duel.phase !== "over" && (controls || mine !== null) && <Button variant="ghost" size="sm" onClick={() => send({ type: "duelEnd" })}>Call it off</Button>}
          {picking && mine !== null && <Button size="sm" variant={duel.picked[mine] ? "outline" : "default"} onClick={() => setChoosing(true)}>{duel.picked[mine] ? "Change my song" : "Pick my song"}</Button>}
        </div>
      </div>
      {choosing && picking && <JamPicker duel={{ theme: duel.theme, pick }} onClose={() => setChoosing(false)} />}
    </Card>
  );
}

/** Two people against each other with one song each. Only where the server knows duels, and with enough people who do. */
export function JamDuel() {
  const duel = useJamStore((s) => s.duel);
  const can = useJamStore((s) => hasControls(s) && s.members.filter((m) => m.here && m.duels).length >= DUEL_PEOPLE);
  const [starting, setStarting] = useState(false);
  if (duel) return <Running duel={duel} />;
  if (duel === undefined || !can) return null;
  return (
    <Card className="flex flex-wrap items-center justify-between gap-3 p-4 sm:px-5">
      <div className="min-w-0 flex-1 basis-56">
        <h2 className="flex items-center gap-2 font-semibold"><Swords aria-hidden className="h-4 w-4 shrink-0 text-primary" />Song duel</h2>
        <p className="text-sm text-muted-foreground">One theme, two songs, and everyone else decides.</p>
      </div>
      <Button variant="outline" size="sm" onClick={() => setStarting(true)}>Start a duel</Button>
      {starting && <StartDialog onClose={() => setStarting(false)} />}
    </Card>
  );
}
