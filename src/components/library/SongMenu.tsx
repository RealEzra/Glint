import { Blend, Disc3, Heart, ListEnd, ListPlus, ListStart, MoreHorizontal, Plus, Sparkles, Users } from "lucide-react";
import { RatingSubmenu } from "@/components/library/Rating";
import { useRatings } from "@/components/library/useRatings";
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
import { useEffectsWork } from "@/lib/effects/available";
import type { TrackRef } from "@/lib/local/playlists";
import type { LocalTrack } from "@/lib/local/types";
import { isServerPath } from "@/lib/server/serverSong";
import { cn } from "@/lib/utils";
import { type ServerPage, useAppStore } from "@/store/appStore";
import { startDjFrom } from "@/store/djStore";
import { useLibraryStore } from "@/store/libraryStore";
import { nameSongs, useMessageStore } from "@/store/messageStore";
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
  /** Opens at the pointer instead of having a button, for a right-click. Mount it only while it's open. */
  at?: { x: number; y: number; onClose: () => void };
}

export function SongMenu({ tracks, label, onNewPlaylist, favorite, children, className, onDone, at }: SongMenuProps) {
  const allPlaylists = useLibraryStore((s) => s.playlists);
  // Smart playlists pick their own songs
  const playlists = allPlaylists.filter((p) => !p.rules);
  const addToPlaylist = useLibraryStore((s) => s.addToPlaylist);
  const toggleFavorite = useLibraryStore((s) => s.toggleFavorite);
  const rate = useLibraryStore((s) => s.rate);
  const ratings = useRatings();
  const queueLocalTracks = usePlayerStore((s) => s.queueLocalTracks);
  const localActive = usePlayerStore((s) => s.localActive);
  const navigate = useAppStore((s) => s.navigate);

  const canMix = useEffectsWork() && localActive;

  const single = tracks.length === 1 ? tracks[0] : null;
  const onServer = single?.onServer;
  const openOnServer = (page: ServerPage) => navigate({ type: "library", page: { kind: "server", page } });
  const playable = tracks.filter((t) => !t.missing);
  const show = useMessageStore((s) => s.show);

  const queue = async (where: "next" | "end") => {
    onDone?.();
    // With nothing in the queue the songs just start
    if (!(await queueLocalTracks(playable, where))) return;
    show(where === "next" ? `Playing ${nameSongs(playable)} next` : `Added ${nameSongs(playable)} to the queue`);
  };
  const add = (id: string | null, name: string) => {
    const added = addToPlaylist(id, tracks);
    onDone?.();
    if (added === null) return;
    const songs = added === tracks.length ? nameSongs(tracks) : `${added.toLocaleString()} of ${tracks.length.toLocaleString()} songs`;
    show(added === 0 ? `Already in ${name}` : `Added ${songs} to ${name}`);
  };
  const favoriteOne = (track: LocalTrack) => {
    const undo = toggleFavorite(track, favorite?.saved);
    if (undo) show(`Removed “${track.title}” from favorites`, { undo });
    else if (!favorite?.on) show(`Added “${track.title}” to favorites`);
  };

  return (
    <DropdownMenu {...(at && { open: true, onOpenChange: (open: boolean) => !open && at.onClose() })}>
      {at ? (
        <DropdownMenuTrigger tabIndex={-1} aria-hidden className="pointer-events-none fixed h-0 w-0" style={{ left: at.x, top: at.y }} />
      ) : (
        <DropdownMenuTrigger asChild>
          <Button variant="ghost" size="icon-sm" aria-label={`More for ${label}`} className={cn("h-8 w-8 shrink-0 rounded-full", className)}>
            <MoreHorizontal className="h-4 w-4" />
          </Button>
        </DropdownMenuTrigger>
      )}
      <DropdownMenuContent align={at ? "start" : "end"} sideOffset={at ? 0 : undefined} aria-label={at && `More for ${label}`}>
        <DropdownMenuItem disabled={playable.length === 0} onSelect={() => void queue("next")}>
          <ListStart /> Play next
        </DropdownMenuItem>
        <DropdownMenuItem disabled={playable.length === 0} onSelect={() => void queue("end")}>
          <ListEnd /> Add to queue
        </DropdownMenuItem>
        {single && canMix && (
          <DropdownMenuItem
            disabled={playable.length === 0}
            onSelect={() => {
              void queue("next");
              navigate({ type: "decks" });
            }}
          >
            <Blend /> Put on the other deck
          </DropdownMenuItem>
        )}
        {single && !isServerPath(single.path) && (
          <DropdownMenuItem
            disabled={single.missing}
            onSelect={() => {
              startDjFrom(single);
              navigate({ type: "foryou" });
            }}
          >
            <Sparkles /> Start a mix from here
          </DropdownMenuItem>
        )}
        <DropdownMenuSeparator />
        {!single && (
          <DropdownMenuItem onSelect={() => add(null, "favorites")}><Heart /> Add to favorites</DropdownMenuItem>
        )}
        {single && favorite && (
          <DropdownMenuItem onSelect={() => favoriteOne(single)}>
            <Heart className={cn(favorite.on && "fill-current text-primary")} />
            {favorite.on ? "Remove from favorites" : "Add to favorites"}
          </DropdownMenuItem>
        )}
        {single && <RatingSubmenu stars={ratings.get(single.path)?.stars ?? 0} onRate={(stars) => rate(single, stars, ratings.get(single.path))} />}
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
              <DropdownMenuItem key={p.id} onSelect={() => add(p.id, `“${p.name}”`)}>
                <span className="max-w-56 truncate">{p.name}</span>
              </DropdownMenuItem>
            ))}
          </DropdownMenuSubContent>
        </DropdownMenuSub>
        {onServer && (onServer.albumId || onServer.artistId) && (
          <>
            <DropdownMenuSeparator />
            {onServer.albumId && (
              <DropdownMenuItem onSelect={() => openOnServer({ kind: "album", id: onServer.albumId! })}><Disc3 /> Go to album</DropdownMenuItem>
            )}
            {onServer.artistId && (
              <DropdownMenuItem onSelect={() => openOnServer({ kind: "artist", id: onServer.artistId! })}><Users /> Go to artist</DropdownMenuItem>
            )}
          </>
        )}
        {single && !isServerPath(single.path) && (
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
