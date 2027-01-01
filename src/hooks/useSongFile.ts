import { useQuery } from "@tanstack/react-query";
import { canReadSongFiles, readTrackDetails } from "@/lib/local/songFile";
import { hasDesktopPages, isAndroidRuntime } from "@/lib/runtime";
import { usePlayerStore } from "@/store/playerStore";

/** The playing song's own file, when Glint plays it and may look inside. */
export function useSongPath(): string | undefined {
  // Local songs use their path as the queue ID
  return usePlayerStore((s) => (s.localActive ? s.track?.queueUid : undefined) && (hasDesktopPages() || isAndroidRuntime()) && canReadSongFiles() ? s.track?.queueUid : undefined);
}

/** What the playing song's file says about itself. */
export function useSongFile() {
  const path = useSongPath();
  const file = useQuery({
    queryKey: ["track-details", path],
    queryFn: () => readTrackDetails(path!),
    enabled: Boolean(path),
    // Tags can be edited between looks
    staleTime: 0,
    gcTime: 0,
    retry: false,
  });
  return { path, file };
}
