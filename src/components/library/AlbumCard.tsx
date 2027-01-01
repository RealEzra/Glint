import { useState } from "react";
import { Loader2, Pause, Play } from "lucide-react";
import { LocalCover } from "@/components/library/LocalCover";
import { EqualizerBars } from "@/components/shared/EqualizerBars";
import type { LibraryAlbum } from "@/lib/local/libraryIndex";
import { cn } from "@/lib/utils";
import { usePlayerStore } from "@/store/playerStore";

interface AlbumCardProps {
  album: LibraryAlbum;
  /** The song that's on is from this album. */
  current: boolean;
  onOpen: () => void;
  /** May have to ask a server for the songs first. Says itself what went wrong. */
  onPlay: () => Promise<void>;
}

/** An album in the grid. Opening and playing are two buttons next to each other, so both work from the keyboard. */
export function AlbumCard({ album, current, onOpen, onPlay }: AlbumCardProps) {
  const isPlaying = usePlayerStore((s) => current && s.isPlaying);
  const togglePlay = usePlayerStore((s) => s.togglePlay);
  const [loading, setLoading] = useState(false);
  const unavailable = album.tracks.every((t) => t.missing);

  const play = async () => {
    if (loading) return;
    if (current) return void togglePlay();
    setLoading(true);
    try {
      await onPlay();
    } finally {
      setLoading(false);
    }
  };
  const Icon = loading ? Loader2 : isPlaying ? Pause : Play;

  return (
    <div className="album-card min-w-0">
      <div className="album-card-body">
        <button type="button" onClick={onOpen} aria-current={current || undefined} className="album-card-open block w-full cursor-pointer text-left">
          <LocalCover track={album.tracks[0]} className="album-card-cover aspect-square w-full rounded-2xl text-2xl" />
          <span className={cn("block truncate pt-1.5 text-sm font-medium", current && "text-primary")}>{album.title}</span>
          <span className="block truncate text-xs text-muted-foreground">{album.artist}</span>
        </button>
        <div className="pointer-events-none absolute inset-x-0 top-0 aspect-square">
          {current && (
            <span className="absolute bottom-2 left-2 flex h-7 items-center rounded-full bg-background/85 px-2.5">
              <EqualizerBars playing={isPlaying} bars={3} className="h-3" />
              <span className="sr-only">{isPlaying ? "Playing" : "Paused"}</span>
            </span>
          )}
          <button
            type="button"
            onClick={() => void play()}
            disabled={unavailable}
            aria-busy={loading}
            aria-label={`${loading ? "Loading" : isPlaying ? "Pause" : current ? "Resume" : "Play"} ${album.title} by ${album.artist}`}
            data-shown={loading || undefined}
            className="album-card-play pointer-events-auto absolute bottom-2 right-2 flex h-11 w-11 cursor-pointer items-center justify-center rounded-full bg-primary text-primary-foreground shadow-lg"
          >
            <Icon className={cn("h-5 w-5", loading ? "animate-spin" : "fill-current", Icon === Play && "translate-x-px")} />
          </button>
        </div>
      </div>
    </div>
  );
}
