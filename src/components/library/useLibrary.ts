import { useMemo } from "react";
import { everyTrack } from "@/lib/local/hiddenCopies";
import { TrackFinder, type TrackRef } from "@/lib/local/playlists";
import type { LocalTrack } from "@/lib/local/types";
import { useLibraryStore } from "@/store/libraryStore";
import { useServerStore } from "@/store/serverStore";

let cached: { tracks: LocalTrack[]; server: string | null; finder: TrackFinder } | null = null;

/** One lookup table per library, shared by everything on screen. */
function finderFor(tracks: LocalTrack[], server: string | null): TrackFinder {
  if (cached?.tracks !== tracks || cached.server !== server) cached = { tracks, server, finder: new TrackFinder(tracks, server) };
  return cached.finder;
}

export function useTrackFinder(): TrackFinder {
  const server = useServerStore((s) => s.server?.key ?? null);
  return finderFor(useLibraryStore(everyTrack), server);
}

/** Favorite songs by library path, with the saved entry each one came from. */
export function useFavorites(): Map<string, TrackRef> {
  const finder = useTrackFinder();
  const favorites = useLibraryStore((s) => s.favorites);
  return useMemo(() => {
    const map = new Map<string, TrackRef>();
    for (const { ref, track } of finder.resolve(favorites)) if (track) map.set(track.path, ref);
    return map;
  }, [finder, favorites]);
}
