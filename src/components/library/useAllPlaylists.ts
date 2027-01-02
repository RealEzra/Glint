import { useMemo } from "react";
import { useSmartSongs } from "@/components/library/useSmartSongs";
import type { TrackRef } from "@/lib/local/playlists";
import { useLibraryStore } from "@/store/libraryStore";

export interface PlaylistRow {
  /** Null for favorites. */
  id: string | null;
  name: string;
  tracks: TrackRef[];
  smart?: boolean;
}

/** Favorites first, and smart playlists with the songs that fit them now. */
export function useAllPlaylists(): PlaylistRow[] {
  const favorites = useLibraryStore((s) => s.favorites);
  const playlists = useLibraryStore((s) => s.playlists);
  const findSongs = useSmartSongs();
  return useMemo(
    () => [
      { id: null, name: "Favorites", tracks: favorites },
      ...playlists.map(({ id, name, tracks, rules }) => ({ id, name, tracks: rules ? findSongs(rules) : tracks, smart: Boolean(rules) })),
    ],
    [favorites, playlists, findSongs]
  );
}
