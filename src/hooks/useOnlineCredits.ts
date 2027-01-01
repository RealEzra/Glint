import { useQuery } from "@tanstack/react-query";
import { getCachedBpm, setCachedBpm } from "@/lib/credits/bpmCache";
import { type CreditedSong, creditsFm, findCredits } from "@/lib/credits/creditsFm";
import { findBpm, type FoundBpm, reccoBeats } from "@/lib/credits/reccoBeats";
import { isAndroidRuntime, isMainWindow } from "@/lib/runtime";

/** Only in the apps, where someone can turn it on in the settings. */
export const canLookUpCredits = () => isMainWindow() || isAndroidRuntime();

export function useOnlineCredits(song: CreditedSong) {
  return useQuery({
    queryKey: ["credits", song],
    // Closing Credits or going to the next song stops what isn't needed anymore
    queryFn: ({ signal }) => findCredits(song, creditsFm(signal)),
    staleTime: Infinity,
    gcTime: Infinity,
    // Already tried again while it was busy
    retry: false,
  });
}

export function useOnlineBpm(song: CreditedSong) {
  const { title, artist, album, isrc } = song;
  const saved = (): FoundBpm | undefined => {
    const hit = getCachedBpm(title, artist);
    return hit?.bpm && hit.key ? { bpm: hit.bpm, key: hit.key } : undefined;
  };
  return useQuery({
    queryKey: ["bpm", title, artist, album, isrc],
    queryFn: async ({ signal }) => {
      const found = await findBpm(song, creditsFm(signal), reccoBeats(signal));
      if (found) setCachedBpm(title, artist, found);
      return found;
    },
    initialData: saved,
    staleTime: Infinity,
    gcTime: Infinity,
    retry: false,
  });
}
