import { useMemo } from "react";
import { useQuery } from "@tanstack/react-query";
import type { LyricsResult } from "@/lib/lyrics/lrclib";
import { canReadKanji, readSongKanji } from "@/lib/lyrics/romanize";
import { useAppStore } from "@/store/appStore";

/** How the kanji in Japanese lyrics are read, by line, or null when that's off or there are none. */
export function useFurigana(lyrics: LyricsResult | null | undefined, wanted: boolean) {
  const on = useAppStore((s) => s.furigana) && wanted;
  const lines = useMemo(() => {
    if (!on || !lyrics) return null;
    const all = lyrics.syncedLines.length > 0 ? lyrics.syncedLines.map((l) => l.text) : (lyrics.plainLyrics ?? "").split("\n");
    return canReadKanji(all.join("\n")) ? all : null;
  }, [on, lyrics]);

  const { data } = useQuery({
    queryKey: ["furigana", lines],
    queryFn: () => readSongKanji(lines!),
    enabled: lines !== null,
    staleTime: Infinity,
    gcTime: 5 * 60_000,
    networkMode: "always",
    retry: 1,
  });
  return lines && data?.size ? data : null;
}
