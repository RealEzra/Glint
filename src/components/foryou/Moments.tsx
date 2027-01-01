import { useMemo, useState } from "react";
import { Clapperboard, Flag, Pencil, Play, Plus, Square, Trash2 } from "lucide-react";
import { MomentDialog } from "@/components/foryou/MomentDialog";
import { canFilm, MomentsVideo } from "@/components/foryou/MomentsVideo";
import { useTint, useTrackCover } from "@/components/foryou/tint";
import { LocalCover } from "@/components/library/LocalCover";
import { useTrackFinder } from "@/components/library/useLibrary";
import { useVideoConfig } from "@/components/shared/LyricVideo";
import { Button } from "@/components/ui/button";
import type { Moment } from "@/lib/foryou/moments";
import { count } from "@/lib/history/yearReview";
import type { LocalTrack } from "@/lib/local/types";
import { formatDuration } from "@/lib/utils";
import { libraryCopy } from "@/store/djStore";
import { useMessageStore } from "@/store/messageStore";
import { useMomentsStore } from "@/store/momentsStore";
import { usePlayerStore } from "@/store/playerStore";
import { useReelStore } from "@/store/reelStore";

const FIRST_SHOWN = 8;

function MomentCard({ moment, track, playing, onEdit }: { moment: Moment; track: LocalTrack | null; playing: boolean; onEdit: () => void }) {
  const remove = useMomentsStore((s) => s.remove);
  const play = useReelStore((s) => s.play);
  const stop = useReelStore((s) => s.stop);
  const togglePlay = usePlayerStore((s) => s.togglePlay);
  const isPlaying = usePlayerStore((s) => s.isPlaying);
  const gone = !track || Boolean(track.missing);
  const tint = useTint(useTrackCover(track), "rose");

  const deleteIt = () => {
    try {
      const undo = remove(moment.id);
      useMessageStore.getState().show(`Removed a moment of “${moment.title}”`, { undo });
    } catch (err) {
      useMessageStore.getState().showError((err as Error).message);
    }
  };
  const stopIt = () => {
    stop();
    if (usePlayerStore.getState().isPlaying) void togglePlay();
  };

  return (
    <li className="fy-card fy-moment group flex min-w-0 flex-col" data-gone={gone || undefined} data-playing={playing || undefined} style={tint}>
      <div className="flex items-center gap-3 p-3">
        <button
          type="button"
          disabled={gone}
          onClick={() => (playing ? stopIt() : void play([{ moment, track: track! }]))}
          aria-label={playing ? `Stop ${moment.title}` : `Play this moment of ${moment.title}`}
          className="fy-moment-play relative h-16 w-16 shrink-0 cursor-pointer overflow-hidden rounded-xl disabled:cursor-default"
        >
          <LocalCover track={track ?? undefined} className="h-full w-full rounded-none" />
          {!gone && <span className="absolute inset-0 flex items-center justify-center bg-black/35">{playing ? <Square className="h-5 w-5 fill-current" /> : <Play className="ml-0.5 h-6 w-6 fill-current" />}</span>}
        </button>
        <div className="min-w-0 flex-1">
          <p className="truncate text-sm font-semibold">{moment.title}</p>
          <p className="truncate text-xs opacity-85">{moment.artist}</p>
          <p className="mt-1 text-xs tabular-nums opacity-85">{formatDuration(moment.startMs)} – {formatDuration(moment.startMs + moment.lengthMs)}</p>
        </div>
      </div>
      <div className="mt-auto flex min-h-10 items-center gap-1 pb-2 pl-3 pr-2">
        <p className="line-clamp-2 min-w-0 flex-1 text-xs">{gone ? "Not in your library right now" : moment.note && `“${moment.note}”`}</p>
        {!gone && <button type="button" className="fy-icon-button" aria-label={`Change this moment of ${moment.title}`} title="Change" onClick={onEdit}><Pencil /></button>}
        <button type="button" className="fy-icon-button" aria-label={`Remove this moment of ${moment.title}`} title="Remove" onClick={deleteIt}><Trash2 /></button>
      </div>
      {playing && <span aria-hidden key={moment.id} className="fy-moment-time" style={{ animationDuration: `${moment.lengthMs}ms`, animationPlayState: isPlaying ? "running" : "paused" }} />}
    </li>
  );
}

/** The favorite parts of songs, alone or one after another. */
export function Moments() {
  const moments = useMomentsStore((s) => s.moments);
  const finder = useTrackFinder();
  const playingTrack = usePlayerStore((s) => s.track);
  const current = useMemo(() => libraryCopy(playingTrack, finder), [playingTrack, finder]);
  const reel = useReelStore((s) => s.playing);
  const index = useReelStore((s) => s.index);
  const play = useReelStore((s) => s.play);
  const [open, setOpen] = useState<{ track: LocalTrack; moment?: Moment; positionMs?: number } | null>(null);
  const [filming, setFilming] = useState(false);
  const [showAll, setShowAll] = useState(false);

  const songs = useMemo(() => finder.resolve(moments).map(({ track }, i) => ({ moment: moments[i], track })), [finder, moments]);
  const playable = songs.flatMap(({ moment, track }) => (track && !track.missing ? [{ moment, track }] : []));
  const filmable = playable.filter(canFilm);
  const videoConfig = useVideoConfig(filmable.length > 0);
  const shown = showAll ? songs : songs.slice(0, FIRST_SHOWN);
  const saveNow = current && (
    <Button variant="outline" size="sm" className="rounded-full" onClick={() => setOpen({ track: current, positionMs: usePlayerStore.getState().progressMs })}>
      <Plus /> Save this moment
    </Button>
  );

  return (
    <section aria-labelledby="fy-moments" className="space-y-3">
      <div className="flex min-h-9 flex-wrap items-center justify-between gap-2 px-1">
        <h2 id="fy-moments" className="text-lg font-semibold tracking-tight">Moments</h2>
        <div className="flex flex-wrap gap-2">
          {moments.length > 0 && saveNow}
          {filmable.length > 0 && videoConfig && (
            <Button variant="outline" size="sm" className="rounded-full" onClick={() => setFilming(true)}>
              <Clapperboard /> Make a video
            </Button>
          )}
          {playable.length > 1 && (
            <Button size="sm" className="rounded-full" onClick={() => void play(playable)}>
              <Play className="fill-current" /> Play all
            </Button>
          )}
        </div>
      </div>
      {moments.length === 0 ? (
        <div className="fy-empty">
          <Flag aria-hidden className="h-7 w-7 shrink-0 text-primary" />
          <div className="min-w-0 flex-1">
            <p className="text-sm font-medium">Keep the best seconds of a song</p>
            <p className="text-sm text-muted-foreground">
              {current ? "Save the part you love, then play all of them back to back." : "Play a song from your library. When your favorite part comes, save it here, then play all of them back to back."}
            </p>
          </div>
          {saveNow}
        </div>
      ) : (
        <>
          {reel.length > 1 && <p role="status" className="px-1 text-sm text-muted-foreground">Playing moment {index + 1} of {reel.length}</p>}
          <ul className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
            {shown.map(({ moment, track }) => (
              <MomentCard key={moment.id} moment={moment} track={track} playing={reel[index]?.id === moment.id} onEdit={() => track && setOpen({ track, moment })} />
            ))}
          </ul>
          {shown.length < songs.length && <Button variant="ghost" size="sm" className="w-full" onClick={() => setShowAll(true)}>Show all {count(songs.length, "moment")}</Button>}
        </>
      )}
      {filming && videoConfig && <MomentsVideo songs={filmable} config={videoConfig} onClose={() => setFilming(false)} />}
      {open && <MomentDialog {...open} onClose={() => setOpen(null)} />}
    </section>
  );
}
