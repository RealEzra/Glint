import { useMemo } from "react";
import { TrackFinder, type TrackRef } from "@/lib/local/playlists";
import type { LocalTrack } from "@/lib/local/types";
import { useLibraryStore } from "@/store/libraryStore";

let cached: { tracks: LocalTrack[]; finder: TrackFinder } | null = null;

/** One lookup table per library, shared by everything on screen. */
function finderFor(tracks: LocalTrack[]): TrackFinder {
  if (cached?.tracks !== tracks) cached = { tracks, finder: new TrackFinder(tracks) };
  return cached.finder;
}

export function useTrackFinder(): TrackFinder {
  return finderFor(useLibraryStore((s) => s.tracks));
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
