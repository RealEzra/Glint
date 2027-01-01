import { Play, Shuffle } from "lucide-react";
import { Button } from "@/components/ui/button";
import type { LocalTrack } from "@/lib/local/types";
import { usePlayerStore } from "@/store/playerStore";

export const count = (n: number, one: string, many = `${one}s`) => `${n.toLocaleString()} ${n === 1 ? one : many}`;

export function totalTime(tracks: { durationMs: number }[]): string {
  const minutes = Math.round(tracks.reduce((sum, t) => sum + t.durationMs, 0) / 60_000);
  return minutes < 60 ? `${minutes} min` : `${Math.floor(minutes / 60)} hr ${minutes % 60} min`;
}

/** Play and Shuffle for a whole list. */
export function PlayButtons({ tracks }: { tracks: LocalTrack[] }) {
  const playLocalTracks = usePlayerStore((s) => s.playLocalTracks);
  const playable = tracks.filter((t) => !t.missing);
  return (
    <>
      <Button size="sm" className="rounded-full" disabled={playable.length === 0} onClick={() => void playLocalTracks(playable, { shuffle: false })}>
        <Play className="fill-current" /> Play
      </Button>
      <Button size="sm" variant="secondary" className="rounded-full" disabled={playable.length === 0} onClick={() => void playLocalTracks(playable, { shuffle: true })}>
        <Shuffle /> Shuffle
      </Button>
    </>
  );
}

export function PageHeader({ cover, kind, title, detail, children }: {
  cover: React.ReactNode; kind: string; title: string; detail: string; children: React.ReactNode;
}) {
  return (
    <div className="library-header flex items-end gap-4 sm:gap-5">
      {cover}
      <div className="min-w-0 flex-1 space-y-1.5">
        <p className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">{kind}</p>
        <h1 className="line-clamp-2 break-words text-xl font-bold tracking-tight sm:text-3xl">{title}</h1>
        <p className="text-xs text-muted-foreground sm:text-sm">{detail}</p>
        <div className="flex flex-wrap items-center gap-2 pt-1">{children}</div>
      </div>
    </div>
  );
}

export const HEADER_COVER = "h-28 w-28 rounded-2xl text-3xl shadow-lg sm:h-44 sm:w-44";
