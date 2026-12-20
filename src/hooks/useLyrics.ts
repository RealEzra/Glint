import { useQuery } from "@tanstack/react-query";
import { fetchLyrics } from "@/lib/lyrics/lrclib";
import type { CompanionTrack } from "@/store/playerStore";

export function useLyrics(track: CompanionTrack | null | undefined, enabled = true) {
  const rawArtist = track?.artist?.split(/,\s*|;\s*/)[0]?.trim() ?? "";
  const artistName = rawArtist.toLowerCase() === "unknown artist" ? "" : rawArtist;

  return useQuery({
    queryKey: ["lyrics", track?.id, track?.title, artistName],
    queryFn: () =>
      fetchLyrics({
        trackName: track!.title,
        artistName,
        albumName: track!.album || undefined,
        durationMs: track!.durationMs,
      }),
    enabled: Boolean(enabled && track?.id && track?.title && artistName),
    staleTime: Infinity,
    retry: 1,
  });
}
