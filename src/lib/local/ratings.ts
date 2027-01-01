import { TrackFinder, type TrackRef } from "@/lib/local/playlists";

/** A song and its stars. Found again after its file moves, like a favorite. */
export interface Rating extends TrackRef {
  /** 1 to 5. */
  stars: number;
}

export const MOST_STARS = 5;

export const starsText = (stars: number) => `${stars} ${stars === 1 ? "star" : "stars"}`;

/** Reads saved ratings. Ones that make no sense are left out. */
export function readRatings(refs: (TrackRef & { stars?: unknown })[]): Rating[] {
  return refs.flatMap((ref) => {
    const stars = typeof ref.stars === "number" ? Math.round(ref.stars) : 0;
    return stars >= 1 && stars <= MOST_STARS ? [{ ...ref, stars }] : [];
  });
}

/** Gives a song its stars, or takes them away with 0. `saved` is the rating it has now, maybe from before its file moved. */
export function rateSong(ratings: Rating[], song: TrackRef, stars: number, saved?: Rating): Rating[] {
  const others = ratings.filter((r) => r.path !== song.path && r.path !== saved?.path);
  return stars > 0 ? [...others, { ...song, stars: Math.min(MOST_STARS, stars) }] : others;
}

/** Adds ratings from a backup. A song that has stars here keeps them. */
export function mergeRatings(current: Rating[], saved: Rating[]): Rating[] {
  const known = new TrackFinder(current);
  const added = saved.filter((r) => !known.find(r));
  return added.length > 0 ? [...current, ...added] : current;
}
