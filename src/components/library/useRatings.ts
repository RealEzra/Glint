import { useMemo } from "react";
import { useTrackFinder } from "@/components/library/useLibrary";
import type { TrackFinder } from "@/lib/local/playlists";
import type { Rating } from "@/lib/local/ratings";
import type { LocalTrack } from "@/lib/local/types";
import { libraryCopy } from "@/store/djStore";
import { useLibraryStore } from "@/store/libraryStore";
import { usePlayerStore } from "@/store/playerStore";

let cached: { finder: TrackFinder; ratings: Rating[]; byPath: Map<string, Rating> } | null = null;

/** Stars by library path, with the saved entry each came from. Made once for everything on screen, since every row asks. */
export function useRatings(): ReadonlyMap<string, Rating> {
  const finder = useTrackFinder();
  const ratings = useLibraryStore((s) => s.ratings);
  if (cached?.finder !== finder || cached.ratings !== ratings) {
    const byPath = new Map<string, Rating>();
    for (const rating of ratings) {
      const track = finder.find(rating);
      if (track) byPath.set(track.path, rating);
    }
    cached = { finder, ratings, byPath };
  }
  return cached.byPath;
}

export interface PlayingRating {
  track: LocalTrack;
  /** 0 without stars. */
  stars: number;
  rate: (stars: number) => void;
}

/** The stars of the song that's playing, also when another app plays a song that's in the library. Null when it isn't. */
export function usePlayingRating(): PlayingRating | null {
  const playing = usePlayerStore((s) => s.track);
  const finder = useTrackFinder();
  const saved = useRatings();
  const track = useMemo(() => libraryCopy(playing, finder), [playing, finder]);
  if (!track) return null;
  const rating = saved.get(track.path);
  return { track, stars: rating?.stars ?? 0, rate: (stars) => useLibraryStore.getState().rate(track, stars, rating) };
}
