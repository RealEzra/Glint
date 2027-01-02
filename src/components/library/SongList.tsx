import { useRef, useState } from "react";
import { ArrowDown, ArrowUp, Check, CircleCheck, Heart, Star, Trash2 } from "lucide-react";
import { LocalCover } from "@/components/library/LocalCover";
import { SelectionBar } from "@/components/library/SelectionBar";
import { SongMenu } from "@/components/library/SongMenu";
import { useFavorites } from "@/components/library/useLibrary";
import { useRatings } from "@/components/library/useRatings";
import { useSongSelection } from "@/components/library/useSongSelection";
import { VirtualRows } from "@/components/library/VirtualRows";
import { DragHandle } from "@/components/shared/DragHandle";
import { EqualizerBars } from "@/components/shared/EqualizerBars";
import { Button } from "@/components/ui/button";
import { DropdownMenuItem, DropdownMenuSeparator } from "@/components/ui/dropdown-menu";
import { useDragReorder } from "@/hooks/useDragReorder";
import { starsText } from "@/lib/local/ratings";
import type { LocalTrack } from "@/lib/local/types";
import { isServerPath } from "@/lib/server/serverSong";
import { cn, formatDuration } from "@/lib/utils";
import { useLibraryStore } from "@/store/libraryStore";
import { useMessageStore } from "@/store/messageStore";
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
  jumpRef?: React.RefObject<((index: number) => void) | null>;
  /** A few words for each song, such as what the list is sorted by. */
  note?: (track: LocalTrack) => string;
  /** Playlist editing. */
  onRemove?: (indexes: number[]) => void;
  onMove?: (from: number, to: number) => void;
}

export function SongList({ songs, limit = Infinity, onNewPlaylist, numbered, onRemove, onMove, jumpRef, note }: SongListProps) {
  const favorites = useFavorites();
  const ratings = useRatings();
  const toggleFavorite = useLibraryStore((s) => s.toggleFavorite);
  const playLocalTracks = usePlayerStore((s) => s.playLocalTracks);
  const playingPath = usePlayerStore((s) => (s.localActive ? s.track?.queueUid : undefined));
  const isPlaying = usePlayerStore((s) => s.isPlaying);

  const indexAt = useRef<((clientY: number) => number) | null>(null);
  const reorder = useDragReorder((y) => indexAt.current?.(y) ?? 0, (from, to) => onMove?.(from, to));

  const shown = limit < songs.length ? songs.slice(0, limit) : songs;
  const selection = useSongSelection(shown);
  const { selecting } = selection;
  const [menu, setMenu] = useState<{ index: number; x: number; y: number; row: HTMLElement | null } | null>(null);

  const playFrom = (index: number) => {
    const playable = songs.filter((s) => !s.lost && !s.track.missing);
    const startIndex = playable.indexOf(songs[index]);
    if (startIndex >= 0) void playLocalTracks(playable.map((s) => s.track), { startIndex });
  };

  /** The same menu for the row's button and for a right-click. */
  const renderMenu = (index: number, at?: { x: number; y: number; onClose: () => void }) => {
    const { track } = songs[index];
    const saved = favorites.get(track.path);
    return (
      <SongMenu tracks={[track]} label={track.title} onNewPlaylist={onNewPlaylist} favorite={{ on: Boolean(saved), saved }} at={at}>
        <DropdownMenuSeparator />
        <DropdownMenuItem onSelect={() => selection.toggle(index)}>
          <CircleCheck /> Select
        </DropdownMenuItem>
        {onMove && onRemove && (
          <>
            <DropdownMenuSeparator />
            <DropdownMenuItem disabled={index === 0} onSelect={() => onMove(index, index - 1)}>
              <ArrowUp /> Move up
            </DropdownMenuItem>
            <DropdownMenuItem disabled={index === songs.length - 1} onSelect={() => onMove(index, index + 1)}>
              <ArrowDown /> Move down
            </DropdownMenuItem>
            <DropdownMenuItem onSelect={() => onRemove([index])}>
              <Trash2 /> Remove from this list
            </DropdownMenuItem>
          </>
        )}
      </SongMenu>
    );
  };
  const onContextMenu = (e: React.MouseEvent<HTMLElement>, index: number) => {
    // A long press picks the song instead
    if (e.defaultPrevented || selecting || songs[index].lost) return;
    e.preventDefault();
    setMenu({ index, x: e.clientX, y: e.clientY, row: e.currentTarget.querySelector<HTMLElement>("button[data-song]") });
  };
  const closeMenu = () => {
    const row = menu?.row;
    setMenu(null);
    // Once the menu is gone, unless a window it opened has the focus now
    window.setTimeout(() => document.activeElement === document.body && row?.focus({ preventScroll: true }), 50);
  };

  const renderRow = (index: number) => {
    const entry = songs[index];
    if (!entry) return null;
    const { track, lost } = entry;
    const unavailable = lost || track.missing;
    const current = playingPath === track.path;
    const saved = favorites.get(track.path);
    const stars = ratings.get(track.path)?.stars;
    const playing = current && <EqualizerBars playing={isPlaying} bars={3} className="h-3" />;

    return (
      <div
        onContextMenu={(e) => onContextMenu(e, index)}
        className={cn(
          "group flex h-[56px] items-center gap-1 rounded-xl border border-transparent pl-2 pr-1 transition-colors hover:bg-accent/60",
          (selecting ? selection.has(track) : current) && "bg-primary/10",
          reorder.isDragged(index) && "opacity-50",
          reorder.isTarget(index) && "border-primary bg-primary/10"
        )}
      >
        {onMove && !selecting && <DragHandle {...reorder.handleProps(index)} />}
        <button
          type="button"
          data-song
          disabled={unavailable && !selecting}
          {...selection.rowProps(index, () => playFrom(index))}
          aria-label={`${selecting ? "Select" : "Play"} ${track.title} by ${track.artist}${stars ? `, ${starsText(stars)}` : ""}`}
          className="flex min-w-0 flex-1 cursor-pointer items-center gap-3 text-left disabled:cursor-default disabled:opacity-45"
        >
          {selecting && (
            <span className={cn("ml-1 flex h-5 w-5 shrink-0 items-center justify-center rounded-full border-2", selection.has(track) ? "border-primary bg-primary text-primary-foreground" : "border-muted-foreground/60")}>
              {selection.has(track) && <Check className="h-3 w-3" strokeWidth={3.5} />}
            </span>
          )}
          {numbered ? (
            <span className="flex w-8 shrink-0 justify-center text-xs tabular-nums text-muted-foreground">
              {playing || track.trackNumber || "–"}
            </span>
          ) : (
            <span className="relative">
              <LocalCover track={lost ? undefined : track} className="list-cover h-10 w-10" />
              {current && (
                <span className="absolute inset-0 flex items-center justify-center list-cover rounded-lg bg-black/55 text-white">{playing}</span>
              )}
            </span>
          )}
          <span className="min-w-0 flex-1">
            <span className={cn("block truncate text-sm font-medium", current && "text-primary")}>{track.title}</span>
            <span className="block truncate text-xs text-muted-foreground">
              {track.artist}
              {lost ? (isServerPath(track.path) ? " · Its music server isn't connected" : " · File not found") : track.missing ? " · Folder unavailable" : ""}
            </span>
          </span>
          {!numbered && (
            <span className="hidden min-w-0 flex-[0.7] truncate text-xs text-muted-foreground md:block">{track.album}</span>
          )}
          {ratings.size > 0 && (
            <span title={stars ? starsText(stars) : undefined} className={cn("shrink-0 items-center justify-end gap-0.5 text-xs tabular-nums text-muted-foreground sm:flex sm:w-6", stars ? "flex" : "hidden")}>
              {stars ? <>{stars}<Star className="h-3 w-3 fill-current" /></> : null}
            </span>
          )}
          {note && <span className="w-16 shrink-0 text-right text-xs tabular-nums text-muted-foreground">{note(track)}</span>}
          <span className="w-11 shrink-0 text-right text-xs tabular-nums text-muted-foreground">
            {track.durationMs > 0 && formatDuration(track.durationMs)}
          </span>
        </button>
        {!lost && !selecting && (
          <Button
            variant="ghost"
            size="icon-sm"
            aria-label={saved ? `Remove ${track.title} from favorites` : `Add ${track.title} to favorites`}
            aria-pressed={Boolean(saved)}
            className={cn("hidden h-8 w-8 shrink-0 rounded-full sm:inline-flex", saved ? "text-primary" : "text-muted-foreground")}
            onClick={() => {
              const undo = toggleFavorite(track, saved);
              if (undo) useMessageStore.getState().show(`Removed “${track.title}” from favorites`, { undo });
            }}
          >
            <Heart className={cn("h-4 w-4", saved && "fill-current")} />
          </Button>
        )}
        {selecting ? null : lost ? (
          <Button variant="ghost" size="icon-sm" aria-label={`Remove ${track.title}`} className="h-8 w-8 rounded-full" onClick={() => onRemove?.([index])}>
            <Trash2 className="h-4 w-4" />
          </Button>
        ) : (
          renderMenu(index)
        )}
      </div>
    );
  };

  return (
    <>
      <VirtualRows count={shown.length} rowHeight={ROW_HEIGHT} renderRow={renderRow} indexAtRef={indexAt} jumpRef={jumpRef} />
      {menu && songs[menu.index] && renderMenu(menu.index, { x: menu.x, y: menu.y, onClose: closeMenu })}
      {selecting && <SelectionBar selection={selection} total={shown.length} onNewPlaylist={onNewPlaylist} onRemove={onRemove} />}
    </>
  );
}
