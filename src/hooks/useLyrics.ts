import { useMemo } from "react";
import { invoke } from "@tauri-apps/api/core";
import { useQuery } from "@tanstack/react-query";
import { type LocalLyricsText, pickLyrics, readLocalLyrics } from "@/lib/lyrics/localLyrics";
import { fetchLyrics } from "@/lib/lyrics/lrclib";
import { isAndroidRuntime, isTauriRuntime } from "@/lib/runtime";
import { type CompanionTrack, usePlayerStore } from "@/store/playerStore";

export function useLyrics(track: CompanionTrack | null | undefined, enabled = true) {
  const rawArtist = track?.artist?.split(/,\s*|;\s*/)[0]?.trim() ?? "";
  const artistName = rawArtist.toLowerCase() === "unknown artist" ? "" : rawArtist;

  // Local songs use their path as the queue ID
  const localActive = usePlayerStore((s) => s.localActive);
  const path = localActive && isTauriRuntime() && !isAndroidRuntime() ? track?.queueUid : undefined;
  const readsFile = Boolean(enabled && path);

  const local = useQuery({
    queryKey: ["local-lyrics", path],
    queryFn: async () => readLocalLyrics(await invoke<LocalLyricsText>("get_local_lyrics", { path })),
    enabled: readsFile,
    // Files can be edited, so look again each time lyrics are opened
    staleTime: 0,
    retry: false,
  });
  // Nothing is sent to LRCLIB when the song brings its own synced lyrics
  const needsOnline = !readsFile || local.isError || (local.isSuccess && !local.data?.syncedLines.length);

  const online = useQuery({
    queryKey: ["lyrics", track?.id, track?.title, artistName],
    queryFn: () =>
      fetchLyrics({
        trackName: track!.title,
        artistName,
        albumName: track!.album || undefined,
        durationMs: track!.durationMs,
      }),
    enabled: Boolean(enabled && needsOnline && track?.id && track?.title && artistName),
    staleTime: Infinity,
    retry: 1,
  });

  const localData = readsFile ? local.data : null;
  const onlineData = needsOnline ? online.data : null;
  const data = useMemo(() => pickLyrics(localData, onlineData), [localData, onlineData]);
  return {
    data,
    // Untimed lyrics from the file can show while LRCLIB is asked for timed ones
    isLoading: !data && ((readsFile && local.isLoading) || (needsOnline && online.isLoading)),
    isError: !data && needsOnline && online.isError,
  };
}
