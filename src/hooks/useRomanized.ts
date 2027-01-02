import { useMemo } from "react";
import { useQuery } from "@tanstack/react-query";
import type { LyricsResult } from "@/lib/lyrics/lrclib";
import { canRomanize, romanizeSong } from "@/lib/lyrics/romanize";
import { useAppStore } from "@/store/appStore";

/**
 * Lyrics the way Settings asks for them. With "instead", the lines themselves change. With "below", they stay and
 * `below` has the Latin letters for each line that needs them. `waits` while they're still being made.
 */
export function useRomanized<T extends LyricsResult>(lyrics: T | null | undefined, wanted?: "off" | "below" | "instead") {
  const chosen = useAppStore((s) => s.romanizedLyrics);
  const mode = wanted ?? chosen;
  const lines = useMemo(() => {
    if (mode === "off" || !lyrics) return null;
    const all = lyrics.syncedLines.length > 0 ? lyrics.syncedLines.map((l) => l.text) : (lyrics.plainLyrics ?? "").split("\n");
    return all.some(canRomanize) ? all : null;
  }, [mode, lyrics]);

  const { data: latin, isError } = useQuery({
    queryKey: ["romanized", lines],
    queryFn: () => romanizeSong(lines!),
    enabled: lines !== null,
    staleTime: Infinity,
    gcTime: 5 * 60_000,
    networkMode: "always",
    retry: 1,
  });

  const waits = lines !== null && latin === undefined && !isError;
  return useMemo(() => {
    const ready = lines !== null && latin !== undefined && latin.size > 0;
    if (!ready || !lyrics) return { lyrics, below: null, waits };
    if (mode === "below") return { lyrics, below: latin, waits };
    const change = (text: string) => latin.get(text) ?? text;
    return {
      lyrics: {
        ...lyrics,
        // Word times belong to the original words
        syncedLines: lyrics.syncedLines.map((l) => (change(l.text) === l.text ? l : { timeMs: l.timeMs, text: change(l.text) })),
        plainLyrics: lyrics.plainLyrics && lyrics.plainLyrics.split("\n").map(change).join("\n"),
      },
      below: null,
      waits,
    };
  }, [lyrics, lines, latin, mode, waits]);
}
