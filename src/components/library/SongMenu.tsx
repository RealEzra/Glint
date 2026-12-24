import { Disc3, Heart, ListEnd, ListPlus, ListStart, MoreHorizontal, Plus, Users } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuSub,
  DropdownMenuSubContent,
  DropdownMenuSubTrigger,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { albumKey, artistKey } from "@/lib/local/libraryIndex";
import type { TrackRef } from "@/lib/local/playlists";
import type { LocalTrack } from "@/lib/local/types";
import { cn } from "@/lib/utils";
import { useAppStore } from "@/store/appStore";
import { useLibraryStore } from "@/store/libraryStore";
import { usePlayerStore } from "@/store/playerStore";

interface SongMenuProps {
  /** One song, or a whole album or artist. */
  tracks: LocalTrack[];
  label: string;
  onNewPlaylist: (tracks: LocalTrack[]) => void;
  /** For single songs: whether it's a favorite, and the entry to remove. */
  favorite?: { on: boolean; saved?: TrackRef };
  /** Extra items at the end, such as "Remove from playlist". */
  children?: React.ReactNode;
  className?: string;
  /** Called after songs were queued or added to a playlist. */
  onDone?: () => void;
}

export function SongMenu({ tracks, label, onNewPlaylist, favorite, children, className, onDone }: SongMenuProps) {
  const allPlaylists = useLibraryStore((s) => s.playlists);
  // Smart playlists pick their own songs
  const playlists = allPlaylists.filter((p) => !p.rules);
  const addToPlaylist = useLibraryStore((s) => s.addToPlaylist);
  const toggleFavorite = useLibraryStore((s) => s.toggleFavorite);
  const queueLocalTracks = usePlayerStore((s) => s.queueLocalTracks);
  const navigate = useAppStore((s) => s.navigate);

  const single = tracks.length === 1 ? tracks[0] : null;
  const playable = tracks.filter((t) => !t.missing);

  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button variant="ghost" size="icon-sm" aria-label={`More for ${label}`} className={cn("h-8 w-8 shrink-0 rounded-full", className)}>
          <MoreHorizontal className="h-4 w-4" />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end">
        <DropdownMenuItem disabled={playable.length === 0} onSelect={() => { void queueLocalTracks(playable, "next"); onDone?.(); }}>
          <ListStart /> Play next
        </DropdownMenuItem>
        <DropdownMenuItem disabled={playable.length === 0} onSelect={() => { void queueLocalTracks(playable, "end"); onDone?.(); }}>
          <ListEnd /> Add to queue
        </DropdownMenuItem>
        <DropdownMenuSeparator />
        {!single && (
          <DropdownMenuItem onSelect={() => { addToPlaylist(null, tracks); onDone?.(); }}><Heart /> Add to favorites</DropdownMenuItem>
        )}
        {single && favorite && (
          <DropdownMenuItem onSelect={() => toggleFavorite(single, favorite.saved)}>
            <Heart className={cn(favorite.on && "fill-current text-primary")} />
            {favorite.on ? "Remove from favorites" : "Add to favorites"}
          </DropdownMenuItem>
        )}
        <DropdownMenuSub>
          <DropdownMenuSubTrigger>
            <ListPlus /> Add to playlist
          </DropdownMenuSubTrigger>
          <DropdownMenuSubContent>
            <DropdownMenuItem onSelect={() => { onNewPlaylist(tracks); onDone?.(); }}>
              <Plus /> New playlist
            </DropdownMenuItem>
            {playlists.length > 0 && <DropdownMenuSeparator />}
            {playlists.map((p) => (
              <DropdownMenuItem key={p.id} onSelect={() => { addToPlaylist(p.id, tracks); onDone?.(); }}>
                <span className="max-w-56 truncate">{p.name}</span>
              </DropdownMenuItem>
            ))}
          </DropdownMenuSubContent>
        </DropdownMenuSub>
        {single && (
          <>
            <DropdownMenuSeparator />
            {single.album && (
              <DropdownMenuItem onSelect={() => navigate({ type: "library", page: { kind: "album", key: albumKey(single) } })}>
                <Disc3 /> Go to album
              </DropdownMenuItem>
            )}
            <DropdownMenuItem onSelect={() => navigate({ type: "library", page: { kind: "artist", key: artistKey(single) } })}>
              <Users /> Go to artist
            </DropdownMenuItem>
          </>
        )}
        {children}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
