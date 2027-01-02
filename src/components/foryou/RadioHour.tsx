import { type CSSProperties, useEffect, useState } from "react";
import { ListPlus, Loader2, Play, Radio, RefreshCw, Shuffle, X } from "lucide-react";
import { useTint, useTrackCover } from "@/components/foryou/tint";
import { LocalCover } from "@/components/library/LocalCover";
import { NameDialog } from "@/components/library/NameDialog";
import { Button } from "@/components/ui/button";
import { type RadioSong, startTimes } from "@/lib/foryou/radioHour";
import { canPlayLocal } from "@/lib/runtime";
import { cn } from "@/lib/utils";
import { useExtrasStore } from "@/store/extrasStore";
import { useLibraryStore } from "@/store/libraryStore";
import { useMessageStore } from "@/store/messageStore";
import { usePlayerStore } from "@/store/playerStore";
import { useProgramStore } from "@/store/programStore";
import { useRadioStore } from "@/store/radioStore";

/** Before that, there's nothing to look back on. */
const ENOUGH_PLAYS = 60;
const ENOUGH_SONGS = 20;
const LOOK_MS = 10_000;

const clock = (ms: number) => new Date(ms).toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" });

function RadioRow({ idea, at, index, state, onSwap }: { idea: RadioSong; at: number | null; index: number; state: "waits" | "now" | "over"; onSwap?: () => void }) {
  const { track } = idea.song;
  return (
    <li className="radio-row" data-state={state} aria-current={state === "now" || undefined} style={{ "--row": Math.min(index, 16) } as CSSProperties}>
      <time className="radio-time">{state === "now" ? "On air" : at !== null && clock(at)}</time>
      <LocalCover track={track} className="list-cover h-11 w-11" />
      <div className="min-w-0 flex-1">
        <p className="text-sm font-semibold leading-snug">{idea.title}</p>
        <p className="truncate text-sm">{track.title}<span className="text-muted-foreground"> · {track.artist}</span></p>
        <p className="text-xs leading-snug text-muted-foreground">{idea.text}</p>
      </div>
      {onSwap && (
        <Button variant="ghost" size="icon-sm" className="rounded-full" aria-label={`Swap ${track.title} for another song`} title="Swap for another song" onClick={onSwap}><Shuffle /></Button>
      )}
    </li>
  );
}

function Rundown({ hour }: { hour: RadioSong[] }) {
  const { program, busy, make, swap, play } = useRadioStore();
  const place = useProgramStore((s) => (program && s.songs === program ? s.place : -1));
  const onAir = useProgramStore((s) => program !== null && s.songs === program);
  const createPlaylist = useLibraryStore((s) => s.createPlaylist);
  const [naming, setNaming] = useState(false);
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), LOOK_MS);
    return () => window.clearInterval(timer);
  }, []);
  const starts = startTimes(hour);
  // While it's on, the times go by where the song is. Before that, as if it began now.
  const from = place >= 0 ? now - starts[place] - usePlayerStore.getState().progressMs : now;
  const end = from + starts[starts.length - 1] + hour[hour.length - 1].song.track.durationMs;
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        {!onAir && <button type="button" className="fy-button" onClick={() => void play()}><Play className="fill-current" /> Go on air</button>}
        {!onAir && <button type="button" className="fy-button-soft" disabled={busy} onClick={() => void make()}><RefreshCw className={cn(busy && "animate-spin")} /> Another show</button>}
        <button type="button" className="fy-button-soft" onClick={() => setNaming(true)}><ListPlus /> Save as playlist</button>
        <p className="text-sm tabular-nums opacity-85">{onAir ? `On air until ${clock(end)}` : `${hour.length} songs, until ${clock(end)}`}</p>
      </div>
      <ol aria-label="What's on" className="grid grid-cols-1 rounded-2xl bg-card p-2 text-card-foreground sm:p-3">
        {hour.map((idea, i) => (
          <RadioRow
            key={idea.song.track.path} idea={idea} index={i} at={place > i ? null : from + starts[i]}
            state={onAir && i === place ? "now" : onAir && i < place ? "over" : "waits"}
            onSwap={onAir ? undefined : () => void (swap(i) || useMessageStore.getState().show("No other song fits here"))}
          />
        ))}
      </ol>
      {naming && (
        <NameDialog
          title="Save as playlist"
          initial={`Hour of ${new Date().toLocaleDateString(undefined, { month: "long", day: "numeric" })}`}
          action="Save"
          onSubmit={(name) => createPlaylist(name, hour.map((i) => i.song.track)) && useMessageStore.getState().show(`Saved as “${name}”`)}
          onClose={() => setNaming(false)}
        />
      )}
    </div>
  );
}

/** A show of about an hour from someone's own history, with a line about each song while it plays. */
export function RadioHour() {
  const enough = useExtrasStore((s) => s.listeningHistory.length >= ENOUGH_PLAYS);
  const songs = useLibraryStore((s) => s.tracks.length);
  const { hour, busy, failed, make, close } = useRadioStore();
  const tint = useTint(useTrackCover(hour?.[0].song.track), "orange");
  if (!canPlayLocal() || !enough || songs < ENOUGH_SONGS) return null;
  return (
    <section aria-labelledby="fy-radio" className="fy-card flex flex-col gap-5 p-5 sm:p-7" style={tint}>
      <div className="flex items-start justify-between gap-3">
        <div className="space-y-1">
          <h2 id="fy-radio" className="flex items-center gap-2.5 text-2xl font-bold tracking-tight"><Radio aria-hidden className="h-6 w-6 shrink-0" /> Your hour of radio</h2>
          <p className="max-w-prose text-sm opacity-85">A show made from your own listening: what you played a year ago, what you forgot, and something you never heard. The player tells you why each song is on.</p>
        </div>
        {hour && <button type="button" aria-label="Close the show" title="Close" className="fy-icon-button fy-button-soft p-0" onClick={close}><X /></button>}
      </div>
      {failed && <p role="status" className="text-sm">There isn't enough to tell about your songs yet. Try again after a few more weeks of listening.</p>}
      {hour ? <Rundown hour={hour} /> : (
        <button type="button" className="fy-button fy-button-big self-start" disabled={busy} onClick={() => void make()}>{busy ? <Loader2 className="animate-spin" /> : <Radio />} Make my show</button>
      )}
    </section>
  );
}
