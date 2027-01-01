import { useMemo } from "react";
import { useFavorites, useTrackFinder } from "@/components/library/useLibrary";
import { useRatings } from "@/components/library/useRatings";
import { getCachedBpm } from "@/lib/credits/bpmCache";
import { countPlays, countsSince, type PlayCount, type SmartRules, smartSongs } from "@/lib/local/smartPlaylists";
import type { LocalTrack } from "@/lib/local/types";
import { useExtrasStore } from "@/store/extrasStore";
import { useLibraryStore } from "@/store/libraryStore";

/** Finds a smart playlist's songs. They change with the library, favorites and listening history. */
export function useSmartSongs(): (rules: SmartRules) => LocalTrack[] {
  const tracks = useLibraryStore((s) => s.tracks);
  const history = useExtrasStore((s) => s.listeningHistory);
  const finder = useTrackFinder();
  const favorites = useFavorites();
  const ratings = useRatings();
  return useMemo(() => {
    const now = Date.now();
    const counts = new Map<number, Map<string, PlayCount>>();
    const songs = new Map<SmartRules, LocalTrack[]>();
    const bpmLookup = (track: LocalTrack) => getCachedBpm(track.title, track.artist)?.bpm;
    return (rules) => {
      let found = songs.get(rules);
      if (!found) {
        const since = countsSince(rules, now);
        if (!counts.has(since)) counts.set(since, countPlays(history, finder, since));
        found = smartSongs(rules, { tracks, counts: counts.get(since)!, isFavorite: (path) => favorites.has(path), starsOf: (path) => ratings.get(path)?.stars ?? 0, now, bpmLookup });
        songs.set(rules, found);
      }
      return found;
    };
  }, [tracks, history, finder, favorites, ratings]);
}
