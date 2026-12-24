import { useRef } from "react";
import { ArrowDown, ArrowUp, Heart, Trash2 } from "lucide-react";
import { LocalCover } from "@/components/library/LocalCover";
import { SongMenu } from "@/components/library/SongMenu";
import { useFavorites } from "@/components/library/useLibrary";
import { VirtualRows } from "@/components/library/VirtualRows";
import { DragHandle } from "@/components/shared/DragHandle";
import { EqualizerBars } from "@/components/shared/EqualizerBars";
import { Button } from "@/components/ui/button";
import { DropdownMenuItem, DropdownMenuSeparator } from "@/components/ui/dropdown-menu";
import { useDragReorder } from "@/hooks/useDragReorder";
import type { LocalTrack } from "@/lib/local/types";
import { cn, formatDuration } from "@/lib/utils";
import { useLibraryStore } from "@/store/libraryStore";
import { usePlayerStore } from "@/store/playerStore";

const ROW_HEIGHT = 60;

export interface SongEntry {
  track: LocalTrack;
  /** A playlist entry whose file is gone. */
  lost?: boolean;
}

interface SongListProps {
  songs: SongEntry[];
  /** Shows only this many. Playing one still queues the whole list. */
  limit?: number;
  onNewPlaylist: (tracks: LocalTrack[]) => void;
  /** Shows track numbers instead of covers, for album pages. */
  numbered?: boolean;
  /** Playlist editing. */
  onRemove?: (index: number) => void;
  onMove?: (from: number, to: number) => void;
}

export function SongList({ songs, limit = Infinity, onNewPlaylist, numbered, onRemove, onMove }: SongListProps) {
  const favorites = useFavorites();
  const toggleFavorite = useLibraryStore((s) => s.toggleFavorite);
  const playLocalTracks = usePlayerStore((s) => s.playLocalTracks);
  const playingPath = usePlayerStore((s) => (s.localActive ? s.track?.queueUid : undefined));
  const isPlaying = usePlayerStore((s) => s.isPlaying);

  const indexAt = useRef<((clientY: number) => number) | null>(null);
  const reorder = useDragReorder((y) => indexAt.current?.(y) ?? 0, (from, to) => onMove?.(from, to));

  const playFrom = (index: number) => {
    const playable = songs.filter((s) => !s.lost && !s.track.missing);
    const startIndex = playable.indexOf(songs[index]);
    if (startIndex >= 0) void playLocalTracks(playable.map((s) => s.track), { startIndex });
  };

  const renderRow = (index: number) => {
    const entry = songs[index];
    if (!entry) return null;
    const { track, lost } = entry;
    const unavailable = lost || track.missing;
    const current = playingPath === track.path;
    const saved = favorites.get(track.path);
    const playing = current && <EqualizerBars playing={isPlaying} bars={3} className="h-3" />;

    return (
      <div
        className={cn(
          "group flex h-[56px] items-center gap-1 rounded-xl border border-transparent pl-2 pr-1 transition-colors hover:bg-accent/60",
          current && "bg-primary/10",
          reorder.isDragged(index) && "opacity-50",
          reorder.isTarget(index) && "border-primary bg-primary/10"
        )}
      >
        {onMove && <DragHandle {...reorder.handleProps(index)} />}
        <button
          type="button"
          disabled={unavailable}
          onClick={() => playFrom(index)}
          aria-label={`Play ${track.title} by ${track.artist}`}
          className="flex min-w-0 flex-1 cursor-pointer items-center gap-3 text-left disabled:cursor-default disabled:opacity-45"
        >
          {numbered ? (
            <span className="flex w-8 shrink-0 justify-center text-xs tabular-nums text-muted-foreground">
              {playing || track.trackNumber || "–"}
            </span>
          ) : (
            <span className="relative">
              <LocalCover track={lost ? undefined : track} className="h-10 w-10" />
              {current && (
                <span className="absolute inset-0 flex items-center justify-center rounded-lg bg-black/55 text-white">{playing}</span>
              )}
            </span>
          )}
          <span className="min-w-0 flex-1">
            <span className={cn("block truncate text-sm font-medium", current && "text-primary")}>{track.title}</span>
            <span className="block truncate text-xs text-muted-foreground">
              {track.artist}
              {lost ? " · File not found" : track.missing ? " · Folder unavailable" : ""}
            </span>
          </span>
          {!numbered && (
            <span className="hidden min-w-0 flex-[0.7] truncate text-xs text-muted-foreground md:block">{track.album}</span>
          )}
          <span className="w-11 shrink-0 text-right text-xs tabular-nums text-muted-foreground">
            {track.durationMs > 0 && formatDuration(track.durationMs)}
          </span>
        </button>
        {!lost && (
          <Button
            variant="ghost"
            size="icon-sm"
            aria-label={saved ? `Remove ${track.title} from favorites` : `Add ${track.title} to favorites`}
            aria-pressed={Boolean(saved)}
            className={cn("hidden h-8 w-8 shrink-0 rounded-full sm:inline-flex", saved ? "text-primary" : "text-muted-foreground")}
            onClick={() => toggleFavorite(track, saved)}
          >
            <Heart className={cn("h-4 w-4", saved && "fill-current")} />
          </Button>
        )}
        {lost ? (
          <Button variant="ghost" size="icon-sm" aria-label={`Remove ${track.title}`} className="h-8 w-8 rounded-full" onClick={() => onRemove?.(index)}>
            <Trash2 className="h-4 w-4" />
          </Button>
        ) : (
          <SongMenu tracks={[track]} label={track.title} onNewPlaylist={onNewPlaylist} favorite={{ on: Boolean(saved), saved }}>
            {onMove && onRemove && (
              <>
                <DropdownMenuSeparator />
                <DropdownMenuItem disabled={index === 0} onSelect={() => onMove(index, index - 1)}>
                  <ArrowUp /> Move up
                </DropdownMenuItem>
                <DropdownMenuItem disabled={index === songs.length - 1} onSelect={() => onMove(index, index + 1)}>
                  <ArrowDown /> Move down
                </DropdownMenuItem>
                <DropdownMenuItem onSelect={() => onRemove(index)}>
                  <Trash2 /> Remove from this list
                </DropdownMenuItem>
              </>
            )}
          </SongMenu>
        )}
      </div>
    );
  };

  return <VirtualRows count={Math.min(songs.length, limit)} rowHeight={ROW_HEIGHT} renderRow={renderRow} indexAtRef={indexAt} />;
}
